// Headless screenshot harness: a tiny software rasterizer implementing the
// Canvas2D subset the game uses, so screenshots are real renders of the
// game's own code even on machines without a browser.
// Usage: node tools/shot.mjs <shot 1-4> <out.png>
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { createGame } from '../game/src/main.js';

const W = 1280, H = 720;
const pixels = new Uint8Array(W * H * 4);
function parseColor(c) {
  if (c.startsWith('#')) {
    const n = parseInt(c.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) { const p = m[1].split(',').map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; }
  return [255, 0, 255, 1];
}
class Ctx {
  constructor() {
    this.fillStyle = '#000'; this.strokeStyle = '#000'; this.lineWidth = 1;
    this.globalAlpha = 1; this.path = []; this.stack = [];
    this.tx = 0; this.ty = 0; this.sx = 1; this.sy = 1;
  }
  save() { this.stack.push([this.tx, this.ty, this.sx, this.sy, this.fillStyle, this.strokeStyle, this.lineWidth, this.globalAlpha]); }
  restore() { [this.tx, this.ty, this.sx, this.sy, this.fillStyle, this.strokeStyle, this.lineWidth, this.globalAlpha] = this.stack.pop(); }
  translate(x, y) { this.tx += x * this.sx; this.ty += y * this.sy; }
  scale(x, y) { this.sx *= x; this.sy *= y; }
  pt(x, y) { return [this.tx + x * this.sx, this.ty + y * this.sy]; }
  blend(x, y, [r, g, b, a]) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4, alpha = a * this.globalAlpha;
    pixels[i] = r * alpha + pixels[i] * (1 - alpha);
    pixels[i + 1] = g * alpha + pixels[i + 1] * (1 - alpha);
    pixels[i + 2] = b * alpha + pixels[i + 2] * (1 - alpha);
    pixels[i + 3] = 255;
  }
  fillRect(x, y, w, h) {
    const [x0, y0] = this.pt(x, y), [x1, y1] = this.pt(x + w, y + h);
    const c = parseColor(this.fillStyle);
    for (let yy = Math.floor(Math.min(y0, y1)); yy < Math.max(y0, y1); yy++)
      for (let xx = Math.floor(Math.min(x0, x1)); xx < Math.max(x0, x1); xx++) this.blend(xx, yy, c);
  }
  beginPath() { this.path = []; }
  moveTo(x, y) { this.path.push([this.pt(x, y)]); }
  lineTo(x, y) { if (!this.path.length) this.path.push([]); this.path[this.path.length - 1].push(this.pt(x, y)); }
  closePath() { const s = this.path[this.path.length - 1]; if (s && s.length) s.push(s[0]); }
  arc(x, y, r, a0, a1) {
    const pts = [];
    const steps = Math.max(10, Math.floor(r * 1.4));
    for (let i = 0; i <= steps; i++) {
      const a = a0 + (a1 - a0) * i / steps;
      pts.push(this.pt(x + Math.cos(a) * r, y + Math.sin(a) * r));
    }
    if (Math.abs(a1 - a0) < 6.28) pts.push(this.pt(x, y));
    this.path.push(pts);
  }
  fill() {
    const c = parseColor(this.fillStyle);
    for (const poly of this.path) {
      if (poly.length < 3) continue;
      const ys = poly.map((p) => p[1]);
      const yMin = Math.max(0, Math.floor(Math.min(...ys))), yMax = Math.min(H - 1, Math.ceil(Math.max(...ys)));
      for (let y = yMin; y <= yMax; y++) {
        const nodes = [];
        for (let i = 0; i < poly.length - 1; i++) {
          const [ax, ay] = poly[i], [bx, by] = poly[i + 1];
          if ((ay <= y && by > y) || (by <= y && ay > y)) nodes.push(ax + (y - ay) / (by - ay) * (bx - ax));
        }
        nodes.sort((a, b) => a - b);
        for (let n = 0; n + 1 < nodes.length; n += 2)
          for (let x = Math.max(0, Math.floor(nodes[n])); x <= Math.min(W - 1, nodes[n + 1]); x++) this.blend(x, y, c);
      }
    }
  }
  stroke() {
    const c = parseColor(this.strokeStyle), r = this.lineWidth / 2;
    for (const poly of this.path) {
      for (let i = 0; i < poly.length - 1; i++) {
        const [ax, ay] = poly[i], [bx, by] = poly[i + 1];
        const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 1.6) || 1;
        for (let s = 0; s <= steps; s++) {
          const cx = ax + (bx - ax) * s / steps, cy = ay + (by - ay) * s / steps;
          for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++)
            if (xx * xx + yy * yy <= r * r + 1) this.blend(cx + xx, cy + yy, c);
        }
      }
    }
  }
}
function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = [];
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c; }
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng() {
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0;
    Buffer.from(pixels.buffer, y * W * 4, W * 4).copy(raw, y * (1 + W * 4) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}
const shot = Number(process.argv[2] || 1);
const out = process.argv[3] || 'shot.png';
const ctx = new Ctx();
const canvas = { width: W, height: H, getContext: () => ctx };
const game = createGame(canvas, { shot });
for (let i = 0; i < 90; i++) game.step(1 / 60); // settle particles and NPCs
game.render();
writeFileSync(out, encodePng());
console.log('wrote', out, 'shot', shot);
