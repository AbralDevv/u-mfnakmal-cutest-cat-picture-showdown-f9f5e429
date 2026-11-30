import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1024, H = 1024;
const buf = new Float32Array(W * H * 3);

type RGB = [number, number, number];
type SDF = (x: number, y: number) => number;
type ColorFn = (x: number, y: number) => RGB;

const hex = (h: number): RGB => [(h >> 16) & 255, (h >> 8) & 255, h & 255];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));

function fill(sdf: SDF, col: RGB | ColorFn, opacity = 1, bbox?: [number, number, number, number]) {
  const [x0, y0, x1, y1] = bbox ?? [0, 0, W, H];
  for (let y = Math.max(0, y0 | 0); y < Math.min(H, y1); y++) {
    for (let x = Math.max(0, x0 | 0); x < Math.min(W, x1); x++) {
      const d = sdf(x + 0.5, y + 0.5);
      const a = clamp(0.5 - d) * opacity;
      if (a <= 0) continue;
      const c = typeof col === "function" ? col(x + 0.5, y + 0.5) : col;
      const i = (y * W + x) * 3;
      buf[i] += (c[0] - buf[i]) * a;
      buf[i + 1] += (c[1] - buf[i + 1]) * a;
      buf[i + 2] += (c[2] - buf[i + 2]) * a;
    }
  }
}

const ellipse = (cx: number, cy: number, rx: number, ry: number): SDF => (x, y) =>
  (Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry);
const rrect = (cx: number, cy: number, hw: number, hh: number, r: number): SDF => (x, y) => {
  const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax, dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
const polygon = (pts: [number, number][], round = 0): SDF => (x, y) => {
  let inside = false, d = 1e9;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    d = Math.min(d, segDist(x, y, xi, yi, xj, yj));
  }
  return (inside ? -d : d) - round;
};
// quadratic curve stroke
const curve = (p0: [number, number], p1: [number, number], p2: [number, number], w: number): SDF => {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 32; i++) {
    const t = i / 32, u = 1 - t;
    pts.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]);
  }
  return (x, y) => {
    let d = 1e9;
    for (let i = 0; i < 32; i++) d = Math.min(d, segDist(x, y, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]));
    return d - w / 2;
  };
};
const intersect = (a: SDF, b: SDF): SDF => (x, y) => Math.max(a(x, y), b(x, y));
const radial = (cx: number, cy: number, r: number, c0: RGB, c1: RGB): ColorFn => (x, y) =>
  mix(c0, c1, clamp(Math.hypot(x - cx, y - cy) / r));

// palette
const cream = hex(0xfbeed8), creamDeep = hex(0xf3d9b0), sun = hex(0xfff6dc);
const ginger = hex(0xf2993a), gingerLight = hex(0xf9bd6b), gingerDark = hex(0xd9772a);
const stripe = hex(0xc7621f), belly = hex(0xfde3bd);
const pink = hex(0xf7a1aa), pinkDeep = hex(0xe0707f), blush = hex(0xff7f8e);
const brown = hex(0x8a5a3a), brownLight = hex(0xb8855a), brownDark = hex(0x6a4128), ink = hex(0x4a2a1a);
const cardLight = hex(0xd9a56c), cardMid = hex(0xc58f55);

// background: warm cream with morning light from upper left
fill(() => -1, (x, y) => mix(mix(sun, cream, clamp(Math.hypot(x - 230, y - 120) / 900)), creamDeep, clamp((y - 700) / 400) * 0.6));
// floor shadow
fill(ellipse(512, 930, 400, 46), hex(0xe2bf8e), 0.8);
// light beam window patch on wall
fill(polygon([[80, 0], [360, 0], [250, 300], [20, 300]], 0), sun, 0.45);

// box back interior (dark)
fill(rrect(512, 760, 360, 140, 24), brownDark);

// body behind the box front (squished kitten peeking)
fill(ellipse(512, 760, 330, 200), (x, y) => mix(gingerLight, ginger, clamp((y - 560) / 250)));

// ears
for (const s of [-1, 1]) {
  const ex = 512 + s * 215;
  fill(polygon([[ex - s * 120, 400], [ex + s * 20, 150], [ex + s * 120, 420]], 28), ginger);
  fill(polygon([[ex - s * 70, 395], [ex + s * 12, 235], [ex + s * 78, 405]], 16), pink, 0.9);
}

