const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
const { chromium } = require('playwright-core');
const root = path.join(__dirname, '..');

function runnerFixture() {
  const sources = {};
  for (const [id, file] of Object.entries({
    react: 'react/cjs/react.production.js',
    'react/jsx-runtime': 'react/cjs/react-jsx-runtime.production.js',
    'react-dom': 'react-dom/cjs/react-dom.production.js',
    'react-dom/client': 'react-dom/cjs/react-dom-client.production.js',
    scheduler: 'scheduler/cjs/scheduler.production.js',
  })) sources[id] = fs.readFileSync(path.join(root, 'node_modules', file), 'utf8');
  for (const [id, name] of [['runner', 'ConnectSonicRunner'], ['./runner-heroes', 'runner-heroes']]) {
    const file = path.join(root, 'components', name + (id === 'runner' ? '.tsx' : '.ts'));
    if (fs.existsSync(file)) sources[id] = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
  }
  return `<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <style>body{margin:0}.connect-app{--bg:#0d141e;--text:#fff;--muted:#aab8ca;--accent:#007cec;--wave-secondary:#246ea8}.main-view{height:100dvh;position:relative}*,*::before,*::after{box-sizing:border-box}</style>
  <div class="connect-app"><div class="main-view"><div class="settings-content"><div class="settings-menu"></div></div></div></div><div id="mount"></div>
  <script>
    const modules = {${Object.entries(sources).map(([id, source]) => JSON.stringify(id) + ':(require,module,exports)=>{\n' + source + '\n}').join(',')}};
    const cache = {};
    function load(id) { if (!cache[id]) { const module = cache[id] = {exports:{}}; modules[id](load,module,module.exports); } return cache[id].exports; }
    load('react-dom/client').createRoot(document.getElementById('mount')).render(load('react').createElement(load('runner').default));
  </script></html>`;
}
module.exports = runnerFixture;
if (require.main === module) test('PWA settings → choose any hero → play → change hero', { timeout: 45000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CONNECT_CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('http://runner.test/', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: runnerFixture() }));
    await page.addInitScript(() => localStorage.setItem('connect-sonic-runner-best-v1', '7110'));
    await page.goto('http://runner.test/');
    await page.getByRole('button', { name: /Если скучно/ }).tap();
    const picker = page.getByRole('heading', { name: 'Выбери героя' });
    await picker.waitFor({ timeout: 3500 });
    assert.equal(await page.locator('.connect-runner-frame canvas').count(), 0);
    const cards = await page.locator('.connect-runner-hero canvas').evaluateAll(canvases => canvases.map(c => {
      const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const palette = new Set();
      let hardEdges = true;
      for (let i = 0; i < pixels.length; i += 4) {
        const a = pixels[i + 3];
        if (a !== 0 && a !== 255) hardEdges = false;
        if (a) palette.add(pixels[i] * 65536 + pixels[i + 1] * 256 + pixels[i + 2]);
      }
      return { sprite: c.toDataURL(), width: c.getBoundingClientRect().width, resolution: c.width,
        fits: c.getBoundingClientRect().right <= c.parentElement.getBoundingClientRect().right,
        hardEdges, colors: palette.size };
    }));
    assert.ok(cards.every(card => card.hardEdges && card.colors >= 8 && card.colors <= 32), 'each portrait uses hard transparent pixels and a limited palette');
    assert.ok(cards.every(card => card.width >= 56 && card.resolution >= 80 && card.fits), 'portraits are legible, high-resolution and stay inside their cards at 320px');
    const portraits = new Set(cards.map(card => card.sprite));
    assert.equal(portraits.size, 5, 'each hero must have a distinct pixel sprite');
    const colors = {
      'Соник': [20, 104, 234], 'Тейлз': [251, 164, 55], 'Наклз': [235, 64, 84],
      'Шедоу': [51, 52, 75], 'Эми Роуз': [243, 120, 185],
    };
    for (const name of ['Соник', 'Тейлз', 'Наклз', 'Шедоу', 'Эми Роуз']) {
      const choice = page.getByRole('button', { name, exact: true });
      await choice.tap();
      assert.equal(await choice.getAttribute('aria-pressed'), 'true');
      await page.getByRole('button', { name: /Играть/ }).tap();
      assert.equal(await picker.count(), 0);
      assert.equal(await page.getByText('7110', { exact: true }).count(), 1);
      const canvas = page.getByLabel('Игровое поле: ' + name + '. Нажмите, чтобы прыгнуть.');
      await canvas.waitFor();
      await page.waitForFunction(expected => {
        const c = document.querySelector('.connect-runner-frame canvas');
        if (!c) return false;
        const scale = Math.min(window.devicePixelRatio || 1, 2);
        const ground = c.height - 59 * scale;
        const pixels = c.getContext('2d').getImageData(57 * scale, ground - 58 * scale, 54 * scale, 58 * scale).data;
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] === 255 && expected.every((channel, j) => Math.abs(channel - pixels[i + j]) < 22)) return true;
        }
        return false;
      }, colors[name], { timeout: 3500 });
      await page.getByRole('button', { name: /Начать/ }).tap();
      await page.getByRole('button', { name: /Прыжок/ }).waitFor();
      await canvas.tap();
      await page.getByRole('button', { name: 'Сменить героя' }).tap();
      await picker.waitFor();
    }
    await page.getByRole('button', { name: 'Закрыть' }).tap();
    assert.equal(await picker.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
