export const HEROES = [
  { id: 'sonic', name: 'Соник', accent: '#459cff' },
  { id: 'tails', name: 'Тейлз', accent: '#ffb34e' },
  { id: 'knuckles', name: 'Наклз', accent: '#ff6176' },
  { id: 'shadow', name: 'Шедоу', accent: '#f67d7f' },
  { id: 'amy', name: 'Эми Роуз', accent: '#ff8bcc' },
] as const;

export type HeroId = (typeof HEROES)[number]['id'];


// Five poses sampled from the supplied sprite sheet. Index zero is transparent.
// Each byte stores a 5-bit palette index and a run length from 1 to 8.
const GRID = 72;
const SHEET: Record<HeroId, { palette: string; runs: string }> = {
  sonic: {
    palette: "0e06180e09280c25910530b50853d6025be70364ed574456a89aaa0d16590335c446639d8177820da3fa0955e8dc884ee86f442b1422fdce7af49052fcd388cfd5eeb4c7f6fbfbfceaecf7a1b3e86e9ddaa40926ea0d26",
    runs: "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" +
      "4ODg4ODg4OBA",
  },
  tails: {
    palette: "291a21100813140a19edb841f8d1559f99a4f8ae135e2008bfc5df6d7190fca404f89706eda62c4f4640a95e1be86d047c8bacd56b15c9d1f6e0dbe3595665140e26ebecf7fcfbfcb8c7f8e6c4aca4b3ea2e314ba90f23d91e35",
    runs: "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",
  },
  knuckles: {
    palette: "1407190c0617291b2b2b031111050c9d0a20ba573cf65e5bea11295e091af90d23fb1125de1429ae979f464259af0624140c2556639acbd3f3fcfbfcb8c6f6edeef6eea665fccd869da8def7ce6efdeb9a7d87bdfbca0ef9b20e",
    runs: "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",
  },
  shadow: {
    palette: "130717a50f26f11128e6172ae054410f070e241a2f2d16225f101df90a230c061697778e160f2736304f4d3953342d4936304c1a162a7069895b546929254ef09919f2b45efbda8fd3d9f0bac7f8fbfafcededf2a49db3f8d010",
    runs: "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",
  },
  amy: {
    palette: "0e060f140818150e24f6acd52b0f1c9b95a4fa73acfc74ab50454eefebf3d7cfeae98bb3f19c61580e22d64985e7518cfcce8cefa617c2445df40c26a4addad109267075a4ae0824b9c7f3fbfafb68849bf7d9abf8d017",
    runs: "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" +
      "4ODg4ODg4ODg4ODg4ODg4ODg4ODg4OA=",
  },
};
const cache = new Map<HeroId, HTMLCanvasElement>();

