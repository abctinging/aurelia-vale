// Headless screenshot harness: a software rasterizer that draws the exact
// same triangle soup, lighting and fog as the WebGL renderer, then the
// same 2D HUD - so screenshots are real renders of the game's own code
// even on machines without a browser or GPU.
// Usage: node tools/shot.mjs <shot 1-4> <out.png>
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { createGame } from '../game/src/main.js';
import { lookAt, lightColor, FOG_NEAR, FOG_FAR } from '../game/src/gl.js';

const W = 1280, H = 720;
const pixels = new Uint8Array(W * H * 4);
const depthBuf = new Float32Array(W * H).fill(Infinity);

function blendPx(x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const i = (y * W + x) * 4;
  pixels[i] = r * 255 * a + pixels[i] * (1 - a);
  pixels[i + 1] = g * 255 * a + pixels[i + 1] * (1 - a);
  pixels[i + 2] = b * 255 * a + pixels[i + 2] * (1 - a);
  pixels[i + 3] = 255;
}

// --- 3D software rasterizer ----------------------------------------------
function rasterize(data, view, cam, sky, { unlit = false, blend = false } = {}) {
  const m = view.matrix;
  const focal = (H / 2) / Math.tan(cam.fov / 2);
  const tris = [];
  for (let i = 0; i < data.length; i += 30) {
    const verts = [];
    let behind = 0;
    for (let v = 0; v < 3; v++) {
      const o = i + v * 10;
      const x = data[o], y = data[o + 1], z = data[o + 2];
      const vx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const vy = m[1] * x + m[5] * y + m[9] * z + m[13];
      const vz = m[2] * x + m[6] * y + m[10] * z + m[14];
      if (vz > -4) behind++;
      // Per-vertex normal/color/alpha/world-pos for smooth shading.
      verts.push([vx, vy, vz,
        data[o + 3], data[o + 4], data[o + 5],
        data[o + 6], data[o + 7], data[o + 8], data[o + 9], x, y, z]);
    }
    if (behind === 3) continue;
    // Clip against the near plane (vz = -4), Sutherland-Hodgman.
    let poly = verts;
    if (behind > 0) {
      poly = [];
      for (let v = 0; v < verts.length; v++) {
        const cur = verts[v], prev = verts[(v + verts.length - 1) % verts.length];
        const curIn = cur[2] <= -4, prevIn = prev[2] <= -4;
        if (curIn !== prevIn) {
          const t = (-4 - prev[2]) / (cur[2] - prev[2]);
          poly.push(prev.map((v, k) => k === 2 ? -4 : v + (cur[k] - v) * t));
        }
        if (curIn) poly.push(cur);
      }
      if (poly.length < 3) continue;
    }
    // Smooth shading: light each vertex with its own normal and color,
    // fog by its own distance, then interpolate across the triangle -
    // exactly what the WebGL shader does.
    const litVerts = poly.map((v) => {
      let col = [v[6], v[7], v[8]];
      if (!unlit) col = lightColor(col, [v[3], v[4], v[5]], sky);
      const distC = Math.hypot(v[10] - cam.eye[0], v[11] - cam.eye[1], v[12] - cam.eye[2]);
      let fogF = Math.min(1, Math.max(0, (distC - FOG_NEAR) / (FOG_FAR - FOG_NEAR)));
      fogF = fogF * fogF * (3 - 2 * fogF) * (unlit ? 0.15 : 1);
      col = col.map((c, k) => c + (sky.fog[k] - c) * fogF);
      return { col, alpha: v[9], distC };
    });
    const distC = Math.max(...litVerts.map((v) => v.distC));
    for (let v = 1; v < poly.length - 1; v++) {
      tris.push({
        pts: [poly[0], poly[v], poly[v + 1]],
        cols: [litVerts[0].col, litVerts[v].col, litVerts[v + 1].col],
        alphas: [litVerts[0].alpha, litVerts[v].alpha, litVerts[v + 1].alpha],
        distC,
      });
    }
  }
  if (blend) tris.sort((a, b) => b.distC - a.distC);
  for (const tri of tris) {
    const scr = tri.pts.map(([vx, vy, vz]) => [
      W / 2 + (vx / -vz) * focal,
      H / 2 - (vy / -vz) * focal,
      -vz,
    ]);
    const [a, b, c] = scr;
    const minX = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const maxX = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const minY = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const maxY = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    if (minX > maxX || minY > maxY) continue;
    const denom = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
    if (Math.abs(denom) < 1e-9) continue;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const w0 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / denom;
        const w1 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / denom;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = 1 / (w0 / a[2] + w1 / b[2] + w2 / c[2]);
        const idx = y * W + x;
        if (z >= depthBuf[idx]) continue;
        if (!blend) depthBuf[idx] = z;
        const r = w0 * tri.cols[0][0] + w1 * tri.cols[1][0] + w2 * tri.cols[2][0];
        const g = w0 * tri.cols[0][1] + w1 * tri.cols[1][1] + w2 * tri.cols[2][1];
        const bl = w0 * tri.cols[0][2] + w1 * tri.cols[1][2] + w2 * tri.cols[2][2];
        blendPx(x, y, Math.min(1, r), Math.min(1, g), Math.min(1, bl), w0 * tri.alphas[0] + w1 * tri.alphas[1] + w2 * tri.alphas[2]);
      }
    }
  }
}

