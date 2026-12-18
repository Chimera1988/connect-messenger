const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright-core');

const source = path => readFileSync(join(__dirname, '..', path), 'utf8');
const css = source('app/globals.css') + source('app/liquid-glass.css');
const hub = source('components/ConnectCallsHub.tsx');
const order = hub.slice(hub.indexOf('.connect-app .bottom-nav>.connect-calls-tab {'), hub.indexOf('.connect-app .bottom-nav>.connect-calls-tab svg'));
const markup = (pwa, calls) => `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}${order}</style>
<div class="connect-app" ${pwa ? 'data-connect-pwa-list-parity="true"' : ''}>
  <nav class="bottom-nav" aria-label="Основная навигация">
    <button class="nav-tab selected">Чаты</button>
    <button class="nav-tab">Контакты</button>
    <button class="nav-tab">Настройки</button>
    ${calls ? '<button class="nav-tab connect-calls-tab">Звонки</button>' : ''}
  </nav>
</div>`;
const nav = '.bottom-nav';
const capsule = el => {
  const s = getComputedStyle(el, '::before');
  const box = el.getBoundingClientRect();
  const width = parseFloat(s.width);
  const x = box.left + el.clientLeft + parseFloat(s.left) + new DOMMatrixReadOnly(s.transform === 'none' ? '' : s.transform).m41 + width / 2;
  return {x, width, scale: s.scale, animation: s.animationName, transition: s.transitionDuration, hit: s.pointerEvents, content: s.content};
};
async function setup(page, pwa = true, calls = true) {
  await page.setContent(markup(pwa, calls));
  await page.evaluate(() => {
    window.openedTab = 'Чаты';
    const dock = document.querySelector('.bottom-nav');
    dock.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;
      window.openedTab = button.textContent;
      // Calls overlays the existing tab until the user opens a different tab.
      for (const b of dock.querySelectorAll('button')) {
        if (button.classList.contains('connect-calls-tab') && b !== button) continue;
        b.classList.toggle('selected', b === button);
      }
    });
  });
}
async function assertCentered(page, name) {
  const x = await page.getByRole('button', {name}).evaluate(el => {const r = el.getBoundingClientRect();return (r.left+r.right)/2;});
  await page.waitForFunction(({sel, x}) => {
    const el = document.querySelector(sel);
    const s = getComputedStyle(el, '::before');
    const m = new DOMMatrixReadOnly(s.transform === 'none' ? '' : s.transform);
    return Math.abs(el.getBoundingClientRect().left + el.clientLeft + parseFloat(s.left) + m.m41 + parseFloat(s.width)/2 - x) < 3;
  }, {sel: nav, x}, {timeout: 2000});
}
test('PWA dock slides and briefly stretches on touch, without moving or delaying its four buttons', async () => {
  const browser = await chromium.launch({executablePath: process.env.CONNECT_CHROMIUM_PATH || undefined, args:['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport:{width:390,height:750},hasTouch:true,isMobile:true});
    await setup(page);
    const dock = page.locator(nav);
    const buttons = page.getByRole('button');
    const positions = () => buttons.evaluateAll(els => els.map(el => el.getBoundingClientRect().left));
    const atRest = await positions();
    const seen = new Set();
    for (const name of ['Настройки','Звонки','Контакты','Чаты']) {
      const x0 = (await dock.evaluate(capsule)).x;
      const button = page.getByRole('button',{name});
      const destination = await button.evaluate(el => {const r = el.getBoundingClientRect();return (r.left+r.right)/2;});
      // Capture the animations immediately when the real click reaches the dock.
      await dock.evaluate(el => el.addEventListener('click', () => {
        getComputedStyle(el, '::before').transform;
        for (const animation of el.getAnimations({subtree:true})) {
          if (animation.effect?.target === el) {
            animation.pause();
            animation.currentTime = 95;
          }
        }
      }, {once:true}));
      await button.tap();
      assert.equal(await page.evaluate(() => window.openedTab), name);
      assert.deepEqual(await positions(), atRest);
      const moving = await dock.evaluate(capsule);
      assert.equal(moving.hit, 'none');
      assert.ok(parseFloat(moving.scale) > 1.04, 'glass briefly stretches horizontally');
      assert.ok(moving.x > Math.min(x0,destination) && moving.x < Math.max(x0,destination), 'glass travels between tabs');
      assert.ok(moving.animation !== 'none' && !seen.has(moving.animation), 'stretch restarts when switching destinations');
      seen.add(moving.animation);
      await dock.evaluate(el => el.getAnimations({subtree:true}).filter(a => a.effect?.target === el).forEach(a => a.finish()));
      await assertCentered(page,name);
    }
    await page.emulateMedia({reducedMotion:'reduce'});
    await setup(page,true,false);
    await page.getByRole('button',{name:'Настройки'}).tap();
    const quiet = await dock.evaluate(capsule);
    assert.equal(quiet.animation,'none');
    assert.equal(quiet.transition,'0s');
    await assertCentered(page,'Настройки');
    await setup(page,false);
    assert.equal((await dock.evaluate(capsule)).content,'none','native-like shell does not receive the PWA capsule');
  } finally { await browser.close(); }
});
