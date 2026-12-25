const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const ts=require('typescript');
const {test}=require('node:test');
const read=rel=>fs.readFileSync(path.join(__dirname,'..',rel),'utf8');
const source=read('app/page.tsx');
const parsed=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const transpile=(s,module=ts.ModuleKind.CommonJS)=>ts.transpileModule(s,{compilerOptions:{target:ts.ScriptTarget.ES2022,module}}).outputText;
function findEffect(marker){
  let effect;
  function walk(node){
    if(ts.isCallExpression(node)&&node.expression.getText(parsed)==='useEffect'&&node.getText(parsed).includes(marker))effect=node.arguments[0].getText(parsed);
    ts.forEachChild(node,walk);
  }
  walk(parsed);
  assert.ok(effect,`missing production effect ${marker}`);
  return transpile('const mount = '+effect)+'\nmount()';
}
function load(rel,context){
  context.exports={};
  vm.runInContext(transpile(read(rel)),context);Object.assign(context,context.exports);
}
const turn=()=>new Promise(resolve=>setImmediate(resolve));
const stamp='2026-12-25T10:00:00.000Z';
const peerRow={conversation_id:'chat',user_id:'peer',last_read_at:stamp,last_delivered_at:stamp,typing_until:null,recording_until:null,activity_kind:null,activity_until:null};
const ownRow={...peerRow,user_id:'owner'};
function setup(){
  const listeners=new Map(),reads=[],rows=[],dismissed=[];let updates=0,unbinds=0,onBroadcast,onStatus,interval,cacheUnread={chat:2};
  const listen=scope=>({addEventListener(k,f){listeners.set(scope+':'+k,f)},removeEventListener(k,f){if(listeners.get(scope+':'+k)===f)listeners.delete(scope+':'+k)}});
  const document={...listen('document'),visibilityState:'visible'};
  const navigator={onLine:true};
  const window={...listen('window'),setInterval(f){interval=f;return 7},clearInterval(){interval=null},ConnectAndroid:{dismissConversationNotifications:(id,at)=>dismissed.push([id,at])}};
  const channel={on(type,filter,fn){assert.equal(type,'broadcast');assert.equal(filter.event,'state');onBroadcast=fn;return this;},subscribe(fn){onStatus=fn;return this}};
  const supabase={realtime:{isConnected:()=>true},getChannels:()=>[],channel(name,opts){assert.equal(name,'connect-state:owner');assert.equal(opts.config.private,true);return channel;},removeChannel(c){assert.equal(c,channel);unbinds++;return Promise.resolve('ok');},from(table){reads.push(table);return {select(){return this},abortSignal(){return this},then(resolve){return Promise.resolve({data:[peerRow],error:null}).then(resolve);}}}};
  const stateRef={current:{owner:'owner',rows:[]}};
  const context=vm.createContext({document,navigator,window,AbortController,DOMException,Date,setTimeout,clearTimeout,performance,console,supabase,user:{id:'owner'},activePreviewUser:{current:'owner'},conversationStateRowsRef:stateRef,setConversationStateRows:(v)=>{rows.push(v.rows);updates++},readCache:{current:{}},pwaInboxSummary:{current:{owner:'owner',lastIncoming:{chat:stamp}}},setUnread(updater){cacheUnread=updater(cacheUnread)},chatTimeKey:v=>v,
  });
  return {context,document,navigator,reads,rows,dismissed,stateRef,window,listeners,channel,emit:(row)=>onBroadcast({payload:row}),status:(value)=>onStatus(value),tick:()=>interval?.(),unbinds:()=>unbinds,updates:()=>updates,unread:()=>cacheUnread.chat};
}
test('private account broadcast updates actual PWA receipts and closes a removed account subscription',async()=>{
  const mount=findEffect('createConversationStateSync(');
  const h=setup();load('lib/conversation-state-sync.ts',h.context);load('lib/chat-recovery.ts',h.context);
  const dispose=vm.runInContext(mount,h.context);await turn();
  h.status('SUBSCRIBED');await turn();
  assert.ok(h.reads.includes('conversation_user_state'));
  assert.equal(h.stateRef.current.rows[0].user_id,'peer');
  h.emit(ownRow);await turn();
  assert.equal(h.context.readCache.current.chat,stamp);
  assert.equal(h.unread(),0);
  assert.deepEqual(h.dismissed,[['chat',stamp]]);
  const newer={...peerRow,last_read_at:'2026-12-25T10:01:00.000Z'};
  h.emit(newer);await turn();
  assert.equal(h.stateRef.current.rows.find(r=>r.user_id==='peer').last_read_at,newer.last_read_at);
  const before=h.updates();dispose();assert.equal(h.unbinds(),1);
  h.emit(ownRow);await turn();assert.equal(h.updates(),before);
  assert.equal(h.listeners.size,0);
});
test('inbox summary no longer performs a full conversation state request',()=>{
  const effect=findEffect('connect_pwa_inbox_summary');
  assert.doesNotMatch(effect,/from\(['"]conversation_user_state['"]\)\.select/);
  assert.match(effect,/conversationStateRowsRef/);
});

test('own receipt updates the read floor without clearing a newer cached incoming message',async()=>{
  const h=setup();load('lib/conversation-state-sync.ts',h.context);load('lib/chat-recovery.ts',h.context);
  h.context.pwaInboxSummary.current.lastIncoming.chat='2026-12-25T10:01:00.000Z';
  const dispose=vm.runInContext(findEffect('createConversationStateSync('),h.context);await turn();
  h.status('SUBSCRIBED');await turn();h.emit(ownRow);await turn();
  assert.equal(h.context.readCache.current.chat,stamp);assert.equal(h.unread(),2);assert.equal(h.dismissed.length,0);
  h.context.activePreviewUser.current='different-account';h.emit({...ownRow,last_read_at:'2026-12-25T10:02:00.000Z'});await turn();
  assert.equal(h.context.readCache.current.chat,stamp);dispose();
});
test('actual PWA activity effect uses a local timer to expire typing, voice and activity without a query',()=>{
  let now=Date.parse(stamp),timer=null,typing=false,recording=false,activity=null;
  class Clock extends Date{static now(){return now;}}
  const expiry=new Date(now+8000).toISOString();
  const context=vm.createContext({Date:Clock,user:{id:'owner'},activeChat:'chat',conversationStateRows:{owner:'owner',rows:[{...peerRow,typing_until:expiry,recording_until:expiry,activity_kind:'voice',activity_until:expiry}]},window:{setTimeout(fn,delay){timer={fn,delay};return 1},clearTimeout(){timer=null}},setTyping(value){typing=value},setPeerRecording(value){recording=value},setPeerActivity(value){activity=value}});
  load('lib/conversation-state-sync.ts',context);
  const dispose=vm.runInContext(findEffect('projectConversationActivity('),context);
  assert.equal(typing,true);assert.equal(recording,true);assert.equal(activity.kind,'voice');assert.equal(timer.delay,8000);
  now+=8000;timer.fn();assert.equal(typing,false);assert.equal(recording,false);assert.equal(activity,null);dispose();assert.equal(timer,null);
});
