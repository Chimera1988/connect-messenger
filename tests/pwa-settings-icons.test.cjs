const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const {chromium} = require('playwright-core');
const read = path => readFileSync(join(__dirname,'..',path),'utf8');

test('only the PWA settings menu uses bare icons and its rows still respond to taps', async () => {
  const css = [...read('app/layout.tsx').matchAll(/import '\.\/(.+\.css)';/g)]
    .map(([,name])=>read('app/'+name)).join('\n');
  assert.ok(read('app/page.tsx').includes('className="settings-menu-row" onClick={()=>setSettingsPage(item.id)}><span className="setting-icon"><Icon'));
  const browser = await chromium.launch({executablePath:process.env.CONNECT_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    for(const theme of ['dark','light']) {
      const page = await browser.newPage({viewport:{width:390,height:720},hasTouch:true,isMobile:true});
      const icon = '<span class="setting-icon"><svg width="19" height="19"></svg></span>';
      await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
        <main class="connect-app ${theme}" data-connect-pwa-list-parity="true" style="--accent:#198f78">
          <div class="settings-menu"><button class="settings-menu-row" onclick="this.dataset.tapped='yes'">${icon}<span>Оформление</span></button></div>
          <div class="settings-theme">${icon}</div>
        </main>`);
      const menu = page.locator('.settings-menu .setting-icon');
      const style = node => node.evaluate(el=>{
        const s=getComputedStyle(el);
        return [s.backgroundImage,s.backgroundColor,s.borderTopWidth,s.boxShadow,s.width];
      });
      assert.deepEqual(await style(menu),['none','rgba(0, 0, 0, 0)','0px','none','33px']);
      const row = page.getByRole('button',{name:'Оформление'});
      await row.tap();
      assert.equal(await row.getAttribute('data-tapped'),'yes');
      const unchanged = await style(page.locator('.settings-theme .setting-icon'));
      assert.notEqual(unchanged[0],'none');
      await page.locator('.connect-app').evaluate(el=>el.removeAttribute('data-connect-pwa-list-parity'));
      assert.deepEqual(await style(menu),unchanged);
      await page.close();
    }
  } finally {await browser.close();}
});
