const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright-core');

const source = path => readFileSync(join(__dirname, '..', path), 'utf8');

test('PWA call history and runner suppress browser text selection without blocking controls', async () => {
  const browser = await chromium.launch({ executablePath: process.env.CONNECT_CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 750 } });
    const targets = ['#caller', '#call-status', '#call-date', '#score', '#game-label'];
    await page.setContent(`<style>${source('app/globals.css')}${source('app/liquid-glass.css')}</style>
      <div class="connect-app">
        <section class="connect-call-history-screen connect-pwa-call-journal">
          <strong id="caller">ExampleCaller</strong><small id="call-status">Исходящий</small><time id="call-date">December</time>
          <input aria-label="Выбрать звонок" type="checkbox"><button>Перезвонить</button>
        </section>
        <section class="connect-runner-screen">
          <strong id="score">7110</strong><span id="game-label">Рекорд</span><button>Прыжок</button>
        </section>
        <div><span id="outside">Selectable</span></div><textarea aria-label="Сообщение">Draft</textarea>
      </div>`);
    for (const selector of targets) {
      await page.locator(selector).dblclick();
      assert.equal(await page.evaluate(() => getSelection().toString()), '', selector);
    }
    await page.locator('#outside').dblclick();
    assert.equal(await page.evaluate(() => getSelection().toString()), 'Selectable');
    await page.getByRole('textbox').selectText();
    assert.equal(await page.getByRole('textbox').evaluate(el => el.selectionEnd - el.selectionStart), 5);
    await page.getByRole('checkbox').check();
    assert.equal(await page.getByRole('checkbox').isChecked(), true);
    await page.evaluate(() => { window.presses = []; document.querySelectorAll('button').forEach(button => button.onclick = () => window.presses.push(button.textContent)); });
    await page.getByRole('button', { name: 'Перезвонить' }).click();
    await page.getByRole('button', { name: 'Прыжок' }).click();
    assert.deepEqual(await page.evaluate(() => window.presses), ['Перезвонить', 'Прыжок']);
  } finally { await browser.close(); }
});
