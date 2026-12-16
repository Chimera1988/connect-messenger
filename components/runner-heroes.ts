export const HEROES = [
  { id: 'sonic', name: 'Соник', accent: '#459cff' },
  { id: 'tails', name: 'Тейлз', accent: '#ffb34e' },
  { id: 'knuckles', name: 'Наклз', accent: '#ff6176' },
  { id: 'shadow', name: 'Шедоу', accent: '#f67d7f' },
  { id: 'amy', name: 'Эми Роуз', accent: '#ff8bcc' },
] as const;

export type HeroId = (typeof HEROES)[number]['id'];


type Art = {
  color: string; shade: string; light: string; eyes: string;
  head: string; detail: string; shoe: string; trim: string; sole: string;
};
const ART: Record<HeroId, Art> = {
  sonic: {
    color: '#1468ea', shade: '#0843a7', light: '#18adf2', eyes: '#2093d9',
    head: 'M13 28L6 27L3 25L8 21L15 18L20 16L24 15L23 10L18 6L18 3L29 3L38 6L46 13L50 12L55 7L57 7L56 20L54 22L57 28L56 36L52 41L46 45L33 44L28 42L19 47L12 49L13 44L17 39L9 40L6 39L7 34Z',
    detail: 'M10 24L16 20L24 18M12 36L17 31L21 29M17 44L22 40L26 36', shoe: '#ec243e', trim: '#fff4da', sole: '#cdeeff',
  },
  tails: {
    color: '#fba437', shade: '#c76b23', light: '#ffce67', eyes: '#2381b4',
    head: 'M17 25Q15 17 20 7Q28 9 32 16Q37 13 40 14Q46 8 52 7Q54 15 50 21Q56 24 55 32Q55 40 48 43Q38 47 27 42L19 44L21 40L14 38L17 35L12 31Z',
    detail: 'M22 11Q28 14 29 18L21 20Q20 16 22 11M49 11Q48 16 45 18L42 16Z', shoe: '#e44742', trim: '#fff7de', sole: '#fff6e8',
  },
  knuckles: {
    color: '#eb4054', shade: '#a42049', light: '#ff8b89', eyes: '#8053aa',
    head: 'M14 23Q17 12 30 9Q46 5 53 18Q57 26 54 34Q56 39 52 45L48 43Q44 48 40 44Q35 48 31 44Q27 48 22 43L20 45Q14 46 12 40Q9 38 11 31Z',
    detail: 'M17 26Q14 34 17 40M23 27Q20 36 23 43M29 32Q27 38 30 43', shoe: '#e34140', trim: '#fbd36b', sole: '#46a879',
  },
  shadow: {
    color: '#33344b', shade: '#202137', light: '#7984a1', eyes: '#ae3b4a',
    head: 'M13 29Q15 24 18 22Q11 19 8 10Q15 14 23 14L21 5Q29 8 34 14Q40 13 46 8Q46 14 43 17Q52 19 55 28Q57 36 50 41Q46 45 36 44Q24 44 18 39Q13 42 6 39L15 34L8 33Z',
    detail: 'M14 15Q19 17 23 18M26 10Q29 14 30 18M35 17Q41 17 44 13M12 38Q17 37 21 34', shoe: '#e24250', trim: '#ffc95e', sole: '#f1efee',
  },
  amy: {
    color: '#f378b9', shade: '#b84583', light: '#ffc0dc', eyes: '#308269',
    head: 'M13 30Q10 22 16 14Q22 6 36 8Q51 8 54 23Q58 35 51 41Q46 46 35 45Q28 45 23 41Q16 45 12 42Q17 38 13 30Z',
    detail: 'M16 20Q23 10 34 11Q44 11 48 15', shoe: '#d83c65', trim: '#fff5e8', sole: '#fff3e0',
  },
};

// Paint on one shared low-resolution grid, then snap every pixel to the
// character palette before the selector and the game scale it up.
const GRID = 52;
const ART_UNITS = 64;
const INK = '#110b29';
const WHITE = '#fff8ed';
const SKIN = '#ffd17c';
const cache = new Map<string, HTMLCanvasElement>();
const paths = new Map<string, Path2D>();

function path(data: string): Path2D {
  let shape = paths.get(data);
  if (!shape) { shape = new Path2D(data); paths.set(data, shape); }
  return shape;
}

