const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const test = require('node:test');
const {chromium} = require('playwright-core');
const read = path => readFileSync(join(__dirname,'..',path),'utf8');

test('only the PWA settings menu uses bare icons and its rows still respond to taps', async () => {
  const css = [...read('app/layout.tsx').matchAll(/import '\.\/(.+\.css)';/g)]
    .map(([,name])=>read('app/'+name)).join('\n');
  assert.ok(read('app/page.tsx').includes('className="settings-menu-row" onClick={()=>setSettingsPage(item.id)}'));
  const browser = await chromium.launch({executablePath:process.env.CONNECT_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
  try {
    for(const theme of ['dark','light']) {
      const page = await browser.newPage({viewport:{width:390,height:720},hasTouch:true,isMobile:true});
      const icon = '<span class="setting-icon"><svg width="19" height="19"></svg></span>';
      await page.setContent(`<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>
        <main class="connect-app ${theme}" data-connect-pwa-list-parity="true" style="--accent:#198f78">
          <div class="settings-menu"><button class="settings-menu-row" onclick="this.dataset.tapped='yes'">${icon}<span>Данные и хранилище</span></button></div>
          <div class="settings-theme">${icon}</div>
        </main>`);
      const menu = page.locator('.settings-menu .setting-icon');
      const style = node => node.evaluate(el=>{
        const s=getComputedStyle(el);
        return [s.backgroundImage,s.backgroundColor,s.borderTopWidth,s.boxShadow,s.width];
      });
      assert.deepEqual(await style(menu),['none','rgba(0, 0, 0, 0)','0px','none','33px']);
      const row = page.getByRole('button',{name:'Данные и хранилище'});
      const session = await page.context().newCDPSession(page);
      await session.send('DOM.enable');
      await session.send('CSS.enable');
      const {root} = await session.send('DOM.getDocument');
      const {nodeId} = await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:'.settings-menu-row'});
      const state = forcedPseudoClasses=>session.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses});
      const tint = ()=>row.evaluate(el=>getComputedStyle(el).backgroundColor);
      const rest = await tint();
      await state(['active']);
      assert.equal(await tint(),rest,'a held PWA row must not tint');
      await state(['focus-visible']);
      assert.equal(await row.evaluate(el=>getComputedStyle(el).outlineWidth),'2px');
      await state([]);
      assert.deepEqual(await menu.locator('svg').evaluate(el=>[el.clientWidth,el.clientHeight]),[24,24]);
      await row.tap();
      assert.equal(await row.getAttribute('data-tapped'),'yes');
      const unchanged = await style(page.locator('.settings-theme .setting-icon'));
      assert.notEqual(unchanged[0],'none');
      await page.locator('.connect-app').evaluate(el=>el.removeAttribute('data-connect-pwa-list-parity'));
      assert.deepEqual(await style(menu),unchanged);
      await state(['active']);
      assert.notEqual(await tint(),rest,'native row still retains its original press tint');
      assert.deepEqual(await menu.locator('svg').evaluate(el=>[el.clientWidth,el.clientHeight]),[19,19]);
      await page.close();
    }
  } finally {await browser.close();}
});

test('PWA settings rows have ten distinct outline icons, including a smile for stickers', () => {
  const page = read('app/page.tsx');
  const menu = page.slice(page.indexOf('className="settings-group settings-menu"'),page.indexOf('className="logout-button"'));
  const defaults = [...menu.matchAll(/id:'(\w+)'(?: as SettingsPage)?,icon:'(\w+)'/g)];
  const overrideSource = page.match(/const PWA_SETTINGS_ICON_OVERRIDES[^=]*=\s*\{([\s\S]*?)\};/)?.[1]??'';
  const overrides = Object.fromEntries([...overrideSource.matchAll(/(\w+):\s*'(\w+)'/g)].map(([,id,icon])=>[id,icon]));
  const icons = Object.fromEntries(defaults.map(([,id,icon])=>[id,overrides[id]??icon]));
  assert.equal(Object.keys(icons).length,10);
  assert.equal(icons.stickers,'smile');assert.equal(icons.devices,'devices');
  assert.equal(new Set(Object.values(icons)).size,10);
  assert.ok(menu.includes('PWA_SETTINGS_ICON_OVERRIDES[item.id]'),'settings render the PWA icon choices');
  const ts = require('typescript');
  const React = require('react');
  const {renderToStaticMarkup} = require('react-dom/server');
  const iconSource = page.slice(page.indexOf('function Icon('),page.indexOf('const avatarColors'));
  const js = ts.transpileModule(iconSource,{compilerOptions:{jsx:ts.JsxEmit.React}}).outputText;
  const Icon = Function('React',js+'\nreturn Icon;')(React);
  const vectors = Object.values(icons).map(name=>renderToStaticMarkup(React.createElement(Icon,{name})));
  assert.equal(new Set(vectors).size,10);
  assert.ok(vectors.every(svg=>svg.includes('stroke-linecap="round"') && /<(path|circle|rect|ellipse)\b/.test(svg)));
});
