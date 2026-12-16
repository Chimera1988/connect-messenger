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
    await page.addInitScript(() => {
      localStorage.setItem('connect-sonic-runner-best-v1', '7110');
      window.runnerFrames = [];
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      const cache = new WeakMap();
      CanvasRenderingContext2D.prototype.drawImage = function (source, ...args) {
        if (this.canvas.matches('.connect-runner-frame canvas') && source instanceof HTMLCanvasElement &&
            source.width === 72 && source.height === 72 && args[0] === 57) {
          let pose = cache.get(source);
          if (!pose) {
            const ctx = source.getContext('2d');
            // Face strip excludes the location of Tails's raised fingers.
            const face = ctx.getImageData(10, 0, 43, 26).data;
            const legs = ctx.getImageData(0, 49, 72, 23).data;
            const arms = ctx.getImageData(0, 34, 72, 8).data;
            const raised = ctx.getImageData(60, 25, 12, 8).data;
            const raisedPixels = raised.filter((alpha, i) => i % 4 === 3 && alpha > 0).length;
            pose = { face: face.join(','), legs: legs.join(','), arms: arms.join(','), raisedPixels };
            cache.set(source, pose);
          }
          window.runnerFrames.push({ ...pose, y: args[1] });
          if (window.runnerFrames.length > 120) window.runnerFrames.shift();
        }
        return draw.call(this, source, ...args);
      };
    });
    await page.goto('http://runner.test/');
    await page.getByRole('button', { name: /Если скучно/ }).tap();
    const picker = page.getByRole('heading', { name: 'Выбери героя' });
    await picker.waitFor({ timeout: 3500 });
    assert.equal(await page.locator('.connect-runner-frame canvas').count(), 0);
    const cards = await page.locator('.connect-runner-hero canvas').evaluateAll(canvases => canvases.map(c => {
      const pixels = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const palette = new Set();
      let hardEdges = true;
      let left = c.width, right = -1, top = c.height, bottom = -1;
      for (let i = 0; i < pixels.length; i += 4) {
        const a = pixels[i + 3];
        if (a !== 0 && a !== 255) hardEdges = false;
        if (a) {
          palette.add(pixels[i] * 65536 + pixels[i + 1] * 256 + pixels[i + 2]);
          const x = (i / 4) % c.width, y = Math.floor(i / 4 / c.width);
          left = Math.min(left, x); right = Math.max(right, x);
          top = Math.min(top, y); bottom = Math.max(bottom, y);
        }
      }
      return { sprite: c.toDataURL(), width: c.getBoundingClientRect().width, resolution: c.width,
        fits: c.getBoundingClientRect().right <= c.parentElement.getBoundingClientRect().right,
        hardEdges, colors: palette.size, palette: [...palette], left, right, top, bottom };
    }));
    assert.ok(cards.every(card => card.hardEdges && card.colors >= 8 && card.colors <= 32), 'each portrait uses hard transparent pixels and a limited palette');
    assert.ok(cards.every(card => card.width >= 56 && card.resolution >= 80 && card.fits), 'portraits are legible, high-resolution and stay inside their cards at 320px');
    assert.ok(cards.every(card => card.bottom === 73 && card.top <= 6 &&
      Math.abs(card.left + card.right - 79) <= 2), 'the supplied full-body poses are centered and share a baseline: ' + JSON.stringify(cards.map(({left,right,top,bottom})=>[left,right,top,bottom])));
    assert.ok(cards[1].right - cards[1].left > cards[0].right - cards[0].left + 12,
      'Tails has the much wider two-tail silhouette from the supplied sheet');
    const portraits = new Set(cards.map(card => card.sprite));
    assert.equal(portraits.size, 5, 'each hero must have a distinct pixel sprite');
    for (const [index, name] of ['Соник', 'Тейлз', 'Наклз', 'Шедоу', 'Эми Роуз'].entries()) {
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
        const actual = new Set();
        for (let i = 0; i < pixels.length; i += 4) {
          if (pixels[i + 3] === 255) actual.add(pixels[i] * 65536 + pixels[i + 1] * 256 + pixels[i + 2]);
        }
        // The ready screen darkens the canvas; compare the actual game pixels
        // with colors from the selected portrait after that same tint.
        const tint = channel => (channel * 238) / 255;
        const matches = expected.filter(color => [...actual].some(pixel =>
          Math.abs((pixel >> 16) - (tint(color >> 16) + 9 / 15)) <= 2 &&
          Math.abs(((pixel >> 8) & 255) - (tint((color >> 8) & 255) + 32 / 15)) <= 2 &&
          Math.abs((pixel & 255) - (tint(color & 255) + 56 / 15)) <= 2
        ));
        return matches.length >= 12;
      }, cards[index].palette, { timeout: 3500 });
      const still = await page.evaluate(() => window.runnerFrames.at(-1));
      await page.getByRole('button', { name: /Начать/ }).tap();
      await page.getByRole('button', { name: /Прыжок/ }).waitFor();
      await page.evaluate(() => { window.runnerFrames = []; });
      await page.waitForFunction(() => window.runnerFrames.length >= 35, undefined, { timeout: 3500 });
      const cycle = await page.evaluate(() => ({
        legs: [...new Set(window.runnerFrames.map(frame => frame.legs))],
        faces: [...new Set(window.runnerFrames.map(frame => frame.face))],
        arms: [...new Set(window.runnerFrames.map(frame => frame.arms))],
        maxRaisedPixels: Math.max(...window.runnerFrames.map(frame => frame.raisedPixels)),
      }));
      assert.ok(cycle.legs.length >= 4, name + ' changes the leg pixels, not just the sprite position');
      assert.deepEqual(cycle.faces, [still.face], name + ' preserves the face from the supplied image');
      assert.ok(cycle.arms.length >= 4, name + ' swings the arms through the run cycle');
      if (name === 'Тейлз') {
        assert.ok(still.raisedPixels >= 7, 'Tails keeps the raised fingers in the original still');
        assert.equal(cycle.maxRaisedPixels, 0, 'Tails runs without the raised peace sign');
      }
      await page.evaluate(() => { window.runnerFrames = []; });
      await canvas.tap();
      await page.waitForFunction(stillY => window.runnerFrames.some(frame => frame.y < stillY - 14), still.y, { timeout: 3500 });
      const airborne = await page.evaluate(stillY => window.runnerFrames.find(frame => frame.y < stillY - 14).legs, still.y);
      assert.ok(!cycle.legs.includes(airborne), name + ' uses a separate tucked pose during the jump');
      await page.getByRole('button', { name: 'Сменить героя' }).tap();
      await picker.waitFor();
    }
    await page.getByRole('button', { name: 'Закрыть' }).tap();
    assert.equal(await picker.count(), 0);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
});
