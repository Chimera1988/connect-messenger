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
    color: '#1468ea', shade: '#0843a7', light: '#58b4ff', eyes: '#23885b',
    head: 'M12 30Q12 25 14 22L5 19Q12 16 19 16L13 9Q22 9 28 12L27 5Q37 7 42 13Q49 14 53 24Q57 35 48 41Q44 45 34 44Q25 44 20 39L10 41L15 34L7 35Z',
    detail: 'M18 22Q20 18 26 17M28 15Q33 12 38 14', shoe: '#df3648', trim: '#fff3d9', sole: '#fff6e8',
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

const SIZE = 64;
const INK = '#1c2041';
const WHITE = '#fff8ed';
const SKIN = '#f6bc89';
const cache = new Map<string, HTMLCanvasElement>();
const paths = new Map<string, Path2D>();

function path(data: string): Path2D {
  let shape = paths.get(data);
  if (!shape) { shape = new Path2D(data); paths.set(data, shape); }
  return shape;
}

function makeSprite(hero: HeroId, stride: number): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.width = SIZE * 2; sprite.height = SIZE * 2;
  const ctx = sprite.getContext('2d');
  if (!ctx) return sprite;
  ctx.scale(2, 2);
  const a = ART[hero];
  const bodyPaint = ctx.createLinearGradient(0, 10, 0, 48);
  bodyPaint.addColorStop(0, a.light);
  bodyPaint.addColorStop(.31, a.color);
  bodyPaint.addColorStop(.72, a.color);
  bodyPaint.addColorStop(1, a.shade);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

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

  fill(a.head, bodyPaint, 2);
  if (hero === 'tails') fill(a.detail, '#ffd5b2');
  else line(a.detail, hero === 'shadow' ? '#e44860' : hero === 'amy' ? '#d23c62' : a.shade, hero === 'amy' ? 3 : 2);
  if (hero === 'amy') {
    fill('M28 13Q34 12 39 17Q37 23 26 25L28 21L21 23Q24 15 28 13Z', a.light);
    line('M46 20Q50 22 52 27', '#a23270', 1.4);
  }
  // Three-quarter view: a narrow far eye, a larger near eye and a small smile.
  fill('M45 31Q44 22 48 21Q52 19 54 26L55 32Z', WHITE, 1);
  fill('M31 31Q30 24 33 21Q37 17 42 22Q46 26 45 33L33 35Z', WHITE, 1.2);
  oval(49.8, 27.1, 1.5, 3.25, a.eyes);
  oval(40.9, 28.1, 2.2, 4.1, a.eyes);
  oval(41.55, 28.4, 1.05, 2.7, INK);
  oval(40.5, 26.4, .85, 1.05, '#fff');
  const muzzle = hero === 'tails'
    ? 'M27 33Q31 34 35 32Q39 30 45 32Q50 28 55 31Q61 34 56 39Q50 45 39 44L31 43L25 44L28 40L23 38Z'
    : 'M28 35Q32 31 38 33Q46 32 50 30Q57 29 59 34Q60 39 52 42Q41 47 31 42Q26 40 28 35Z';
  fill(muzzle, hero === 'tails' ? WHITE : SKIN, 1.2);
  oval(55.8, 32.2, 3.2, 2, INK);
  line(hero === 'shadow' ? 'M39 38Q43 40 47 36' : 'M38 37Q41 41 46 37', '#66354b', 1.2);
  if (hero === 'amy') line('M31 24L28 22M30 27L27 26', '#713450', 1.1);

  const handX = hero === 'knuckles' ? 22 : 25;
  oval(handX - motion * .35, 44, hero === 'knuckles' ? 6.4 : 4.8, 4.5, WHITE, true);
  if (hero === 'knuckles') fill('M17 44L14 41L19 41L20 40L22 43Z', WHITE, 1);
  if (hero === 'amy' || hero === 'shadow') line('M27 42L28 45', '#efbe51', 1.5);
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
  ctx.drawImage(sprite, Math.round(x), Math.round(y), size, size);
}
