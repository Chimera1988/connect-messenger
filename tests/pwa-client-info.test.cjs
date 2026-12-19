const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const test = require('node:test');
const read = p => readFileSync(join(__dirname,'..',p),'utf8');
const base = 'https://project.supabase.co';
const path = base+'/rest/v1/messages';
const sha = '0123456789abcdef0123456789abcdef01234567';
function load(window={}, env={NEXT_PUBLIC_CONNECT_PWA_VERSION:'3.0.0',NEXT_PUBLIC_CONNECT_PWA_BUILD:sha}){
  const exports={};
  vm.runInNewContext(ts.transpileModule(read('lib/pwa-supabase-client-info.ts'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,
    {exports,window,process:{env},Request,URL,Headers});
  return exports.pwaSupabaseRequestInit;
}
test('PWA adds only a build label to existing Supabase SDK headers, preserving request options',()=>{
  const label=load(), controller=new AbortController();
  const headers=new Headers({'X-Client-Info':'supabase-js-web/2.57.0','Authorization':'Bearer test-token','apikey':'test-key'});
  const init={headers,method:'POST',body:'{}',signal:controller.signal};
  const out=label(path,init,base);
  assert.equal(out.headers.get('x-client-info'),'supabase-js-web/2.57.0 connect-pwa/3.0.0 build/'+sha);
  assert.equal(out.headers.get('authorization'),'Bearer test-token');
  assert.equal(out.headers.get('apikey'),'test-key');
  assert.equal(headers.get('x-client-info'),'supabase-js-web/2.57.0');
  assert.equal(out.method,init.method);
  assert.equal(out.signal,init.signal);
  assert.equal(out.body,init.body);
  assert.equal(label(path,out,base),out);
  const request = new Request(path,{headers});
  assert.equal(label(request,undefined,base).headers.get('authorization'),'Bearer test-token');
  const override={headers:{authorization:'Bearer override'}};
  assert.equal(label(request,override,base),override);
  assert.equal(label(base+'.example/rest/v1/messages',init,base),init);
  assert.equal(load({ConnectNative:{}})(path,init,base),init);
  assert.equal(load({}, {NEXT_PUBLIC_CONNECT_PWA_VERSION:'private',NEXT_PUBLIC_CONNECT_PWA_BUILD:'private'})(path,init,base).headers.get('x-client-info'),'supabase-js-web/2.57.0 connect-pwa/unknown build/unknown');
});
test('all four browser SDK fetch paths apply the label and deployment config exposes the build revision',()=>{
  for(const name of ['app/page.tsx','components/ConnectCallBridge.tsx','components/ConnectCallsHub.tsx','components/InvitationCodes.tsx'])
    assert.match(read(name),/pwaSupabaseRequestInit\(input,init,(?:supabaseUrl|url)\)/,name);
  assert.match(read('next.config.mjs'),/NEXT_PUBLIC_CONNECT_PWA_BUILD: .*VERCEL_GIT_COMMIT_SHA/);
});
test('the real call bridge forwards the marker through both direct and proxy URLs',async()=>{
  const bridge=read('components/ConnectCallBridge.tsx');
  const start=bridge.indexOf('const bridgeFetch:');
  const fragment=bridge.slice(start,bridge.indexOf('\n};',start)+3);
  const compiled=ts.transpileModule(fragment,{compilerOptions:{target:ts.ScriptTarget.ES2020}}).outputText;
  for(const origin of ['https://connect-chat.duckdns.org','https://connect-messenger-mu.vercel.app']){
    const window={location:{origin,hostname:new URL(origin).hostname}};
    let outbound;
    const fetch=(...args)=>{outbound=new Request(...args);return Promise.resolve(new Response('ok'));};
    const wrapped=vm.runInNewContext(compiled+'\nbridgeFetch',{window,fetch,supabaseUrl:base,pwaSupabaseRequestInit:load(window),Request,URL});
    const rq=new Request(path,{method:'POST',headers:{'x-client-info':'supabase-js-web/2.57.0',authorization:'Bearer synthetic'},body:'synthetic'});
    await wrapped(rq);
    assert.equal(outbound.url,origin.includes('duckdns')?origin+'/supabase/rest/v1/messages':path);
    assert.equal(outbound.method,'POST');
    assert.equal(await outbound.text(),'synthetic');
    assert.equal(outbound.headers.get('authorization'),'Bearer synthetic');
    assert.ok(outbound.headers.get('x-client-info').endsWith('build/'+sha));
  }
});
