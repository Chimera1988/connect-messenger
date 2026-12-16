const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { chromium } = require('playwright-core');
const runnerFixture = require('./sonic-runner-heroes.test.cjs');
const dir = path.join(__dirname, '../public/games/mine-tetris-v1');
const types = { 'index.html': 'text/html; charset=utf-8', 'style.css': 'text/css', 'stone.svg': 'image/svg+xml', 'engine.mjs': 'application/javascript', 'game.mjs': 'application/javascript' };

test('PWA can choose and play Tetris on a small touch screen, then return to Sonic', { timeout: 30000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CONNECT_CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 550 }, hasTouch: true, isMobile: true });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => { if (window===window.top) localStorage.setItem('connect-sonic-runner-best-v1', '7110'); });
    let unblockGame;
    let gameGate;
    await page.route('http://runner.test/**', async route => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/') return route.fulfill({ contentType: types['index.html'], body: runnerFixture() });
      const name = pathname.replace('/games/mine-tetris-v1/', '');
      if (!types[name]) return route.fulfill({ status:404 });
      if (name==='game.mjs' && gameGate) await gameGate;
      return route.fulfill({ contentType: types[name], body: fs.readFileSync(path.join(dir,name)) });
    });
    await page.goto('http://runner.test/');
    await page.getByRole('button', { name: /Если скучно/ }).tap();
    const tetris = page.getByRole('button', { name: /^Тетрис в шахте/ });
    await tetris.waitFor({ timeout: 3500 });
    assert.equal(await page.locator('iframe').count(), 0, 'game should load only after selection');
    await tetris.tap();
    const frame = page.frameLocator('iframe[title="Тетрис в шахте"]');
    await frame.getByRole('button', { name:'Играть', exact:true }).tap();
    const order = await frame.locator('.controls button').evaluateAll(buttons =>
      buttons.slice().sort((a,b) => a.getBoundingClientRect().left-b.getBoundingClientRect().left).map(b=>b.getAttribute('aria-label')));
    assert.deepEqual(order,['Влево','Вправо','Поворот','Сброс']);
    for (const name of order) await frame.getByRole('button', { name,exact:true }).tap();
    const score = await frame.locator('#score').evaluate(el => Number(el.textContent));
    assert.ok(score > 0);
    const dims = await frame.getByRole('button', {name:'Сброс'}).evaluate(el => ({ bottom:el.getBoundingClientRect().bottom,h:innerHeight,w:el.offsetWidth }));
    assert.ok(dims.bottom <= dims.h && dims.w >= 44, JSON.stringify(dims));
    await frame.getByRole('button',{name:'Пауза',exact:true}).tap();
    await frame.getByRole('heading',{name:'Передышка'}).waitFor();
    await frame.getByRole('button',{name:'Продолжить',exact:true}).last().tap();
    await page.getByRole('button',{name:'К играм',exact:true}).tap();
    assert.equal(await page.locator('iframe').count(),0);
    gameGate = new Promise(resolve => { unblockGame = resolve; });
    await tetris.tap();
    await frame.locator('#start').waitFor({state:'visible'});
    try { assert.equal(await frame.locator('#start').isEnabled(), false, 'start stays disabled until the score has been loaded'); }
    finally { unblockGame(); }
    await frame.locator('#start:enabled').waitFor();
    assert.equal(await frame.locator('#best').innerText(),String(score));
    await page.getByRole('button',{name:'К играм',exact:true}).tap();
    await page.getByRole('button',{name:/^Соник/}).tap();
    await page.getByRole('button',{name:/Играть/}).tap();
    assert.equal(await page.getByText('7110',{exact:true}).count(),1);
    await page.getByRole('button',{name:'Закрыть',exact:true}).tap();
    assert.equal(await page.locator('.connect-runner-screen').count(),0);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
});

test('Tetris has one single-cell TNT per bag and completed lines disappear', async () => {
  const { makeGame, SHAPES } = await import('../public/games/mine-tetris-v1/engine.mjs');
  const g=makeGame(()=>.42), seen=[];
  for(let i=0;i<8;i++){seen.push(g.piece.id);g.drop();g.board=g.board.map(r=>r.map(()=>''));}
  assert.deepEqual(seen.sort(),Object.keys(SHAPES).sort());
  g.score=0;g.lines=0;g.piece={id:'X',m:SHAPES.X,x:0,y:0};
  g.board[19].fill('J');g.board[19][0]='';g.drop();
  assert.equal(g.lines,1);assert.equal(g.score,138);assert.equal(g.cleared[0].tiles[0],'X');
  assert.ok(g.board.every(r=>!r.some(Boolean)));
});
