// Tiny storybook mesh builder. Everything in the vale - terrain, cottages,
// castle, characters - is smooth-shaded, rounded triangles pushed into
// three buckets:
// opaque (lit), alpha (lit, blended) and glow (unlit, blended). The same
// triangle soup is drawn by WebGL in the browser and by the software
// rasterizer in tools/shot.mjs, so screenshots are honest renders.
// Vertex layout: x, y, z, nx, ny, nz, r, g, b, a  (y is south, z is up)

export function hex(c) {
  const n = parseInt(c.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export function mix(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
export function shade(c, f) { return [c[0] * f, c[1] * f, c[2] * f]; }

export class Mesh {
  constructor() { this.opaque = []; this.alpha = []; this.glow = []; }
  tri(bucket, a, b, c, color, alpha = 1) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const out = this[bucket];
    for (const p of [a, b, c]) {
      out.push(p[0], p[1], p[2], nx, ny, nz, color[0], color[1], color[2], alpha);
    }
  }
  // Quad a-b-c-d (counter-clockwise seen from the lit side).
  quad(bucket, a, b, c, d, color, alpha = 1) {
    this.tri(bucket, a, b, c, color, alpha);
    this.tri(bucket, a, c, d, color, alpha);
  }
  // Smooth-shaded triangle with per-vertex normals and colors. This is
  // what melts the voxel look away: hills, canopies and cheeks shade as
  // continuous rounded forms instead of faceted blocks.
  triV(bucket, verts) {
    const out = this[bucket];
    for (const v of verts) {
      out.push(v.p[0], v.p[1], v.p[2], v.n[0], v.n[1], v.n[2],
        v.c[0], v.c[1], v.c[2], v.a ?? 1);
    }
  }
  quadV(bucket, a, b, c, d) { this.triV(bucket, [a, b, c]); this.triV(bucket, [a, c, d]); }
  // Torus ring (glide rings, shrine halo, scarf, arch trim). The ring
  // lies in the plane spanned by axis u/v around centre c.
  torus(c, u, v, radius, tube, color, bucket = 'glow', alpha = 0.95, seg = 22, sides = 7) {
    const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const P = (i, j) => {
      const a = (i / seg) * Math.PI * 2, b = (j / sides) * Math.PI * 2;
      const ring = [Math.cos(a) * radius, Math.sin(a) * radius];
      const off = [
        u[0] * ring[0] + v[0] * ring[1], u[1] * ring[0] + v[1] * ring[1], u[2] * ring[0] + v[2] * ring[1],
      ];
      const n = [
        (u[0] * Math.cos(a) + v[0] * Math.sin(a)) * Math.cos(b) + w[0] * Math.sin(b),
        (u[1] * Math.cos(a) + v[1] * Math.sin(a)) * Math.cos(b) + w[1] * Math.sin(b),
        (u[2] * Math.cos(a) + v[2] * Math.sin(a)) * Math.cos(b) + w[2] * Math.sin(b),
      ];
      return {
        p: [c[0] + off[0] + n[0] * tube, c[1] + off[1] + n[1] * tube, c[2] + off[2] + n[2] * tube],
        n, c: shade(color, 0.92 + 0.13 * Math.cos(b)), a: alpha,
      };
    };
    for (let i = 0; i < seg; i++) {
      for (let j = 0; j < sides; j++) this.quadV(bucket, P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1));
    }
  }
  // Capsule limb between two points: a smooth tube with ball joints, for
  // arms, legs, fox tails and fishing rods.
  limb(a, b, r, color, bucket = 'opaque', alpha = 1) {
    const axis = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(...axis) || 1;
    const dir = axis.map((v) => v / len);
    const helper = Math.abs(dir[2]) > 0.85 ? [1, 0, 0] : [0, 0, 1];
    let u = [dir[1] * helper[2] - dir[2] * helper[1], dir[2] * helper[0] - dir[0] * helper[2], dir[0] * helper[1] - dir[1] * helper[0]];
    const ul = Math.hypot(...u) || 1; u = u.map((v) => v / ul);
    const v = [dir[1] * u[2] - dir[2] * u[1], dir[2] * u[0] - dir[0] * u[2], dir[0] * u[1] - dir[1] * u[0]];
    const seg = 8;
    const P = (t, i) => {
      const ang = (i / seg) * Math.PI * 2;
      const n = [u[0] * Math.cos(ang) + v[0] * Math.sin(ang),
        u[1] * Math.cos(ang) + v[1] * Math.sin(ang),
        u[2] * Math.cos(ang) + v[2] * Math.sin(ang)];
      const base = [a[0] + axis[0] * t, a[1] + axis[1] * t, a[2] + axis[2] * t];
      return { p: [base[0] + n[0] * r, base[1] + n[1] * r, base[2] + n[2] * r], n, c: color, a: alpha };
    };
    for (let i = 0; i < seg; i++) this.quadV(bucket, P(0, i), P(0, i + 1), P(1, i + 1), P(1, i));
    this.sphere(a[0], a[1], a[2], r, color, 1, bucket, alpha, 6, 4);
    this.sphere(b[0], b[1], b[2], r, color, 1, bucket, alpha, 6, 4);
  }
  // Axis-aligned box centred at (x,y), base z0, top z1, half extents hx,hy.
  // Optional yaw rotates it around z. Colors: [side, top] or one color.
  box(x, y, z0, z1, hx, hy, color, yaw = 0, bucket = 'opaque', alpha = 1) {
    const side = Array.isArray(color[0]) ? color[0] : color;
    const top = Array.isArray(color[0]) ? color[1] : color;
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (dx, dy, z) => [x + dx * cs - dy * sn, y + dx * sn + dy * cs, z];
    const a = P(-hx, -hy, z0), b = P(hx, -hy, z0), c = P(hx, hy, z0), d = P(-hx, hy, z0);
    const a2 = P(-hx, -hy, z1), b2 = P(hx, -hy, z1), c2 = P(hx, hy, z1), d2 = P(-hx, hy, z1);
    this.quad(bucket, b, a, a2, b2, shade(side, 0.92), alpha);   // north
    this.quad(bucket, c, b, b2, c2, shade(side, 1.0), alpha);    // east
    this.quad(bucket, d, c, c2, d2, shade(side, 0.82), alpha);   // south
    this.quad(bucket, a, d, d2, a2, shade(side, 0.88), alpha);   // west
    this.quad(bucket, a2, b2, c2, d2, top, alpha);               // top
  }
  // Gabled roof: ridge along local x, eaves overhang the box below.
  roof(x, y, z0, rise, hx, hy, color, yaw = 0) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (dx, dy, z) => [x + dx * cs - dy * sn, y + dx * sn + dy * cs, z];
    const a = P(-hx, -hy, z0), b = P(hx, -hy, z0), c = P(hx, hy, z0), d = P(-hx, hy, z0);
    const r1 = P(-hx, 0, z0 + rise), r2 = P(hx, 0, z0 + rise);
    this.quad('opaque', b, a, r1, r2, shade(color, 1.05));
    this.quad('opaque', d, c, r2, r1, shade(color, 0.8));
    this.tri('opaque', a, d, r1, shade(color, 0.9));
    this.tri('opaque', c, b, r2, shade(color, 0.95));
  }
  // Storybook curved roof: sagging slopes, a gently arched ridge and
  // rolled eaves, so cottages look hand-drawn rather than assembled.
  curvedRoof(x, y, z0, rise, hx, hy, color, yaw = 0) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (dx, dy, z) => [x + dx * cs - dy * sn, y + dx * sn + dy * cs, z];
    const steps = 6;
    for (const side of [-1, 1]) {
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps, t1 = (i + 1) / steps;
        const prof = (t) => [side * hy * (1 - t), z0 + rise * Math.sin(t * Math.PI * 0.52)];
        const [dy0, zz0] = prof(t0), [dy1, zz1] = prof(t1);
        const arch = (dx) => rise * 0.10 * (1 - (dx / hx) * (dx / hx));
        const col = shade(color, side < 0 ? 1.04 : 0.86);
        for (let k = 0; k < 4; k++) {
          const dx0 = -hx + (k / 4) * hx * 2, dx1 = -hx + ((k + 1) / 4) * hx * 2;
          this.quad('opaque',
            P(dx0, dy0, zz0 + arch(dx0) * t0), P(dx1, dy0, zz0 + arch(dx1) * t0),
            P(dx1, dy1, zz1 + arch(dx1) * t1), P(dx0, dy1, zz1 + arch(dx0) * t1), col);
        }
      }
      // Rolled eave along each long edge.
      const eaveA = P(-hx, side * hy, z0 + 1), eaveB = P(hx, side * hy, z0 + 1);
      this.limb(eaveA, eaveB, 4.2, shade(color, 0.92));
    }
    for (const end of [-1, 1]) { // gable infill, slightly inset
      const gx = end * (hx - 7);
      this.tri('opaque', P(gx, -hy + 7, z0), P(gx, hy - 7, z0), P(gx, 0, z0 + rise * 0.94), shade(color, 0.78));
    }
    const rA = P(-hx, 0, z0 + rise), rB = P(hx, 0, z0 + rise);
    this.limb(rA, rB, 4.6, shade(color, 1.08));
  }
  // Smooth cone / frustum: radius r0 at z0 to r1 at z1, analytic side
  // normals so towers and trunks read as turned wood and stone.
  cone(x, y, z0, z1, r0, r1, n, color, yaw = 0, bucket = 'opaque', alpha = 1, capTop = true) {
    const slope = (r0 - r1) / Math.max(1, z1 - z0);
    const P = (a, r, z) => {
      let nx = Math.cos(a), ny = Math.sin(a), nz = slope;
      const l = Math.hypot(nx, ny, nz) || 1;
      return {
        p: [x + Math.cos(a) * r, y + Math.sin(a) * r, z],
        n: [nx / l, ny / l, nz / l],
        c: shade(color, 0.94 + 0.09 * Math.cos(a + 0.7)), a: alpha,
      };
    };
    for (let i = 0; i < n; i++) {
      const a0 = yaw + (i / n) * Math.PI * 2, a1 = yaw + ((i + 1) / n) * Math.PI * 2;
      this.quadV(bucket, P(a1, r0, z0), P(a0, r0, z0), P(a0, r1, z1), P(a1, r1, z1));
      if (capTop && r1 > 0.01) {
        const top = { p: [x, y, z1], n: [0, 0, 1], c: shade(color, 1.03), a: alpha };
        const e0 = P(a0, r1, z1), e1 = P(a1, r1, z1);
        e0.n = [0, 0, 1]; e1.n = [0, 0, 1];
        this.triV(bucket, [top, e0, e1]);
      }
    }
  }
  cylinder(x, y, z0, z1, r, n, color, yaw = 0, bucket = 'opaque', alpha = 1) {
    this.cone(x, y, z0, z1, r, r, n, color, yaw, bucket, alpha, true);
  }
  // Smooth sphere (lat/long) with a soft top-light gradient, squashed
  // by sz. Tree canopies, heads, sheep and hills all start here.
  sphere(x, y, z, r, color, sz = 1, bucket = 'opaque', alpha = 1, seg = 10, rings = 6) {
    const P = (i, j) => {
      const th = (j / rings) * Math.PI, ph = (i / seg) * Math.PI * 2;
      const nx = Math.sin(th) * Math.cos(ph), ny = Math.sin(th) * Math.sin(ph), nz = Math.cos(th);
      const grad = 0.86 + 0.22 * (0.5 + 0.5 * nz);
      return {
        p: [x + r * nx, y + r * ny, z + r * sz * nz],
        n: [nx, ny, nz / Math.max(0.35, sz)],
        c: shade(color, grad), a: alpha,
      };
    };
    for (let j = 0; j < rings; j++) {
      for (let i = 0; i < seg; i++) {
        this.quadV(bucket, P(i, j + 1), P(i + 1, j + 1), P(i + 1, j), P(i, j));
      }
    }
  }
  // Octahedron crystal.
  crystal(x, y, z, r, h, color, yaw = 0, bucket = 'glow', alpha = 0.95) {
    const top = [x, y, z + h], bot = [x, y, z - h * 0.7];
    const ring = [];
    for (let i = 0; i < 4; i++) {
      const a = yaw + (i / 4) * Math.PI * 2;
      ring.push([x + Math.cos(a) * r, y + Math.sin(a) * r, z]);
    }
    for (let i = 0; i < 4; i++) {
      const f = 0.8 + 0.35 * (i % 2);
      this.tri(bucket, ring[i], ring[(i + 1) % 4], top, shade(color, f), alpha);
      this.tri(bucket, ring[(i + 1) % 4], ring[i], bot, shade(color, f * 0.75), alpha);
    }
  }
  // Camera-facing quad (particles, sun, glow sprites). right/up are unit
  // vectors in world space supplied by the camera.
  billboard(x, y, z, size, color, right, up, alpha = 0.8, bucket = 'glow') {
    const a = [x - right[0] * size - up[0] * size, y - right[1] * size - up[1] * size, z - right[2] * size - up[2] * size];
    const b = [x + right[0] * size - up[0] * size, y + right[1] * size - up[1] * size, z + right[2] * size - up[2] * size];
    const c = [x + right[0] * size + up[0] * size, y + right[1] * size + up[1] * size, z + right[2] * size + up[2] * size];
    const d = [x - right[0] * size + up[0] * size, y - right[1] * size + up[1] * size, z - right[2] * size + up[2] * size];
    this.quad(bucket, a, b, c, d, color, alpha);
  }
  // Radial glow sprite: bright centre fading to transparent rim, so
  // halos and magic light have soft edges instead of hard squares.
  glowSprite(x, y, z, size, color, right, up, alpha = 0.6) {
    const seg = 10;
    const ring = [];
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      ring.push([
        x + (right[0] * Math.cos(a) + up[0] * Math.sin(a)) * size,
        y + (right[1] * Math.cos(a) + up[1] * Math.sin(a)) * size,
        z + (right[2] * Math.cos(a) + up[2] * Math.sin(a)) * size,
      ]);
    }
    const out = this.glow;
    const push = (p, a) => out.push(p[0], p[1], p[2], 0, 0, 1, color[0], color[1], color[2], a);
    for (let i = 0; i < seg; i++) {
      push([x, y, z], alpha);
      push(ring[i], 0);
      push(ring[(i + 1) % seg], 0);
    }
  }
  counts() {
    return {
      opaque: this.opaque.length / 30,
      alpha: this.alpha.length / 30,
      glow: this.glow.length / 30,
    };
  }
}
