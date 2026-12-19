const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {requestOperation, traceDiagnostic, createDiagnostics} = require('../lib/chat-diagnostics.ts');
const store = () => {
  let data;
  return {getItem:()=>data??null,setItem:(_,value)=>{data=value;},removeItem:()=>{data=undefined;}};
};

test('a failed media request is labeled without exposing its URL or raw error', async () => {
  const local = store(), journal = createDiagnostics(()=>local);
  const op = requestOperation('/storage/v1/object/sign/connect-attachments/private-id__thumb.webp','POST');
  assert.equal(op,'media-link');
  const error = new DOMException('secret token, filename and message','TimeoutError');
  await assert.rejects(traceDiagnostic(op,()=>Promise.reject(error),journal.write), value=>value===error);
  assert.match(JSON.stringify(journal.read()),/"operation":"media-link".*"issue":"timeout"/);
  assert.doesNotMatch(local.getItem(),/private-id|secret token|filename|message/);
});

test('successful operations and caller aborts are ignored; server and transport failures are distinct', async () => {
  const local = store(), journal = createDiagnostics(()=>local);
  assert.equal(await traceDiagnostic('send',()=>Promise.resolve(42),journal.write),42);
  await assert.rejects(traceDiagnostic('history',()=>Promise.reject(new DOMException('cancel','AbortError')),journal.write));
  await assert.rejects(traceDiagnostic('history',()=>Promise.reject(new TypeError('network')),journal.write));
  await assert.rejects(traceDiagnostic('send',()=>Promise.reject({status:503,message:'sensitive'}),journal.write));
  assert.deepEqual(journal.read().map(x=>[x.operation,x.issue,x.status]),[['send','http',503],['history','network',undefined]]);
});

test('stored records expire, stay bounded, and clear locally', () => {
  const local = store();
  let time = 1700000000000;
  const journal = createDiagnostics(()=>local,()=>time);
  for(let i=0;i<60;i++){time+=1000;journal.write('auth','timeout',i);}
  assert.equal(journal.read().length,40);
  time += 86400001;
  assert.deepEqual(journal.read(),[]);
  journal.write('send','timeout',2);
  assert.equal(journal.clear(),true);
  assert.deepEqual(journal.read(),[]);
});

test('PWA settings link to the log and observe both send and background refresh', () => {
  const page = fs.readFileSync('app/page.tsx','utf8');
  assert.match(page,/id:'diagnostics',icon:'pulse',title:'Диагностика'/);
  assert.match(page,/settingsPage==='diagnostics' && !isNativeMediaRuntime\(\)/);
  assert.match(page,/traceDiagnostic\('history'/);
  assert.match(page,/traceDiagnostic\('send'/);
});
