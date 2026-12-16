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
    const surface=frame.locator('#board');
    const box=await surface.boundingBox();
    assert.ok(box);
    const client=await page.context().newCDPSession(page);
    const drag=async (dx,dy) => {
      const touch=i=>[{x:box.x+box.width/2+dx*i/4,y:box.y+box.height/2+dy*i/4,id:1}];
      await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:touch(0)});
      for(let i=1;i<=4;i++)await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:touch(i)});
      await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    };
    const column=()=>surface.evaluate(canvas=>{
      const p=canvas.getContext('2d').getImageData(0,0,240,480).data;
      for(let x=0;x<10;x++)for(let y=0;y<20;y++){
        const i=((y*24+12)*240+x*24+12)*4;
        if(p[i]>43||p[i+1]>47)return x;
      }
      return -1;
    });
    const first=await column();
    assert.ok(first>1);
    await drag(box.width*.24,0);
    assert.equal(await column(),first+2,'a swipe right follows the finger by two cells');
    await drag(-box.width*.24,0);
    assert.equal(await column(),first,'a swipe left returns the piece');
    await drag(0,-50);
    assert.equal(await column(),first,'a vertical swipe does not move sideways');
    assert.equal(await frame.locator('#score').innerText(),'0','a vertical swipe does not hard drop');
    await client.detach();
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

test('Tetris fullscreen gives the dock space to the same running game', { timeout: 20000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CONNECT_CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true });
    const withDock = runnerFixture().replace('</style>', '.connect-app{height:100dvh;display:flex;flex-direction:column}.main-view{height:auto;flex:1;min-height:0}.bottom-nav{height:72px}</style>')
      .replace('</div></div><div id="mount">', '</div><nav class="bottom-nav" aria-label="Основная навигация">Настройки</nav></div><div id="mount">');
    await page.route('http://runner.test/**', route => {
      const pathname = new URL(route.request().url()).pathname;
      if (pathname === '/') return route.fulfill({ contentType: types['index.html'], body: withDock });
      const name = pathname.replace('/games/mine-tetris-v1/', '');
      if (!types[name]) return route.fulfill({ status:404 });
      return route.fulfill({ contentType: types[name], body: fs.readFileSync(path.join(dir,name)) });
    });
    await page.goto('http://runner.test/');
    await page.getByRole('button', { name: /Если скучно/ }).tap();
    await page.getByRole('button', { name: /^Тетрис в шахте/ }).tap();
    const dock = page.getByRole('navigation', { name:'Основная навигация' });
    assert.equal(await dock.isVisible(), true);
    const frame = page.frameLocator('iframe[title="Тетрис в шахте"]');
    await frame.getByRole('button', { name:'Играть', exact:true }).tap();
    const drop = frame.getByRole('button', {name:'Сброс',exact:true});
    await drop.tap();
    const score = await frame.locator('#score').innerText();
    assert.ok(Number(score)>0);
    const before = await frame.locator('#board').boundingBox();
    assert.equal(await page.getByRole('button',{name:'На весь экран',exact:true}).isVisible(), true, 'Tetris has a separate fullscreen button');
    await page.getByRole('button',{name:'На весь экран',exact:true}).tap();
    assert.equal(await dock.isVisible(), false);
    assert.ok((await frame.locator('#board').boundingBox()).height > before.height);
    assert.equal(await frame.locator('#score').innerText(),score);
    assert.ok(await drop.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
    await drop.tap();
    const newScore = await frame.locator('#score').innerText();
    assert.ok(Number(newScore)>Number(score));
    await page.getByRole('button',{name:'Выйти из полноэкранного режима',exact:true}).tap();
    assert.equal(await dock.isVisible(), true);
    assert.equal(await frame.locator('#score').innerText(),newScore);
    assert.equal((await frame.locator('#board').boundingBox()).height, before.height);
  } finally { await browser.close(); }
});

test('Tetris renders grass-topped soil and gray stone in the game and preview', { timeout: 15000 }, async () => {
  const browser = await chromium.launch({ executablePath: process.env.CONNECT_CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 760 }, isMobile: true, hasTouch: true });
    await page.addInitScript(() => {
      // Shuffle S then O to the front of the normal bag. No game code is replaced.
      const draws = [.99,.99,0,.25,.99,.99];
      let call = 0;
      Math.random = () => draws[call++ % draws.length];
    });
    await page.route('http://runner.test/**', route => {
      const name = new URL(route.request().url()).pathname.slice(1);
      if (!types[name]) return route.fulfill({ status:404 });
      return route.fulfill({ contentType:types[name], body:fs.readFileSync(path.join(dir,name)) });
    });
    await page.goto('http://runner.test/index.html');
    await page.locator('#start:enabled').waitFor();
    const soil = await page.locator('#board').evaluate(canvas => {
      const ctx = canvas.getContext('2d');
      function count(x,y,w,h,match) {
        const pixels = ctx.getImageData(x,y,w,h).data;
        let found = 0;
        for (let i=0;i<pixels.length;i+=4) if (match(pixels[i],pixels[i+1],pixels[i+2])) found++;
        return found;
      }
      return {
        grass: count(4*24+2,2,20,7,(r,g,b) => g>110 && g-r>12 && g-b>45),
        soil: count(4*24+2,10,20,10,(r,g,b) => r-g>22 && g-b>14),
        greenInSoil: count(4*24+2,10,20,10,(r,g) => g-r>12),
      };
    });
    assert.ok(soil.grass >= 85, 'grass forms a visible wide green cap: ' + JSON.stringify(soil));
    assert.ok(soil.soil >= 160 && soil.greenInSoil === 0, 'lower face is textured brown dirt, not green ore: ' + JSON.stringify(soil));
    const neutralStone = await page.locator('#next').evaluate(canvas => {
      const pixels = canvas.getContext('2d').getImageData(20,20,9,9).data;
      let neutral = 0;
      for (let i=0;i<pixels.length;i+=4) {
        const rgb = [pixels[i],pixels[i+1],pixels[i+2]];
        if (pixels[i+3]===255 && Math.min(...rgb)>45 && Math.max(...rgb)-Math.min(...rgb)<14) neutral++;
      }
      return neutral;
    });
    assert.ok(neutralStone >= 65, 'the square preview contains gray stone, not yellow ore: ' + neutralStone);
  } finally { await browser.close(); }
});
