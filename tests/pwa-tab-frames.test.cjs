const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const {chromium} = require('playwright-core');
const read = path => readFileSync(join(__dirname,'..',path),'utf8');

test('PWA tab cards share soft endcaps while lists retain square interior edges', async () => {
  const css = [...read('app/layout.tsx').matchAll(/import '\.\/(.+\.css)';/g)]
    .map(([,name])=>read('app/'+name)).join('\n');
  const calls = read('components/ConnectCallsHub.tsx').match(/<style>\{\x60([\s\S]*?)\x60\}<\/style>/)?.[1];
  assert.ok(calls,'load journal component styles as well as root styles');
  const browser = await chromium.launch({executablePath:process.env.CONNECT_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    for(const [width,theme] of [[320,'dark'],[390,'light']]) {
      const page = await browser.newPage({viewport:{width,height:820},hasTouch:true,isMobile:true});
      const dialogs = `<div class="dialog-entry"><button class="dialog-row">Чат</button></div>`;
      const contacts = `<button class="contact-row">Контакт</button>`;
      const row = `<button class="settings-menu-row">Пункт</button>`;
      await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}\n${calls}</style>
        <main class="connect-app ${theme}" data-connect-pwa-list-parity="true" style="--accent:#198f78">
          <div class="main-view">
            <label class="search-field"><input aria-label="Поиск"></label>
            <div class="chat-rows" id="single-chat">${dialogs}</div>
            <div class="chat-rows" id="many-chats">${dialogs.repeat(3)}</div>
            <div class="contact-rows" id="single-contact">${contacts}</div>
            <div class="contact-rows" id="many-contacts">${contacts.repeat(3)}</div>
            <div class="settings-content"><button class="settings-profile">Профиль</button>
              <div class="settings-menu"><div class="settings-segment-start">${row}</div>
              <div>${row}</div><div class="settings-segment-end">${row}</div>
              <div class="settings-segment-start settings-segment-end">${row}</div></div>
            </div>
          </div>
          <div class="connect-pwa-call-journal"><div class="connect-call-history-list"><div class="connect-call-history-item">Звонок</div></div></div>
          <nav class="bottom-nav"></nav>
        </main>`);
      const ends = selector=>page.locator(selector).evaluateAll(els=>els.map(el=>{
        const s=getComputedStyle(el);
        return ['borderTopLeftRadius','borderTopRightRadius','borderBottomLeftRadius','borderBottomRightRadius'].map(k=>parseFloat(s[k]));
      }));
      for(const selector of ['.search-field','.settings-profile','.bottom-nav']) assert.deepEqual(await ends(selector),[[999,999,999,999]],selector);
      for(const selector of ['#single-chat .dialog-entry','#single-chat .dialog-row','#single-contact .contact-row','.connect-call-history-list'])
        assert.deepEqual(await ends(selector),[[32,32,32,32]],selector);
      for(const selector of ['#many-chats .dialog-entry','#many-contacts .contact-row'])
        assert.deepEqual(await ends(selector),[[32,32,0,0],[0,0,0,0],[0,0,32,32]],selector);
      assert.deepEqual(await ends('.settings-menu > div'),[[32,32,0,0],[0,0,0,0],[0,0,32,32],[32,32,32,32]]);
      assert.equal(await page.locator('#single-chat .dialog-entry').evaluate(el=>getComputedStyle(el).overflow),'visible','chat menu must not be clipped');
      await page.locator('.connect-app').evaluate(el=>el.removeAttribute('data-connect-pwa-list-parity'));
      assert.deepEqual(await ends('#single-chat .dialog-entry'),[[19,19,19,19]]);
      assert.deepEqual(await ends('.connect-call-history-list'),[[22,22,22,22]]);
      await page.close();
    }
  } finally {await browser.close();}
});