function makeSprite(hero: HeroId) {
  const sprite = document.createElement('canvas');
  sprite.width = GRID; sprite.height = GRID;
  const ctx = sprite.getContext('2d');
  if (!ctx) return sprite;
  const art = SHEET[hero];
  const palette = art.palette.match(/.{6}/g)!.map(rgb => parseInt(rgb, 16));
  const image = ctx.createImageData(GRID, GRID);
  const bytes = atob(art.runs);
  let p = 0;
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes.charCodeAt(i);
    const index = byte & 31;
    const end = p + 4 * ((byte >> 5) + 1);
    if (!index) { p = end; continue; }
    const rgb = palette[index - 1];
    while (p < end) {
      image.data[p++] = rgb >> 16;
      image.data[p++] = rgb >> 8 & 255;
      image.data[p++] = rgb & 255;
      image.data[p++] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return sprite;
}

type Pixel = readonly [number, number];
type Shoe = readonly [number, number, number, number];
type Rig = { hip: Pixel; cut: readonly Pixel[]; shoe: Shoe; leg: string; shade: string; shoeAngle?: number };

const RIGS: Record<HeroId, Rig> = {
  sonic: { hip: [40, 50], cut: [[0, 52], [72, 52], [72, 72], [0, 72]], shoe: [40, 55, 20, 15], leg: '#0751c8', shade: '#0a3084' },
  tails: { hip: [43, 48], cut: [[38, 51], [72, 51], [72, 72], [23, 72], [23, 63], [31, 57], [38, 57]], shoe: [44, 51, 22, 15], leg: '#f39911', shade: '#be5b0d' },
  knuckles: { hip: [36, 48], cut: [[0, 53], [72, 53], [72, 72], [0, 72]], shoe: [36, 52, 23, 17], leg: '#f21d37', shade: '#a60822' },
  shadow: { hip: [35, 44], cut: [[0, 46], [72, 46], [72, 72], [0, 72]], shoe: [35, 53, 24, 17], leg: '#343047', shade: '#1d182d' },
  amy: { hip: [36, 43], cut: [[0, 46], [33, 46], [48, 44], [72, 44], [72, 72], [0, 72]], shoe: [12, 49, 16, 21], leg: '#ed5ca0', shade: '#ad386f', shoeAngle: -67 },
};

// One foot supports and pushes off while the other recovers in the air.
// [ankle offset x, sole y, knee offset x, knee y, shoe tilt in degrees]
const STEPS = [
  [14, 69, 13, 55, 0],
  [5, 69, 8, 56, 0],
  [-6, 69, 1, 58, 0],
  [-16, 64, -9, 56, -20],
  [-15, 58, -2, 55, -29],
  [-5, 57, 8, 53, -11],
  [8, 60, 16, 51, 8],
  [15, 64, 16, 54, 15],
] as const;
const TUCK = [[-8, 58, 4, 50, -29], [9, 56, 13, 48, 13]] as const;
export const RUNNER_STRIDE_FRAMES = STEPS.length;

function canvasGrid() {
  const sprite = document.createElement('canvas');
  sprite.width = GRID; sprite.height = GRID;
  return sprite;
}

function trace(ctx: CanvasRenderingContext2D, points: readonly Pixel[]) {
  ctx.beginPath();
  points.forEach(([x, y], i) => { if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
}

type ArmRig = {
  // Near shoulder, far shoulder, and regions occupied by the still's arms.
  near: Pixel;
  far: Pixel;
  cut: readonly (readonly Pixel[])[];
  fur: string;
  shade: string;
  cuff?: string;
  chest: string;
};

const ARM_RIGS: Record<HeroId, ArmRig> = {
  sonic: {
    near: [41, 38], far: [49, 37], fur: '#f6bc79', shade: '#c57850', chest: '#0751c8',
    cut: [
      [[35, 35], [42, 35], [39, 43], [41, 46], [39, 52], [26, 53], [26, 42]],
      [[53, 38], [65, 38], [65, 52], [47, 52], [46, 46]],
    ],
  },
  tails: {
    near: [39, 39], far: [48, 36], fur: '#ffa82d', shade: '#b95a10', chest: '#ec8a13',
    cut: [
      [[37, 35], [43, 37], [40, 43], [40, 52], [34, 55], [25, 55], [24, 49], [27, 44]],
      [[60, 23], [72, 23], [72, 48], [53, 48], [51, 45], [50, 37], [55, 33], [56, 27]],
    ],
  },
  knuckles: {
    near: [34, 37], far: [44, 36], fur: '#ed263d', shade: '#ae1228', chest: '#d4122d',
    cut: [
      [[13, 43], [19, 37], [27, 37], [35, 41], [35, 49], [29, 55], [11, 55], [11, 45]],
      [[53, 30], [67, 29], [70, 38], [69, 49], [46, 49], [45, 37]],
    ],
  },
  shadow: {
    near: [34, 34], far: [43, 34], fur: '#343047', shade: '#21192d', cuff: '#f6bb36', chest: '#302d41',
    cut: [
      [[32, 29], [45, 29], [56, 31], [57, 40], [49, 44], [26, 44], [26, 37]],
    ],
  },
  amy: {
    near: [35, 36], far: [44, 34], fur: '#ffc182', shade: '#cf794e', cuff: '#ffcb35', chest: '#de1538',
    cut: [
      [[9, 29], [21, 28], [26, 32], [31, 31], [36, 34], [29, 41], [19, 45], [8, 43]],
      [[54, 25], [61, 24], [67, 26], [68, 34], [64, 42], [49, 44], [45, 38], [50, 34]],
    ],
  },
};

// Elbow and fist offsets from the shoulder. The same side's arm drives
// backward when its leg is forward; the opposite side is half a cycle out.
const ARM_SWING = [
  [-10, 7, -5, 10], [-8, 9, -1, 12], [-5, 10, 3, 10], [0, 9, 8, 8],
  [5, 7, 13, 5], [6, 6, 14, 4], [3, 7, 10, 6], [-4, 8, 3, 10],
] as const;
type ArmPose = readonly [number, number, number, number];
const JUMP_ARMS: readonly [ArmPose, ArmPose] = [[-7, 6, -8, 9], [5, 7, 12, 3]];

function fillPolygon(ctx: CanvasRenderingContext2D, color: string, points: readonly Pixel[]) {
  trace(ctx, points);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawArm(
  ctx: CanvasRenderingContext2D,
  hero: HeroId,
  rig: ArmRig,
  pose: ArmPose,
  far: boolean,
) {
  const [sx, sy] = far ? rig.far : rig.near;
  const [ex, ey, fx, fy] = pose;
  const x = sx + fx;
  const y = sy + fy;
  const ink = '#140e21';
  trace(ctx, [[sx, sy], [sx + ex, sy + ey], [x, y]]);
  ctx.strokeStyle = ink; ctx.lineWidth = far ? 6 : 8; ctx.stroke();
  ctx.strokeStyle = far ? rig.shade : rig.fur; ctx.lineWidth = far ? 3 : 5; ctx.stroke();

  ctx.save();
  ctx.translate(x, y);
  if (hero === 'knuckles' && !far) ctx.scale(1.2, 1.15);
  else if (far) ctx.scale(.9, .92);
  // A closed running fist, not a held-up gesture. Dark glove shadows keep
  // the hands legible in front of white chests and in the background layer.
  fillPolygon(ctx, ink, [[-7,-3],[-3,-7],[3,-7],[6,-4],[7,1],[4,6],[-3,7],[-7,4]]);
  fillPolygon(ctx, far ? '#b1bbdc' : '#f5f7ff', [[-5,-2],[-2,-5],[2,-5],[4,-3],[5,1],[3,4],[-3,5],[-5,3]]);
  fillPolygon(ctx, far ? '#7886aa' : '#acb9e2', [[-4,1],[-1,3],[4,2],[3,4],[-3,5],[-5,3]]);
  ctx.fillStyle = far ? '#8596b8' : '#c1cbea';
  ctx.fillRect(1, -3, 2, 1);
  ctx.fillRect(2, 0, 2, 1);
  if (hero === 'knuckles') {
    fillPolygon(ctx, ink, [[0,-5],[3,-9],[6,-5]]);
    fillPolygon(ctx, '#f5f7ff', [[1,-5],[3,-7],[5,-5]]);
  }
  ctx.restore();

  if (rig.cuff) {
    // Replace the pose's cuff along with its hand; keep each character's gold.
    const wx = Math.round(x + (ex - fx) * .52);
    const wy = Math.round(y + (ey - fy) * .52);
    fillPolygon(ctx, ink, [[wx-3,wy-3],[wx+2,wy-4],[wx+4,wy+2],[wx,wy+4],[wx-3,wy+2]]);
    fillPolygon(ctx, rig.cuff, [[wx-2,wy-2],[wx+1,wy-3],[wx+3,wy+1],[wx,wy+2],[wx-2,wy+1]]);
  }
}

function makeGait(hero: HeroId, still: HTMLCanvasElement) {
  const rig = RIGS[hero];
  const arms = ARM_RIGS[hero];
  const body = canvasGrid();
  const bodyCtx = body.getContext('2d');
  if (!bodyCtx) return { steps: [still], jump: still };
  bodyCtx.drawImage(still, 0, 0);
  bodyCtx.globalCompositeOperation = 'destination-out';
  trace(bodyCtx, rig.cut);
  bodyCtx.fill();
  for (const mask of arms.cut) { trace(bodyCtx, mask); bodyCtx.fill(); }
  bodyCtx.globalCompositeOperation = 'destination-over';
  const [nx, ny] = arms.near;
  const [fx, fy] = arms.far;
  const [hx, hy] = rig.hip;
  fillPolygon(bodyCtx, arms.chest, [
    [nx - 3, ny - 1], [fx, fy - 3], [fx + 1, fy + 5], [hx + 5, hy + 2], [hx - 6, hy + 3], [nx - 4, ny + 5],
  ]);
  if (hero === 'shadow') {
    // His crossed gloves covered the white tuft in the supplied still.
    bodyCtx.globalCompositeOperation = 'source-over';
    fillPolygon(bodyCtx, '#f5f5ff', [[37,32],[44,32],[46,37],[42,36],[40,39],[37,37]]);
  }

  const [sx, sy, sw, sh] = rig.shoe;
  const shoe = document.createElement('canvas');
  shoe.width = sw; shoe.height = sh;
  const shoeCtx = shoe.getContext('2d');
  if (!shoeCtx) return { steps: [still], jump: still };
  shoeCtx.drawImage(still, sx, sy, sw, sh, 0, 0, sw, sh);

  type Step = readonly [number, number, number, number, number];
  function pose(back: Step, front: Step, farArm: ArmPose, nearArm: ArmPose) {
    const frame = canvasGrid();
    const ctx = frame.getContext('2d', { willReadFrequently: true });
    if (!ctx) return still;
    ctx.imageSmoothingEnabled = false;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const [hx, hy] = rig.hip;
    function limb(step: Step, far: boolean) {
      if (!ctx) return;
      const [dx, sole, kx, ky, tilt] = step;
      const lateral = far ? -3 : 2;
      const x = hx + dx + lateral;
      const y = sole - 7;
      trace(ctx, [[hx + lateral, hy], [hx + kx + lateral, Math.max(hy + 3, ky)], [x, y]]);
      ctx.strokeStyle = '#140e21'; ctx.lineWidth = far ? 8 : 9; ctx.stroke();
      ctx.strokeStyle = far ? rig.shade : rig.leg; ctx.lineWidth = far ? 4 : 5; ctx.stroke();
      ctx.save();
      ctx.translate(x + 2, sole - 6);
      ctx.rotate((tilt + (rig.shoeAngle ?? 0)) * Math.PI / 180);
      if (rig.shoeAngle) ctx.drawImage(shoe, -6, -9, 12, 18);
      else ctx.drawImage(shoe, -9, -6, 19, 12);
      ctx.restore();
    }
    drawArm(ctx, hero, arms, farArm, true);
    limb(back, true);
    limb(front, false);
    ctx.drawImage(body, 0, 0);
    drawArm(ctx, hero, arms, nearArm, false);
    // Keep the new limb contours as hard pixels like the supplied portraits.
    const pixels = ctx.getImageData(0, 0, GRID, GRID);
    for (let i = 3; i < pixels.data.length; i += 4) pixels.data[i] = pixels.data[i] >= 128 ? 255 : 0;
    ctx.putImageData(pixels, 0, 0);
    return frame;
  }
  return {
    steps: STEPS.map((step, i) => {
      const opposite = (i + STEPS.length / 2) % STEPS.length;
      return pose(STEPS[opposite], step, ARM_SWING[opposite], ARM_SWING[i]);
    }),
    jump: pose(TUCK[0], TUCK[1], JUMP_ARMS[0], JUMP_ARMS[1]),
  };
}

const gaitCache = new Map<HeroId, ReturnType<typeof makeGait>>();

export function drawRunnerHero(
  ctx: CanvasRenderingContext2D,
  hero: HeroId,
  x: number,
  y: number,
  size: number,
  pose: number | 'jump' = 0,
) {
  let sprite = cache.get(hero);
  if (!sprite) { sprite = makeSprite(hero); cache.set(hero, sprite); }
  if (pose !== 0) {
    let gait = gaitCache.get(hero);
    if (!gait) { gait = makeGait(hero, sprite); gaitCache.set(hero, gait); }
    sprite = pose === 'jump' ? gait.jump : (gait.steps[pose - 1] ?? sprite);
  }
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sprite, Math.round(x), Math.round(y), size, size);
  ctx.restore();
}
