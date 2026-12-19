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
      const callRow = `<div class="connect-call-history-item"><span class="connect-call-history-avatar">А</span><div class="connect-call-history-details"><strong>Контакт</strong><small>Исходящий · 0:11</small></div><div class="connect-call-history-actions"><div class="connect-call-history-date"><time>19 дек. 2026 г.</time><span>10:00</span></div><button class="connect-call-redial" aria-label="Перезвонить">☎</button></div></div>`;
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
          <div class="connect-pwa-call-journal" style="position:fixed;inset:0 12px auto;z-index:100"><div class="connect-call-history-list">${callRow.repeat(3)}</div></div>
          <nav class="bottom-nav"></nav>
        </main>`);
      const ends = selector=>page.locator(selector).evaluateAll(els=>els.map(el=>{
        const s=getComputedStyle(el);
        return ['borderTopLeftRadius','borderTopRightRadius','borderBottomLeftRadius','borderBottomRightRadius'].map(k=>parseFloat(s[k]));
      }));
      for(const selector of ['.search-field','.settings-profile','.bottom-nav']) assert.deepEqual(await ends(selector),[[999,999,999,999]],selector);
      for(const selector of ['#single-chat .dialog-entry','#single-chat .dialog-row','#single-contact .contact-row'])
        assert.deepEqual(await ends(selector),[[32,32,32,32]],selector);
      for(const selector of ['#many-chats .dialog-entry','#many-contacts .contact-row'])
        assert.deepEqual(await ends(selector),[[32,32,0,0],[0,0,0,0],[0,0,32,32]],selector);
      assert.deepEqual(await ends('.settings-menu > div'),[[32,32,0,0],[0,0,0,0],[0,0,32,32],[32,32,32,32]]);
      assert.equal(await page.locator('#single-chat .dialog-entry').evaluate(el=>getComputedStyle(el).overflow),'visible','chat menu must not be clipped');
      const callCards = page.locator('.connect-call-history-item');
      assert.deepEqual(await ends('.connect-call-history-item'),[[32,32,32,32],[32,32,32,32],[32,32,32,32]]);
      const boxes = await Promise.all([0,1,2].map(i=>callCards.nth(i).boundingBox()));
      assert.deepEqual(boxes.slice(1).map((box,i)=>box.y-boxes[i].y-boxes[i].height),[6,6]);
      assert.ok(boxes.every(box=>box.x>=0&&box.x+box.width<=width));
      const redial = page.getByRole('button',{name:'Перезвонить'}).nth(1);
      await redial.evaluate(el=>el.addEventListener('click',()=>el.dataset.clicked='yes'));
      await redial.tap({timeout:2000});
      assert.equal(await redial.getAttribute('data-clicked'),'yes');
      await page.locator('.connect-app').evaluate(el=>el.removeAttribute('data-connect-pwa-list-parity'));
      assert.deepEqual(await ends('#single-chat .dialog-entry'),[[19,19,19,19]]);
      assert.deepEqual(await ends('.connect-call-history-list'),[[22,22,22,22]]);
      assert.deepEqual(await ends('.connect-call-history-item'),[[0,0,0,0],[0,0,0,0],[0,0,0,0]]);
      await page.close();
    }
  } finally {await browser.close();}
});

test('PWA chat and profile bars use the dock pill; profile cards share its softer frame', async () => {
  const css = [...read('app/layout.tsx').matchAll(/import '\.\/(.+\.css)';/g)]
    .map(([,name])=>read('app/'+name)).join('\n');
  const browser = await chromium.launch({executablePath:process.env.CONNECT_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    for(const [width,theme] of [[320,'dark'],[390,'light']]) {
      const page = await browser.newPage({viewport:{width,height:820},hasTouch:true,isMobile:true});
      await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
        <main class="connect-app ${theme}" data-connect-pwa-list-parity="true">
          <div class="chat-view"><header class="chat-header"><button class="back-btn">Назад</button></header></div>
          <div class="profile-view"><header class="profile-top"><button class="icon-btn">Назад</button><strong>Профиль</strong></header>
            <div class="profile-content"><section class="profile-hero"><span class="person-avatar avatar-lg"></span></section>
              <nav class="connect-profile-library-links"><button class="connect-profile-library-link">Фото</button><button class="connect-profile-library-link">Видео</button><button class="connect-profile-library-link">Музыка</button></nav>
              <section class="profile-about">О себе</section>
              <form class="profile-edit connect-profile-edit-inline"><section class="connect-profile-edit-section">Имя</section></form>
            </div>
          </div>
          <nav class="bottom-nav"></nav>
        </main>`);
      const radius = selector=>page.locator(selector).evaluateAll(els=>els.map(el=>parseFloat(getComputedStyle(el).borderTopLeftRadius)));
      for(const selector of ['.chat-header','.profile-top','.bottom-nav'])
        assert.deepEqual(await radius(selector),[999],selector);
      for(const selector of ['.profile-hero','.profile-about','.connect-profile-edit-section'])
        assert.deepEqual(await radius(selector),[32],selector);
      assert.deepEqual(await radius('.connect-profile-library-link'),[999,999,999]);
      assert.equal(await page.locator('.profile-top').evaluate(el=>getComputedStyle(el).borderTopWidth),'1px');
      for(const header of ['.chat-header','.profile-top']){
        const box=await page.locator(header).boundingBox();
        assert.ok(box.x>0&&width-(box.x+box.width)>0,header+' is inset on both sides');
      }
      await page.locator('.connect-app').evaluate(el=>el.removeAttribute('data-connect-pwa-list-parity'));
      assert.deepEqual(await radius('.profile-top'),[0]);
      assert.deepEqual(await radius('.chat-header'),[19]);
      assert.deepEqual(await radius('.profile-hero'),[24]);
      assert.deepEqual(await radius('.connect-profile-library-link'),[20,20,20]);
      await page.close();
    }
  } finally {await browser.close();}
});
