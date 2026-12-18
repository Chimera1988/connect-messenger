const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const {chromium} = require('playwright-core');
const read = path => readFileSync(join(__dirname,'..',path),'utf8');

test('Chats no longer repeats Contacts in its title bar', () => {
  const page=read('app/page.tsx');
  const header=page.match(/<header className="home-header">([\s\S]*?)<\/header>/)?.[1];
  assert.ok(header?.includes('home-brand'));
  assert.ok(!header.includes('<button') && !header.includes('new-chat'),'only the Connect brand remains in this header');
  assert.match(page,/id: 'contacts' as const, label: 'Контакты'/);
  assert.match(page,/onClick=\{\(\) => switchTab\(item\.id\)\}/);
});
test('PWA call controls use a shared glass style and pill endcaps without changing other platforms', async () => {
  const global = [...read('app/layout.tsx').matchAll(/import '\.\/(.+\.css)';/g)]
    .map(([,name])=>read('app/'+name)).join('\n');
  const hub = read('components/ConnectCallsHub.tsx');
  const layout = hub.match(/<style>\{`([\s\S]*?)`\}<\/style>/)?.[1];
  assert.ok(layout,'use actual Calls layout styles');
  const browser=await chromium.launch({executablePath:process.env.CONNECT_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    for(const [width,theme] of [[320,'dark'],[390,'light']]) {
      const page=await browser.newPage({viewport:{width,height:720},hasTouch:true,isMobile:true});
      await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>${global}\n${layout}</style>
      <main class="connect-app ${theme}" data-connect-pwa-list-parity="true" style="--accent:#198f78">
        <section class="main-view"><div class="connect-call-history-screen connect-pwa-call-journal">
          <div class="connect-call-history-head"><h1>Звонки</h1><div class="connect-call-history-head-actions"><span>100 записей</span>
            <button type="button" class="connect-call-new" aria-label="Позвонить контакту">⌕</button>
            <div class="connect-call-editor-menu"><button type="button" class="connect-call-editor-more" aria-label="Действия с журналом" aria-expanded="false">•••</button></div>
          </div></div>
          <div class="connect-call-history-filters"><button type="button" aria-pressed="true">Все</button><button type="button" aria-pressed="false">Пропущенные</button></div>
          <div class="connect-call-history-item"><button type="button" class="connect-call-redial" aria-label="Перезвонить">⌕</button></div>
        </div></section>
      </main>`);
      const snapshot=()=>page.getByRole('button').evaluateAll(nodes=>nodes.map(el=>{
        const s=getComputedStyle(el),b=el.getBoundingClientRect();
        return {round:parseFloat(s.borderTopLeftRadius)>=b.height/2,background:s.background,border:s.borderTopColor,
          w:b.width,h:b.height,left:b.left,right:b.right};
      }));
      let [dial,menu,all,missed,redial]=await snapshot();
      assert.ok([dial,menu,all,missed,redial].every(b=>b.round),'all visible call controls have rounded endcaps');
      assert.deepEqual([dial.w,dial.h],[menu.w,menu.h],'header buttons use the same circular frame');
      assert.ok(dial.right<=width && menu.right<=width,'header controls fit at phone widths');
      assert.equal(dial.background,menu.background);
      assert.equal(dial.background,redial.background);
      assert.equal(dial.background,missed.background);
      assert.equal(dial.border,redial.border);
      assert.notEqual(all.background,missed.background,'selected filter remains identifiable');
      await page.evaluate(()=>{
        window.taps=0;
        document.querySelectorAll('button').forEach(el=>el.addEventListener('click',()=>window.taps++));
      });
      for(const name of ['Позвонить контакту','Действия с журналом','Пропущенные','Перезвонить'])await page.getByRole('button',{name}).tap();
      assert.equal(await page.evaluate(()=>window.taps),4);
      await page.locator('.connect-app').evaluate(el=>el.removeAttribute('data-connect-pwa-list-parity'));
      [dial,menu,,,redial]=await snapshot();
      assert.ok(!dial.round && !menu.round && !redial.round,'no inherited PWA styling outside PWA');
      await page.close();
    }
  } finally {await browser.close();}
});