// head
const headC = radial(470, 360, 420, gingerLight, ginger);
fill(ellipse(512, 520, 360, 310), headC);
// forehead stripes
for (const dx of [-60, 0, 60]) {
  const len = dx === 0 ? 100 : 70;
  fill(rrect(512 + dx, 260 + (dx === 0 ? 0 : 12), 12, len / 2, 12), stripe, 0.85);
}
// cheek fluff
for (const s of [-1, 1]) {
  fill(ellipse(512 + s * 320, 590, 70, 52), ginger);
  fill(curve([512 + s * 280, 560], [512 + s * 345, 585], [512 + s * 295, 615], 10), gingerDark, 0.6);
}
// muzzle
fill(ellipse(512, 640, 150, 100), belly);

// eyes: squeezed-shut happy yawn crescents (cute, soft)
for (const s of [-1, 1]) {
  const ex = 512 + s * 165, ey = 500;
  fill(curve([ex - 70, ey + 14], [ex, ey - 62], [ex + 70, ey + 14], 20), ink);
  fill(curve([ex + s * 62, ey - 8], [ex + s * 88, ey - 14], [ex + s * 104, ey - 32], 8), ink);
  fill(curve([ex + s * 68, ey + 6], [ex + s * 96, ey + 4], [ex + s * 112, ey - 8], 8), ink);
  fill(ellipse(ex, ey - 78, 28, 12), gingerLight, 0.9);
}
// blush
for (const s of [-1, 1]) {
  fill(ellipse(512 + s * 255, 610, 72, 44), (x, y) => blush, 0.75);
  fill(ellipse(512 + s * 255, 610, 48, 28), (x, y) => blush, 0.5);
}
// nose
fill(polygon([[478, 585], [546, 585], [512, 625]], 14), pink);
fill(ellipse(500, 590, 14, 7), hex(0xffd3d8), 0.8);

// yawn mouth
fill(ellipse(512, 712, 64, 74), hex(0x8c2f3e));
fill(intersect(ellipse(512, 712, 64, 74), ellipse(512, 790, 56, 48)), pink);
fill(ellipse(512, 758, 40, 24), pinkDeep, 0.9);
fill(curve([512, 625], [512, 640], [512, 650], 8), ink, 0.8);
fill(curve([512, 650], [470, 668], [440, 650], 8), ink, 0.8);
fill(curve([512, 650], [554, 668], [584, 650], 8), ink, 0.8);
// whiskers
for (const s of [-1, 1]) for (const k of [0, 1]) {
  fill(curve([512 + s * 190, 650 + k * 24], [512 + s * 270, 635 + k * 36], [512 + s * 350, 660 + k * 56], 4), brownDark, 0.55);
}

// paws gripping the rim
for (const s of [-1, 1]) {
  fill(ellipse(512 + s * 215, 850, 58, 46), gingerLight);
  for (const t of [-1, 0, 1]) fill(curve([512 + s * 215 + t * 20, 835], [512 + s * 215 + t * 20, 850], [512 + s * 215 + t * 20, 862], 4), gingerDark, 0.7);
}

// box front panel (too small)
fill(rrect(512, 905, 345, 105, 26), (x, y) => mix(cardLight, cardMid, clamp((y - 800) / 200)));
fill(rrect(512, 815, 360, 22, 12), cardLight);
fill(rrect(512, 822, 352, 7, 4), brownLight, 0.8);
// flap crease and tape
fill(rrect(512, 895, 90, 14, 6), hex(0xe9cf9b), 0.9);
fill(rrect(512, 930, 330, 4, 2), brown, 0.35);
// box side flaps
for (const s of [-1, 1]) fill(polygon([[512 + s * 330, 820], [512 + s * 420, 770], [512 + s * 430, 800], [512 + s * 360, 835]], 8), cardMid);
// "small" label doodle: tiny heart
fill(polygon([[512, 935], [490, 910], [534, 910]], 6), pinkDeep, 0.0);
// warm sunlight overlay
fill(() => -1, (x, y) => sun, 0.0);
fill(ellipse(300, 330, 260, 200), hex(0xffe9b8), 0.06);

// ---- PNG encode ----
const raw = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W * 4 + 1)] = 0;
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 3, o = y * (W * 4 + 1) + 1 + x * 4;
    raw[o] = Math.round(clamp(buf[i], 0, 255));
    raw[o + 1] = Math.round(clamp(buf[i + 1], 0, 255));
    raw[o + 2] = Math.round(clamp(buf[i + 2], 0, 255));
    raw[o + 3] = 255;
  }
}
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
const crc32 = (b: Buffer) => {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);
mkdirSync("/output", { recursive: true });
writeFileSync("/output/entry.png", png);
console.log("wrote /output/entry.png", png.length);
