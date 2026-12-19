const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const ts=require('typescript');
const read=f=>readFileSync(resolve(__dirname,'..',f),'utf8');
function load(f){
 const out={};
 Function('exports',ts.transpileModule(read(f),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText)(out);
 return out;
}
test('a stuck message request settles, aborts, and leaves the next operation free to run',async()=>{
 const {chatDeadline}=load('lib/chat-recovery.ts');
 let signal;
 await assert.rejects(chatDeadline(s=>{signal=s;return new Promise(()=>{});},15),{name:'TimeoutError'});
 assert.equal(signal.aborted,true);
 assert.equal(await chatDeadline(async()=>42,100),42);
});
test('all views share a confirmed thumbnail miss, but retry transient failures and isolate sessions',async()=>{
 const {createSignedMediaCache}=load('lib/media-cache.ts');
 let calls=0,now=0,lease=1,result=null;
 const io=createSignedMediaCache({lease:()=>lease, now:()=>now,cached:async()=>null,sign:async()=>{calls++;return result;}});
 const sign=()=>io.resolve('owner','connect-attachments','original__thumb.webp');
 assert.deepEqual(await Promise.all([sign(),sign(),sign()]),[undefined,undefined,undefined]);
 await sign(); assert.equal(calls,1);
 lease=2; result=undefined; await sign(); await sign(); assert.equal(calls,3);
 result=null;await sign();await sign();assert.equal(calls,4);
 now=3600001;result='https://example.test/preview';assert.equal(await sign(),result);
 assert.equal(calls,5);
});
test('thumbnail cache distinguishes confirmed absence from generic 400 and temporary failures',()=>{
 const {missingPhotoThumbnail}=load('lib/chat-recovery.ts');
 const path='original__thumb.webp';
 assert.ok(missingPhotoThumbnail('connect-attachments',path,{status:400,statusCode:'404'}));
 assert.ok(missingPhotoThumbnail('connect-attachments',path,{status:404}));
 for(const err of [{status:400},{status:503},{statusCode:'403'},{name:'AbortError'}])
   assert.equal(missingPhotoThumbnail('connect-attachments',path,err),false);
 assert.equal(missingPhotoThumbnail('connect-attachments','original',{status:404}),false);
});
test('single photo and album publish a preview marker only after the thumbnail upload succeeds',()=>{
 const s=read('app/page.tsx');
 assert.equal((s.match(/await storePhotoAttachment\(/g)||[]).length,2);
 assert.match(s,/const originalPath=.*__img_.*;/);
 assert.match(s,/if\(!preview\)return path/);
 assert.match(s,/if\(!error\)return originalPath/);
});
test('the chat polls immediately on network recovery and keeps deferred auth retries bounded',()=>{
 const s=read('app/page.tsx');
 assert.match(s,/addEventListener\('online',onVisible\)/);
 assert.match(s,/removeEventListener\('online',onVisible\)/);
 assert.match(s,/if\(connectionStatus!=='reconnecting'\)return;/);
 assert.match(s,/chatDeadline\(signal=>query\.order/);
});
test('a late response does not continue a timed-out operation and cancellation is forwarded',async()=>{
 const {chatDeadline}=load('lib/chat-recovery.ts');
 const upstream=new AbortController();
 let signal,resolveLate;
 const p=chatDeadline(s=>{signal=s;return new Promise(resolve=>{resolveLate=resolve;});},1000,upstream.signal);
 await Promise.resolve();
 upstream.abort();
 await assert.rejects(p,{name:'AbortError'});
 assert.equal(signal.aborted,true);
 resolveLate('too late');
 await assert.rejects(p,{name:'AbortError'});
});
test('photo preparation returns the original-only path for an unavailable preview',async()=>{
 const page=read('app/page.tsx');
 const code=page.slice(page.indexOf('  async function storePhotoAttachment('),page.indexOf('  async function uploadChatFile('));
 const js=ts.transpileModule(code,{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
 const {chatDeadline}=load('lib/chat-recovery.ts');
 let preview=null,error=null;
 const make=Function('chatDeadline','connectImageFileSize','makePhotoPreview','photoPreviewPath',js+'\nreturn storePhotoAttachment;')(
  chatDeadline,async()=>({width:1024,height:768}),async()=>preview,path=>path+'__thumb.webp');
 const uploaded=[];
 const client={storage:{from:()=>({upload:async(path)=>{uploaded.push(path);return {error};}})}};
 assert.equal(await make(client,'photo',{}),'photo');
 assert.equal(uploaded.length,0);
 preview=new Blob(['thumbnail']);
 error=Error('storage unavailable');
 assert.equal(await make(client,'photo',{}),'photo');
 error=null;
 assert.equal(await make(client,'photo',{}),'photo__img_1024x768');
 assert.deepEqual(uploaded,['photo__img_1024x768__thumb.webp','photo__img_1024x768__thumb.webp']);
});
test('a newly received sticker absent from the cached catalog asks for one refresh per window',()=>{
 const {takeUnknownChatStickers}=load('lib/chat-recovery.ts');
 const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
 const seen=new Map();
 const text=(id)=>'[[connect-custom-sticker:'+id+']]';
 assert.deepEqual(takeUnknownChatStickers([text(a),text(b),text(b),'plain text'],new Set([a]),seen,0),[b]);
 assert.deepEqual(takeUnknownChatStickers([text(b)],new Set(),seen,1000),[]);
 assert.deepEqual(takeUnknownChatStickers([text(b)],new Set(),seen,60001),[b]);
 assert.deepEqual(takeUnknownChatStickers([text(b)],new Set([b]),seen,120002),[]);
});
test('reconnect status is never painted over an actionable send notice',()=>{
 const s=read('app/page.tsx');
 assert.ok(s.includes("connectionStatus!=='online' && !notice &&"));
 assert.ok(s.includes('onClick={() => setNotice(\'\')}'));
});
test('the real canvas path accepts a size-limited JPEG preview when the WebP encoder falls back to PNG',async()=>{
 const js=ts.transpileModule(read('lib/chat-thumbnails.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
 const exports={};
 const encodes=[];
 let revoked=false;
 class FixtureImage{
  naturalWidth=1280;naturalHeight=960;
  set src(_){this.onload();}
 }
 const canvas={width:0,height:0,getContext:()=>({drawImage(){}}),
  toBlob(cb,format){encodes.push(format);cb(new Blob(['encoded'],{type:format==='image/webp'?'image/png':format}));}};
 Function('exports','URL','Image','document',js)(exports,
  {createObjectURL:()=> 'blob:fixture',revokeObjectURL:()=>{revoked=true;}},
  FixtureImage,{createElement:()=>canvas});
 const result=await exports.makePhotoPreview({type:'image/jpeg',size:333735});
 assert.equal(result?.type,'image/jpeg');
 assert.deepEqual(encodes,['image/webp','image/jpeg']);
 assert.deepEqual([canvas.width,canvas.height],[480,360]);
 assert.equal(revoked,true);
 encodes.length=0;
 const transparent=await exports.makePhotoPreview({type:'image/png',size:333735});
 assert.equal(transparent?.type,'image/png');
 assert.deepEqual(encodes,['image/webp']);
});
test('photo previews are uploaded and forwarded with their real MIME type',()=>{
 const s=read('app/page.tsx');
 assert.match(s,/photoPreviewPath\(originalPath\),preview,\{contentType:preview\.type,upsert:false\}/);
 assert.match(s,/contentType:fallback\.data\.type\|\|\(sibling\.endsWith\('webp'\)/);
});
