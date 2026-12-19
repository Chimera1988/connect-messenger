const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const {chromium}=require('playwright-core');

test('consecutive chat voices use one real audio element and stop at text or chat exit',async()=>{
  const browser=await chromium.launch({executablePath:process.env.CONNECT_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    const page=await browser.newPage();
    await page.setContent('<section class="message-stream"><div class="message-day-group"><button data-connect-queued-voice id="a">A</button></div><div class="message-day-group"><button data-connect-queued-voice id="b">B</button></div><div class="message-day-group">Text</div><div class="message-day-group"><button data-connect-queued-voice id="c">C</button></div><div class="message-day-group"><button data-connect-queued-voice id="d">D</button></div></section><section class="message-stream"><div class="message-day-group"><button data-connect-queued-voice id="e">E</button></div></section>');
    const js=ts.transpileModule(fs.readFileSync('lib/pwa-voice-queue.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
    await page.addScriptTag({content:'var exports={};\n'+js});
    await page.evaluate(()=>{
      const sample=new ArrayBuffer(4044),v=new DataView(sample);
      for(const [at,text] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']])for(let i=0;i<text.length;i++)v.setUint8(at+i,text.charCodeAt(i));
      for(const [at,value] of [[4,4036],[16,16],[24,8000],[28,16000],[40,4000]])v.setUint32(at,value,true);
      for(const [at,value] of [[20,1],[22,1],[32,2],[34,16]])v.setUint16(at,value,true);
      const urls=Array.from({length:5},()=>URL.createObjectURL(new Blob([sample],{type:'audio/wav'})));
      const {registerQueuedVoice,claimQueuedVoice,playNextQueuedVoice,releaseQueuedVoice}=window.exports;
      window.played=[];window.ended=[];
      [...document.querySelectorAll('button')].forEach((button,i)=>{
        const start=()=>{
          const audio=claimQueuedVoice(button,{
            play:()=>window.played.push([button.id,audio]),
            ended:()=>{window.ended.push(button.id);playNextQueuedVoice(button);},
          });
          audio.src=urls[i];
          return audio.play();
        };
        registerQueuedVoice(button,()=>{void start();});
        button.addEventListener('click',()=>{void start();});
      });
      window.exitVoice=()=>releaseQueuedVoice(document.querySelector('#c'));
    });
    await page.click('#a');
    await page.waitForFunction(()=>window.ended.includes('b'));
    assert.deepEqual(await page.evaluate(()=>window.played.map(([id])=>id)),['a','b']);
    assert.equal(await page.evaluate(()=>window.played[0][1]===window.played[1][1]),true);
    await page.click('#c');
    await page.waitForFunction(()=>window.played.some(([id])=>id==='c'));
    await page.evaluate(()=>window.exitVoice());
    assert.equal(await page.evaluate(()=>window.played.at(-1)[1].paused),true);
    assert.deepEqual(await page.evaluate(()=>window.played.map(([id])=>id)),['a','b','c']);
  } finally {await browser.close();}
});

test('the chat opts in only recorded voice notes in the PWA',()=>{
  const page=fs.readFileSync('app/page.tsx','utf8');
  assert.match(page,/const queuedVoice=Boolean\(voiceNote&&!isNativeMediaRuntime\(\)\)/);
  assert.match(page,/attachment_kind==='audio' \? <div className="connect-audio-download"><VoicePlayer voiceNote /);
  assert.doesNotMatch(page,/isPlayableAudioFile\(m\) \? <VoicePlayer voiceNote /);
});
