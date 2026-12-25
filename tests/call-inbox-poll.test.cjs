const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const {test}=require('node:test');
const source=fs.readFileSync(path.join(__dirname,'../components/ConnectAudioCalls.tsx'),'utf8');
const parsed=ts.createSourceFile('ConnectAudioCalls.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
let effect;
function walk(node) {
  if(ts.isCallExpression(node)&&node.expression.getText(parsed)==='useEffect'&&node.getText(parsed).includes('connect-calls-inbox-')) effect=node.arguments[0].getText(parsed);
  ts.forEachChild(node,walk);
}
walk(parsed);
assert.ok(effect,'extract the production incoming call effect');
const js=ts.transpileModule('const mount = '+effect,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const sourceModule=rel=>ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',rel),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;

async function setup({pending}={}) {
  const timers=new Map();
  const events=new Map();
  const rest=[];
  const updates=[];
  const binds=[];
  const wall=Date.parse('2026-12-20T17:00:00Z');
  let at=0,id=0,row=null,socket=true,statusHandler,removed=0;
  let beforeFetch=pending;
  class Clock extends Date {static now(){return wall+at;}}
  const listen=target=>({
    addEventListener(name,fn){events.set(target+':'+name,fn);},
    removeEventListener(name,fn){if(events.get(target+':'+name)===fn)events.delete(target+':'+name);},
  });
  const doc={...listen('document'),visibilityState:'visible'};
  const nav={onLine:true,serviceWorker:listen('sw')};
  function timer(fn,delay,repeat){timers.set(++id,{key:id,fn,at:at+delay,delay,repeat});return id;}
  const channel={state:'joining',on(_type,filter,fn){binds.push({filter,fn});return this;},subscribe(fn){statusHandler=fn;return this;}};
  const oldHeartbeat=()=>{};
  const realtime={isConnected:()=>socket,heartbeatCallback:oldHeartbeat,onHeartbeat(cb){this.heartbeatCallback=cb;}};
  const client={realtime,channel:()=>channel,async removeChannel(c){assert.equal(c,channel);removed++;},from(table){
    assert.equal(table,'connect_calls');const query={filters:{}};
    const builder={select(){return this;},eq(col,val){query.filters[col]=val;return this;},neq(col,val){query.excluded=val;return this;},gte(){return this;},order(){return this;},limit(){return this;},abortSignal(){return this;},async maybeSingle(){
      if(query.filters.status==='ringing'||query.filters.id)rest.push({at,...query.filters});
      if(query.filters.status==='ringing'&&beforeFetch){const p=beforeFetch;beforeFetch=null;await p;}
      return {data:query.filters.status==='ringing'&&row?.id===query.excluded?null:query.filters.status==='ringing'?row:query.filters.id?row:null,error:null};
    }};
    return builder;
  }};
  const c={client,userId:'test-recipient',callRef:{current:null},pcRef:{current:null},missedCheckedRef:{current:false},syncingRef:{current:false},outgoingPendingRef:{current:false},locallyClosedIncomingRef:{current:null},document:doc,navigator:nav,window:listen('window'),Date:Clock,AbortController,DOMException,performance:{now:()=>at},setInterval:(f,d)=>timer(f,d,true),clearInterval:i=>timers.delete(i),setTimeout:(f,d)=>timer(f,d,false),clearTimeout:i=>timers.delete(i),queueMicrotask,flushLocalIce:async()=>{},pullIce:async()=>{},setToast(){},cleanup(){},presentIncoming(v){updates.push(v.id);c.callRef.current=v;},onUpdatedCall:async()=>{}};
  async function advance(t){
    for(;;){
      const next=[...timers.values()].filter(x=>x.at<=t).sort((a,b)=>a.at-b.at||a.key-b.key)[0];
      if(!next)break;
      at=next.at;
      if(next.repeat)next.at+=next.delay;else timers.delete(next.key);
      next.fn();await turn();
    }
    at=t;await turn();
  }
  async function emit(target,event,body){events.get(target+':'+event)?.(body);await turn();}
  async function sub(state){channel.state=state==='SUBSCRIBED'?'joined':state==='CLOSED'?'closed':'errored';statusHandler(state);await turn();}
  const sandbox=vm.createContext(c);
  for(const name of ['lib/incoming-call-poll.ts','lib/chat-recovery.ts']){
    c.exports={}; vm.runInContext(sourceModule(name),sandbox); Object.assign(c,c.exports);
  }
  const dispose=vm.runInContext(js+'\nmount()',sandbox);
  await turn();
  return {advance,emit,sub,doc,nav,c,rest,updates,binds,removed:()=>removed,heartbeat:value=>realtime.heartbeatCallback(value),oldHeartbeatRestored:()=>realtime.heartbeatCallback===oldHeartbeat,dispose,setRow(v){row=v;},socket(v){socket=v;},timers};
}
const ring={id:'synthetic-ring',callee_id:'test-recipient',status:'ringing'};
test('healthy idle inbox uses <=1/5 the old REST rate, still finding a ring if an INSERT was missed',async()=>{
  const h=await setup();
  await h.sub('SUBSCRIBED');h.rest.length=0;
  await h.advance(2400); assert.equal(h.rest.length,0);
  await h.advance(24000); assert.ok(h.rest.length>=1&&h.rest.length<=2,JSON.stringify(h.rest));
  h.setRow(ring);
  await h.advance(36000);
  assert.deepEqual(h.updates,[ring.id]);
  h.dispose();
});
test('socket degradation preserves 2.4s fallback and subscribed INSERT raises incoming immediately',async()=>{
  const h=await setup();
  await h.sub('SUBSCRIBED');h.rest.length=0;
  h.socket(false); await h.sub('CHANNEL_ERROR');
  await h.advance(2400); assert.ok(h.rest.length>=1);
  h.socket(true);
  await h.sub('SUBSCRIBED');
  await h.advance(2500);
  h.binds.find(b=>b.filter.event==='INSERT').fn({new:ring});
  await turn(); assert.deepEqual(h.updates,[ring.id]);
  h.dispose();
});
test('no polling hidden/offline; resume and background push can reconcile immediately; teardown stops requests',async()=>{
  const h=await setup();await h.sub('SUBSCRIBED');h.rest.length=0;
  h.doc.visibilityState='hidden';await h.emit('document','visibilitychange');
  await h.advance(24000);assert.equal(h.rest.length,0);
  await h.emit('sw','message',{data:{type:'CONNECT_INCOMING_CALL'}});assert.equal(h.rest.length,1);
  h.doc.visibilityState='visible';await h.emit('document','visibilitychange');assert.ok(h.rest.length>=1);
  h.nav.onLine=false;await h.emit('window','offline');const before=h.rest.length;
  await h.advance(36000);assert.equal(h.rest.length,before);
  h.nav.onLine=true;await h.emit('window','online');assert.ok(h.rest.length>before);
  h.dispose();const after=h.rest.length;
  await h.advance(72000);await h.emit('sw','message',{data:{type:'CONNECT_INCOMING_CALL'}});assert.equal(h.rest.length,after);assert.equal(h.removed(),1);assert.equal(h.oldHeartbeatRestored(),true);
});
test('an active call still reconciles on the original rapid cadence',async()=>{
  const h=await setup();await h.sub('SUBSCRIBED');h.rest.length=0;
  h.c.callRef.current={...ring,status:'active'};
  await h.advance(4800);
  assert.ok(h.rest.filter(q=>q.id===ring.id).length>=1);
  h.dispose();
});

test('lost heartbeat proof returns to fast REST even with an open, joined WebSocket',async()=>{
  const h=await setup();await h.sub('SUBSCRIBED');
  await h.advance(21600);h.heartbeat('ok');await h.advance(57600);
  h.rest.length=0;
  await h.advance(60000);assert.equal(h.rest.length,1);
  await h.advance(62400);assert.equal(h.rest.length,2);
  h.dispose();
});
test('in-flight standby read and repeated push hints yield one trailing read, never parallel',async()=>{
  let complete;
  const h=await setup({pending:new Promise(resolve=>{complete=resolve;})});
  h.doc.visibilityState='hidden';
  await h.emit('sw','message',{data:{type:'CONNECT_INCOMING_CALL'}});
  await h.emit('sw','message',{data:{type:'CONNECT_INCOMING_CALL'}});
  assert.equal(h.rest.length,1);
  complete();
  await turn();
  assert.equal(h.rest.length,2);
  h.dispose();
});

test('a locally failed ringing id is excluded from recovery, another call still presents',async()=>{const h=await setup();h.c.locallyClosedIncomingRef.current={id:ring.id,until:Date.parse('2026-12-20T17:01:00Z')};h.setRow(ring);await h.emit('sw','message',{data:{type:'CONNECT_INCOMING_CALL'}});assert.deepEqual(h.updates,[]);h.setRow({...ring,id:'next-call'});await h.emit('sw','message',{data:{type:'CONNECT_INCOMING_CALL'}});assert.deepEqual(h.updates,['next-call']);h.dispose();});
