const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const {test}=require('node:test');
const root=path.join(__dirname,'..');
const compile=file=>ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
const route=compile('app/api/push/message/route.ts');
const deadline=compile('lib/chat-recovery.ts');
const created='2026-12-20T17:55:32.123456+00:00';
const web={id:'w',platform:'web',endpoint:'https://example.invalid/push',subscription:{endpoint:'https://example.invalid/push'}};
const android={id:'a',platform:'android',endpoint:'fake-device-token'};
const turn=()=>new Promise(resolve=>setImmediate(resolve));

function harness({recipients=[web,android],read=false,queryError=false,hang=false,createdAt=created,enabled=true,reachable=true,preflightMs=0}={}){
  const sends=[];const lookups=[];const timers=new Map();let seq=0,aborted=false,now=0;
  class Clock extends Date{static now(){return now;}}
  const admin={from(table){
    const ops=[];
    return {
      select(cols){ops.push(['select',cols]);return this;},
      eq(...pair){ops.push(['eq',...pair]);return this;},
      gte(...pair){ops.push(['gte',...pair]);return this;},
      abortSignal(signal){signal.addEventListener('abort',()=>{aborted=true;},{once:true});return this;},
      maybeSingle(){
        if(table==='conversation_user_state'){
          lookups.push(ops);
          if(hang)return new Promise(()=>{});
          return Promise.resolve({data:read?{user_id:'recipient'}:null,error:queryError?{message:'transient'}:null});
        }
        if(table==='conversations')return Promise.resolve({data:{user_a:'sender',user_b:'recipient'}});
        if(table==='notification_preferences')return Promise.resolve({data:{enabled}});
        if(table==='profiles')return Promise.resolve({data:{display_name:'Sender'}});
        throw Error('unexpected '+table);
      },
      then(resolve,reject){
        if(table==='push_devices'){now+=preflightMs;return Promise.resolve({data:recipients}).then(resolve,reject);}
        return Promise.reject(Error('unexpected '+table)).then(resolve,reject);
      },
    };
  }};
  const box={exports:{},Date:Clock,DOMException,AbortController,JSON,Number,console,
    process:{env:{PUSH_WEBHOOK_SECRET:'test-webhook',NEXT_PUBLIC_SUPABASE_URL:'https://fake.invalid',SUPABASE_SERVICE_ROLE_KEY:'fake-role',VAPID_PUBLIC_KEY:'fake',VAPID_PRIVATE_KEY:'fake',VAPID_SUBJECT:'mailto:fake@example.invalid',FIREBASE_SERVICE_ACCOUNT_JSON:'{}'}},
    setTimeout(fn,ms){timers.set(++seq,{fn,ms});return seq;},clearTimeout(id){timers.delete(id);},
  };
  const ctx=vm.createContext(box);vm.runInContext(deadline,ctx);const deadlineLib=box.exports;
  box.exports={};box.require=name=>{
    if(name==='next/server')return {NextResponse:{json:v=>v}};
    if(name==='../../../../lib/server/visibility')return {canReach:async()=>reachable};
    if(name==='../../../../lib/chat-recovery')return deadlineLib;
    if(name==='@supabase/supabase-js')return {createClient:()=>admin};
    if(name==='web-push')return {setVapidDetails(){},sendNotification:async(_sub,payload)=>{sends.push(['web',JSON.parse(payload).kind]);}};
    if(name==='firebase-admin/app')return {getApps:()=>[{}],initializeApp(){},cert:x=>x};
    if(name==='firebase-admin/messaging')return {getMessaging:()=>({send:async x=>{sends.push(['android',x.data.kind,x.android.priority]);}})};
    throw Error('unexpected import '+name);
  };
  vm.runInContext(route,ctx);
  const post=()=>box.exports.POST({headers:{get:()=> 'test-webhook'},json:async()=>({type:'INSERT',table:'messages',record:{id:'message',conversation_id:'chat',sender_id:'sender',created_at:createdAt}})});
  const fire=async ms=>{const x=[...timers].find(([,e])=>e.ms===ms);assert.ok(x,'timer '+ms);timers.delete(x[0]);now+=ms;x[1].fn();await turn();};
  return {post,fire,sends,lookups,timers,aborted:()=>aborted};
}

test('read message skips web only; Android is delivered before the grace timer or lookup',async()=>{
  const h=harness({read:true});const pending=h.post();await turn();
  assert.deepEqual(h.sends,[['android','message','high']]);assert.equal(h.lookups.length,0);
  await h.fire(1500);const result=await pending;
  assert.equal(result.sent,1);assert.deepEqual(h.sends,[['android','message','high']]);
  assert.deepEqual(h.lookups,[[
    ['select','user_id'],['eq','conversation_id','chat'],['eq','user_id','recipient'],['gte','last_read_at',created],
  ]]);
});
test('unread and a transient receipt lookup error still send the normal web notification',async()=>{
  for(const opts of [{},{queryError:true,read:true}]){
    const h=harness({...opts,recipients:[web]});const p=h.post();await turn();
    assert.equal(h.sends.length,0);await h.fire(1500);assert.equal((await p).sent,1);
    assert.deepEqual(h.sends,[['web','message']]);
  }
});
test('a hung receipt query times out, is aborted and fails open',async()=>{
  const h=harness({hang:true,recipients:[web]});const p=h.post();await turn();
  await h.fire(1500);assert.equal(h.lookups.length,1);await h.fire(700);
  assert.equal((await p).sent,1);assert.equal(h.aborted(),true);assert.deepEqual(h.sends,[['web','message']]);
});
test('no extra query for Android-only, invalid message timestamp, opt-out or blocked sender',async()=>{
  for(const [opts,sent] of [[{recipients:[android]},1],[{createdAt:'not-a-date'},2],[{enabled:false},0],[{reachable:false},0]]){
    const h=harness(opts);const p=h.post();await turn();
    assert.equal(h.timers.size,0);assert.equal(h.lookups.length,0);assert.equal((await p).sent??0,sent);
  }
});
test('multiple subscriptions use one recipient/chat check before normal fan-out',async()=>{
  const h=harness({recipients:[web,{...web,id:'second'}]});const p=h.post();await turn();
  await h.fire(1500);assert.equal((await p).sent,2);assert.equal(h.lookups.length,1);
});

test('slow existing server checks leave time for delivery before the webhook budget',async()=>{
  const h=harness({preflightMs:1800,recipients:[web]});const p=h.post();await turn();
  assert.equal((await p).sent,1);
  assert.equal(h.timers.size,0);assert.equal(h.lookups.length,0);
  assert.deepEqual(h.sends,[['web','message']]);
});