function makeSprite(hero: HeroId, stride: number): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = GRID; sprite.height = GRID;
  const ctx = sprite.getContext('2d', { willReadFrequently: true });
  if (!ctx) return sprite;
  ctx.scale(GRID / ART_UNITS, GRID / ART_UNITS);
  ctx.transform(.9, 0, 0, 1, 3, 0);
  const a = ART[hero];
  const bodyPaint = ctx.createLinearGradient(0, 10, 0, 48);
  bodyPaint.addColorStop(0, a.light);
  bodyPaint.addColorStop(.16, a.light);
  bodyPaint.addColorStop(.16, a.color);
  bodyPaint.addColorStop(.78, a.color);
  bodyPaint.addColorStop(.78, a.shade);
  bodyPaint.addColorStop(1, a.shade);
  ctx.lineJoin = 'bevel';
  ctx.lineCap = 'butt';

  const fill = (d: string, color: string | CanvasGradient, outline = 0) => {
    const p = path(d);
    ctx.fillStyle = color; ctx.fill(p);
    if (outline) { ctx.lineWidth = outline; ctx.strokeStyle = INK; ctx.stroke(p); }
  };
  const line = (d: string, color: string, width: number) => {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(path(d));
  };
  const oval = (x: number, y: number, rx: number, ry: number, color: string, outline = false) => {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    if (outline) { ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.stroke(); }
  };
  const boot = (x: number, y: number, front: boolean) => {
    ctx.save(); ctx.translate(x, y);
    const top = hero === 'amy' ? -5 : -1;
    fill('M-2 2Q-4 ' + top + ' 2 ' + top + 'L8 0L10 3L17 4Q20 6 18 9L-1 9Q-4 8 -2 2Z', a.shoe, 1.5);
    line('M-1 8L17 8', a.sole, 1.8);
    line(hero === 'knuckles' ? 'M0 2L8 2' : 'M5 1L4 6', a.trim, 2.4);
    if (front) line('M13 5L16 6', '#ffb8b2', 1);
    ctx.restore();
  };
  // Each member of the cast gets a silhouette that still reads at game size.
  if (hero === 'tails') {
    fill('M28 45Q20 30 6 31Q3 39 9 44Q17 50 28 48Z', a.color, 1.6);
    fill('M6 31Q3 38 8 43L13 40L12 36L15 34Q10 32 6 31Z', WHITE);
    fill('M29 47Q19 43 4 47Q3 53 10 56Q22 58 31 51Z', a.light, 1.6);
    fill('M4 47Q3 54 10 56L16 56L13 53L16 50L13 46Q8 46 4 47Z', WHITE);
  }
  const motion = stride === 1 ? 3 : stride === 2 ? -3 : 0;
  boot(19 - motion, stride === 2 ? 52 : 53, false);
  if (hero === 'amy') {
    fill('M28 39Q37 36 43 41L43 47L49 55Q38 60 24 54L28 46Z', '#e74374', 1.5);
    line('M25 54Q36 58 47 54', '#fff1df', 1.5);
  } else {
    fill('M26 41Q32 37 40 41Q49 48 42 54Q34 59 24 53Q22 48 26 41Z', bodyPaint, 1.5);
    if (hero === 'knuckles') line('M30 46Q36 51 41 45', WHITE, 2.2);
    else if (hero === 'shadow') fill('M29 41Q35 44 41 41L39 49L36 47L33 51Z', WHITE);
    else oval(38, 45, 5.2, 4.7, hero === 'tails' ? WHITE : SKIN);
  }
  boot(35 + motion, stride === 1 ? 52 : 53, true);

  // A low dark border and warm/cool shadow blocks keep the shape readable
  // on both the navy character cards and the bright game scenery.
  fill(a.head, bodyPaint, 2.6);
  if (hero === 'sonic') {
    fill('M26 10L33 10L37 15L33 20L26 21Z', a.shade, 1);
    fill('M27 12L31 12L34 15L32 18L27 19Z', '#f0824b');
    fill('M28 14L32 14L32 16L28 17Z', SKIN);
    fill('M52 13L55 10L54 17L51 18Z', '#f0824b');
  }
  if (hero === 'tails') fill(a.detail, '#ffd5b2');
  else line(a.detail, hero === 'shadow' ? '#e44860' : hero === 'amy' ? '#d23c62' : hero === 'sonic' ? a.light : a.shade, hero === 'amy' ? 3 : 2);
  if (hero === 'amy') {
    fill('M28 13Q34 12 39 17Q37 23 26 25L28 21L21 23Q24 15 28 13Z', a.light);
    line('M46 20Q50 22 52 27', '#a23270', 1.4);
  }
  // Three-quarter view: a narrow far eye, a larger near eye and a small smile.
  fill('M45 31Q44 22 48 21Q52 19 54 26L55 32Z', WHITE, 1);
  fill('M31 31Q30 24 33 21Q37 17 42 22Q46 26 45 33L33 35Z', WHITE, 1.2);
  oval(49.8, 27.1, 1.5, 3.25, a.eyes);
  oval(40.9, 28.1, 2.2, 4.1, a.eyes);
  oval(41.6, 27.7, 1.5, 2.9, INK);
  oval(40.5, 26.4, .85, 1.05, '#fff');
  const muzzle = hero === 'tails'
    ? 'M27 33Q31 34 35 32Q39 30 45 32Q50 28 55 31Q61 34 56 39Q50 45 39 44L31 43L25 44L28 40L23 38Z'
    : 'M28 35Q32 31 38 33Q46 32 50 30Q57 29 59 34Q60 39 52 42Q41 47 31 42Q26 40 28 35Z';
  fill(muzzle, hero === 'tails' ? WHITE : SKIN, 1.2);
  line('M31 40L35 42L46 42L52 40', hero === 'tails' ? '#9ecae9' : '#f0824b', 1.5);
  oval(55.8, 32.2, 3.2, 2, INK);
  line(hero === 'shadow' ? 'M39 38Q43 40 47 36' : 'M38 37Q41 41 46 37', '#66354b', 1.2);
  if (hero === 'amy') line('M31 24L28 22M30 27L27 26', '#713450', 1.1);

  const handX = hero === 'knuckles' ? 22 : 25;
  oval(47 + motion * .4, 48, 4.3, 4.1, WHITE, true);
  line('M47 50L50 49', '#87b9dc', 1.4);
  oval(handX - motion * .35, 46, hero === 'knuckles' ? 6.4 : 4.8, 4.5, WHITE, true);
  line('M21 47L24 49L27 48', '#87b9dc', 1.6);
  if (hero === 'knuckles') fill('M17 44L14 41L19 41L20 40L22 43Z', WHITE, 1);
  if (hero === 'amy' || hero === 'shadow') line('M27 43L28 46', '#efbe51', 1.5);
  const palette = [...new Set([a.color, a.shade, a.light, a.eyes, a.shoe, a.trim, a.sole, INK, WHITE, SKIN,
    '#fff', '#f0824b', '#87b9dc', '#9ecae9', '#66354b', '#e44860', '#d23c62', '#ffd5b2', '#e74374',
    '#fff1df', '#ffb8b2', '#a23270', '#713450', '#efbe51'])]
    .map(c => {
      const hex = c.length === 4 ? [...c.slice(1)].map(n => n + n).join('') : c.slice(1);
      const n = parseInt(hex, 16);
      return [n >> 16, (n >> 8) & 255, n & 255] as const;
    });
  const image = ctx.getImageData(0, 0, GRID, GRID);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) { px[i + 3] = 0; continue; }
    let nearest = palette[0], distance = Infinity;
    for (const rgb of palette) {
      const d = (rgb[0] - px[i]) ** 2 + (rgb[1] - px[i + 1]) ** 2 + (rgb[2] - px[i + 2]) ** 2;
      if (d < distance) { nearest = rgb; distance = d; }
    }
    px[i] = nearest[0]; px[i + 1] = nearest[1]; px[i + 2] = nearest[2]; px[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return sprite;
}

export function drawRunnerHero(
  ctx: CanvasRenderingContext2D,
  hero: HeroId,
  x: number,
  y: number,
  size: number,
  stride = 0,
) {
  const key = hero + ':' + stride;
  let sprite = cache.get(key);
  if (!sprite) { sprite = makeSprite(hero, stride); cache.set(key, sprite); }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sprite, Math.round(x), Math.round(y), size, size);
  ctx.restore();
}