// --- 2D HUD context (Canvas2D subset the HUD uses) ------------------------
function parseColor(c) {
  if (typeof c !== 'string') return [1, 0, 1, 1];
  if (c.startsWith('#')) {
    const n = parseInt(c.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
  }
  const mm = c.match(/rgba?\(([^)]+)\)/);
  if (mm) { const p = mm[1].split(',').map(Number); return [p[0] / 255, p[1] / 255, p[2] / 255, p[3] ?? 1]; }
  return [1, 0, 1, 1];
}
class Ctx {
  constructor() {
    this.fillStyle = '#000'; this.strokeStyle = '#000'; this.lineWidth = 1;
    this.globalAlpha = 1; this.path = []; this.stack = [];
    this.mat = [1, 0, 0, 1, 0, 0]; this.clipRect = null;
  }
  save() { this.stack.push([[...this.mat], this.fillStyle, this.strokeStyle, this.lineWidth, this.globalAlpha, this.clipRect]); }
  restore() {
    const s = this.stack.pop();
    if (s) [this.mat, this.fillStyle, this.strokeStyle, this.lineWidth, this.globalAlpha, this.clipRect] = s;
  }
  translate(x, y) { const m = this.mat; m[4] += m[0] * x + m[2] * y; m[5] += m[1] * x + m[3] * y; }
  rotate(a) {
    const m = this.mat, c = Math.cos(a), s = Math.sin(a);
    this.mat = [m[0] * c + m[2] * s, m[1] * c + m[3] * s, -m[0] * s + m[2] * c, -m[1] * s + m[3] * c, m[4], m[5]];
  }
  scale(x, y) { const m = this.mat; m[0] *= x; m[1] *= x; m[2] *= y; m[3] *= y; }
  pt(x, y) { const m = this.mat; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  blend(x, y, [r, g, b, a]) {
    x = Math.round(x); y = Math.round(y);
    if (this.clipRect) {
      const [cx, cy, cw, ch] = this.clipRect;
      if (x < cx || y < cy || x >= cx + cw || y >= cy + ch) return;
    }
    blendPx(x, y, r, g, b, a * this.globalAlpha);
  }
  clearRect() {}
  createLinearGradient(x0, y0, x1, y1) {
    const stops = [];
    return {
      addColorStop: (t, c) => stops.push([t, parseColor(c)]),
      _sample: (x, y) => {
        const t = Math.min(1, Math.max(0, (y - y0) / Math.max(1, y1 - y0)));
        if (!stops.length) return [0, 0, 0, 0];
        if (t <= stops[0][0]) return stops[0][1];
        for (let i = 1; i < stops.length; i++) {
          if (t <= stops[i][0]) {
            const f = (t - stops[i - 1][0]) / Math.max(0.001, stops[i][0] - stops[i - 1][0]);
            return stops[i - 1][1].map((v, k) => v + (stops[i][1][k] - v) * f);
          }
        }
        return stops[stops.length - 1][1];
      },
    };
  }
  fillRect(x, y, w, h) {
    const corners = [this.pt(x, y), this.pt(x + w, y), this.pt(x + w, y + h), this.pt(x, y + h)];
    this.fillPoly(corners, this.fillStyle);
  }
  fillPoly(poly, style) {
    const ys = poly.map((p) => p[1]);
    const yMin = Math.max(0, Math.floor(Math.min(...ys))), yMax = Math.min(H - 1, Math.ceil(Math.max(...ys)));
    for (let y = yMin; y <= yMax; y++) {
      const nodes = [];
      for (let i = 0; i < poly.length; i++) {
        const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
        if ((ay <= y && by > y) || (by <= y && ay > y)) nodes.push(ax + (y - ay) / (by - ay) * (bx - ax));
      }
      nodes.sort((a, b) => a - b);
      const col = style && style._sample ? style._sample(0, y) : parseColor(style);
      for (let n = 0; n + 1 < nodes.length; n += 2) {
        for (let x = Math.max(0, Math.floor(nodes[n])); x <= Math.min(W - 1, nodes[n + 1]); x++) {
          this.blend(x, y, col);
        }
      }
    }
  }
  beginPath() { this.path = []; }
  moveTo(x, y) { this.path.push([this.pt(x, y)]); }
  lineTo(x, y) { if (!this.path.length) this.path.push([]); this.path[this.path.length - 1].push(this.pt(x, y)); }
  closePath() { const s = this.path[this.path.length - 1]; if (s && s.length) s.push(s[0]); }
  rect(x, y, w, h) {
    this.path.push([this.pt(x, y), this.pt(x + w, y), this.pt(x + w, y + h), this.pt(x, y + h), this.pt(x, y)]);
  }
  clip() {
    const poly = this.path[0];
    if (!poly) return;
    const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
    this.clipRect = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  }
  arc(x, y, r, a0, a1) {
    const pts = [];
    const steps = Math.max(12, Math.floor(r * 1.6));
    for (let i = 0; i <= steps; i++) {
      const a = a0 + (a1 - a0) * i / steps;
      pts.push(this.pt(x + Math.cos(a) * r, y + Math.sin(a) * r));
    }
    if (Math.abs(a1 - a0) < 6.28) pts.push(this.pt(x, y));
    this.path.push(pts);
  }
  fill() { for (const poly of this.path) if (poly.length >= 3) this.fillPoly(poly, this.fillStyle); }
  stroke() {
    const c = parseColor(this.strokeStyle), r = this.lineWidth / 2;
    for (const poly of this.path) {
      for (let i = 0; i < poly.length - 1; i++) {
        const [ax, ay] = poly[i], [bx, by] = poly[i + 1];
        const steps = Math.ceil(Math.hypot(bx - ax, by - ay) * 1.6) || 1;
        for (let s = 0; s <= steps; s++) {
          const cx = ax + (bx - ax) * s / steps, cy = ay + (by - ay) * s / steps;
          for (let yy = -r; yy <= r; yy++) for (let xx = -r; xx <= r; xx++) {
            if (xx * xx + yy * yy <= r * r + 1) this.blend(cx + xx, cy + yy, c);
          }
        }
      }
    }
  }
}

// --- PNG encode ------------------------------------------------------------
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
  // Gentle posterize (step 7) keeps smooth gradients storybook-soft
  // while holding each screenshot under the 256KB dossier cap.
  for (let i = 0; i < pixels.length; i += 4) {
    for (let k = 0; k < 3; k++) pixels[i + k] = Math.min(255, Math.round(pixels[i + k] / 7) * 7);
  }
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
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const shot = Number(process.argv[2] || 1);
const out = process.argv[3] || 'shot.png';
const hudCtx = new Ctx();
const glCanvas = { width: W, height: H, getContext: () => null };
const hudCanvas = { width: W, height: H, getContext: () => hudCtx };
const game = createGame(glCanvas, { shot, hudCanvas });
for (let i = 0; i < 90; i++) game.step(1 / 60); // settle particles and NPCs
game.locationUntil = 9999;
const { staticMesh, dynamicMesh, cam, sky } = game.render();
const view = lookAt(cam.eye, cam.target);
// Same order as the WebGL renderer: opaque, blended, unlit glow. The sky
// dome is glow at far depth, so the depth test keeps it behind the land.
rasterize(staticMesh.opaque, view, cam, sky, {});
rasterize(dynamicMesh.opaque, view, cam, sky, {});
rasterize(staticMesh.alpha, view, cam, sky, { blend: true });
rasterize(dynamicMesh.alpha, view, cam, sky, { blend: true });
rasterize(staticMesh.glow, view, cam, sky, { unlit: true, blend: true });
rasterize(dynamicMesh.glow, view, cam, sky, { unlit: true, blend: true });
// HUD was drawn by game.render() into the fake ctx before pixels existed;
// redraw it now on top of the 3D frame.
import('../game/src/hud.js').then(({ drawHud }) => {
  drawHud(hudCtx, game, { w: W, h: H });
  writeFileSync(out, encodePng());
  console.log('wrote', out, 'shot', shot);
});
