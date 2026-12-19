const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const read=path=>fs.readFileSync(path,'utf8');
const out={};
Function('exports',ts.transpileModule(read('lib/alina-pilot-ui.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(out);
const {alinaDraft,alinaEntries,alinaPilotRpc}=out;
function fixture(id,response=Promise.resolve({data:true,error:null})){
 const calls=[];
 const client={auth:{getSession:async()=>({data:{session:id?{user:{id}}:null},error:null})},rpc(name,args){calls.push([name,args]);return {abortSignal:()=>response};}};
 return {calls,client};
}
test('pilot never sends a request under a different or anonymous active session',async()=>{
 for(const actor of [null,'different']){
  const {client,calls}=fixture(actor);assert.deepEqual(await alinaPilotRpc(client,'owner',new AbortController().signal,'connect_alina_pilot_list'),{kind:'denied'});assert.deepEqual(calls,[]);
 }
});
test('replaced-session response is ignored and server denial is fail-closed',async()=>{
 let finish, started;const ready=new Promise(r=>{started=r;});const data=new Promise(r=>{finish=r;});
 const client={auth:{getSession:async()=>({data:{session:{user:{id:'owner'}}},error:null})},rpc:()=>({abortSignal:()=>{started();return data;}})};
 const cancel=new AbortController();const answer=alinaPilotRpc(client,'owner',cancel.signal,'connect_alina_pilot_list');
 await ready;cancel.abort();finish({data:[{body:'synthetic prior owner text'}],error:null});assert.deepEqual(await answer,{kind:'cancelled'});
 const refused=fixture('owner',Promise.resolve({data:null,error:{code:'42501'}}));
 assert.deepEqual(await alinaPilotRpc(refused.client,'owner',new AbortController().signal,'connect_alina_pilot_send',{id:'known',body:'synthetic'}),{kind:'denied'});
});
test('an uncertain send retries with exactly the same UUID and text',async()=>{
 let count=0;const id='00000000-0000-4000-8000-000000000001';const make=()=>{count++;return id;};
 const draft=alinaDraft(null,'  synthetic  ',make);assert.deepEqual(draft,{id,body:'synthetic'});
 assert.equal(alinaDraft(draft,'different',make),draft);assert.equal(count,1);
 assert.equal(alinaDraft(null,'  ',make),null);assert.equal(alinaDraft(null,'a'.repeat(2001),make),null);
 const {client,calls}=fixture('owner',Promise.resolve({data:draft.id,error:null}));const signal=new AbortController().signal;
 await alinaPilotRpc(client,'owner',signal,'connect_alina_pilot_send',draft);await alinaPilotRpc(client,'owner',signal,'connect_alina_pilot_send',alinaDraft(draft,'different',make));
 assert.deepEqual(calls,Array.from({length:2},()=>['connect_alina_pilot_send',{p_id:id,p_body:'synthetic'}]));
});
test('history is bounded, chronological and rendered as literal text; no pilot polling, storage or files',()=>{
 const rows=Array.from({length:35},(_,i)=>({id:String(i),body:'<script>synthetic</script>',created_at:new Date(i*1000).toISOString(),reply:null,replied_at:null})).reverse();
 const result=alinaEntries([...rows,{body:'malformed'}]);assert.equal(result.length,30);assert.equal(result[0].id,'5');assert.equal(result[29].id,'34');assert.equal(result[0].body,'<script>synthetic</script>');
 const page=read('app/page.tsx'),component=read('components/ConnectAlinaPilot.tsx');
 assert.match(page,/!user \|\| authGate!=='verified' \|\| setup/);
 assert.match(page,/tab === 'chats'[\s\S]*?<ConnectAlinaPilot key=\{user.id\}/);
 assert.match(component,/result\.data===true/);assert.match(component,/if\(!allowed\)return null/);assert.match(component,/<p>\{row\.body\}<\/p>/);assert.match(component,/<p>\{row\.reply\}<\/p>/);
 assert.doesNotMatch(component,/dangerouslySetInnerHTML|setInterval|localStorage|sessionStorage|type="file"/);
});
