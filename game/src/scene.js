// Aurelia Vale in 3D: a hand-built storybook vale - smooth-shaded,
// rounded and pastel, like a picture book you can walk through. buildStaticScene() lays
// down terrain, roads, river, forest and the nine landmarks once;
// buildDynamicScene() adds everything that moves each frame - people,
// slimes, the cart, shards, weather, sky. Both return Mesh triangle soup
// (see mesh.js) drawn identically by WebGL and the screenshot rasterizer.
import { Mesh, hex, mix, shade } from './mesh.js';
import {
  WORLD_W, WORLD_H, LANDMARKS, ROADS, RIVER, WATER_Z,
  groundHeight, terrainHeight, riverDistance, roadDistance, elevation, dist, makeRng,
} from './world.js';

const C = {
  grass: hex('#7ab35e'), meadow: hex('#93c46e'), deepGrass: hex('#639c58'),
  hill: hex('#7fae6d'), rock: hex('#a49fb2'), rockDark: hex('#857f96'),
  sand: hex('#eed9a8'), road: hex('#e3c491'), roadEdge: hex('#cdb083'),
  water: hex('#6fc3dd'), waterDeep: hex('#4d9fc4'), foam: hex('#f2fbff'),
  trunk: hex('#8a6242'), pine: hex('#4d8a63'), pineLight: hex('#63a878'),
  leaf: hex('#6fae5c'), leafLight: hex('#93c973'), autumn: hex('#e09a52'),
  cream: hex('#f6ead2'), timber: hex('#96683e'), stone: hex('#c9c2b2'),
  stoneDark: hex('#a39a8a'), roofRed: hex('#c46a52'), roofBlue: hex('#5d7fae'),
  roofBrown: hex('#9a6f4a'), gold: hex('#ffcf5e'), crystal: hex('#ffd873'),
  white: hex('#faf5ea'), red: hex('#d4655e'), teal: hex('#3d9c8f'),
  fox: hex('#e8853d'), foxCream: hex('#fdf0dc'), pink: hex('#f2a7b8'),
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

// --- day cycle ------------------------------------------------------------
// One full day is 240 seconds of game time: dawn ~15, noon ~105, dusk
// ~175, deep night ~215. Keyframed sky/sun/fog colors blend smoothly.
const SKY_KEYS = [
  // time, skyTop, horizon, sun, ambient, fog, night
  [0, '#16264d', '#3a4a75', '#8fa8d8', 0.34, '#2c3a5e', 1],
  [15, '#3a5a8f', '#f2a56b', '#ffb36b', 0.5, '#c98d6b', 0.55],
  [40, '#7fb6e4', '#d8f0f2', '#fff0d0', 0.74, '#cfe4ea', 0],
  [105, '#6fb1e6', '#dff4f4', '#fff6e0', 0.86, '#d2e8ec', 0],
  [150, '#7ba7d4', '#f6e3ba', '#ffe3ae', 0.72, '#e2d4b4', 0],
  [175, '#4a4a86', '#f28a5e', '#ff9a5e', 0.5, '#c97e63', 0.45],
  [200, '#1a2a52', '#4a5578', '#93a9d9', 0.36, '#33415f', 1],
  [240, '#16264d', '#3a4a75', '#8fa8d8', 0.34, '#2c3a5e', 1],
];
export function skyAt(time) {
  const t = ((time % 240) + 240) % 240;
  let a = SKY_KEYS[0], b = SKY_KEYS[SKY_KEYS.length - 1];
  for (let i = 0; i < SKY_KEYS.length - 1; i++) {
    if (t >= SKY_KEYS[i][0] && t <= SKY_KEYS[i + 1][0]) { a = SKY_KEYS[i]; b = SKY_KEYS[i + 1]; break; }
  }
  const f = clamp((t - a[0]) / Math.max(1, b[0] - a[0]), 0, 1);
  const dayFrac = clamp((t - 15) / 170, 0, 1); // sunrise to sunset
  const elev = Math.sin(dayFrac * Math.PI);
  const azim = lerp(-1.15, 1.15, dayFrac); // east -> west, tilting south
  const sunDir = elev > 0.02
    ? norm([Math.sin(azim) * 0.85, -0.55, Math.max(0.12, elev)])
    : norm([0.45, -0.35, 0.82]); // moonlight
  return {
    top: mix(hex(a[1]), hex(b[1]), f),
    horizon: mix(hex(a[2]), hex(b[2]), f),
    sun: mix(hex(a[3]), hex(b[3]), f),
    sunStrength: lerp(0.35, 1.0, clamp(elev, 0, 1)),
    ambient: lerp(a[4], b[4], f),
    fog: mix(hex(a[5]), hex(b[5]), f),
    night: lerp(a[6], b[6], f),
    sunDir,
    sunPos: [Math.sin(azim) * 0.85, -0.55, elev],
  };
}
function norm(v) { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }

// --- terrain --------------------------------------------------------------
function terrainColor(x, y, z, slope) {
  const e = elevation(x, y);
  let c = mix(C.meadow, C.grass, clamp((e + 0.4) / 1.1, 0, 1));
  c = mix(c, C.deepGrass, clamp((Math.sin(x * 0.004 + y * 0.003) + 1) / 2, 0, 1) * 0.45);
  if (z > 62) c = mix(c, C.hill, clamp((z - 62) / 40, 0, 1));
  if (z > 96) c = mix(c, C.rock, clamp((z - 96) / 35, 0, 1));
  if (slope > 0.55) c = mix(c, C.rock, clamp((slope - 0.55) / 0.6, 0, 1));
  const rv = riverDistance(x, y);
  if (rv < 78 && z < 6) c = mix(C.sand, c, clamp((rv - 40) / 38, 0, 1));
  if (z < WATER_Z + 7) c = mix(C.sand, hex('#c9b183'), clamp((WATER_Z + 7 - z) / 22, 0, 1));
  if (z < WATER_Z - 6) c = mix(c, hex('#7d8f6a'), 0.55);
  return c;
}
function buildTerrain(m) {
  // Smooth-shaded heightfield with per-vertex color: no checker jitter,
  // no facets - hills melt into meadows like watercolor washes.
  const step = 38;
  const vert = (x, y) => {
    const z = terrainHeight(x, y);
    const e = 26;
    const dzdx = (terrainHeight(x + e, y) - terrainHeight(x - e, y)) / (2 * e);
    const dzdy = (terrainHeight(x, y + e) - terrainHeight(x, y - e)) / (2 * e);
    let nx = -dzdx, ny = -dzdy, nz = 1;
    const l = Math.hypot(nx, ny, nz) || 1;
    const slope = Math.hypot(dzdx, dzdy);
    return { p: [x, y, z], n: [nx / l, ny / l, nz / l], c: terrainColor(x, y, z, slope), a: 1 };
  };
  for (let y = -step; y < WORLD_H + step; y += step) {
    for (let x = -step; x < WORLD_W + step; x += step) {
      m.quadV('opaque', vert(x, y), vert(x + step, y), vert(x + step, y + step), vert(x, y + step));
    }
  }
  // Meadow apron rolling away to the mountains, so the world edge
  // never shows as a white cliff of fog.
  const apron = mix(C.meadow, hex('#b9d6c2'), 0.55);
  m.quad('opaque', [-2600, -2600, -18], [5200, -2600, -18], [5200, 4500, -18], [-2600, 4500, -18], apron);
  // The sea to the east and the river surface, translucent so the
  // sandy bed glows through the shallows.
  m.quad('alpha', [1500, -400, WATER_Z], [4200, -400, WATER_Z], [4200, 2600, WATER_Z], [1500, 2600, WATER_Z], C.waterDeep, 0.78);
  ribbon(m, RIVER, 84, () => WATER_Z + 0.6, C.water, 'alpha', 0.72);
}
// Flat ribbon following a polyline at a height function.
function ribbon(m, points, width, zFn, color, bucket = 'opaque', alpha = 1) {
  const samples = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1];
    const len = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(len / 38));
    for (let s = 0; s < n; s++) samples.push([lerp(ax, bx, s / n), lerp(ay, by, s / n), bx - ax, by - ay]);
  }
  samples.push([...points[points.length - 1], 1, 0]);
  const edge = (p, side) => {
    const l = Math.hypot(p[2], p[3]) || 1;
    const x = p[0] + (-p[3] / l) * width / 2 * side, y = p[1] + (p[2] / l) * width / 2 * side;
    return [x, y, zFn(x, y)];
  };
  for (let i = 0; i < samples.length - 1; i++) {
    const a = edge(samples[i], -1), b = edge(samples[i], 1);
    const c = edge(samples[i + 1], 1), d = edge(samples[i + 1], -1);
    const edgeC = shade(color, 0.9), midC = shade(color, 1.04);
    const va = { p: a, n: [0, 0, 1], c: edgeC, a: alpha };
    const vb = { p: b, n: [0, 0, 1], c: edgeC, a: alpha };
    const vc = { p: c, n: [0, 0, 1], c: midC, a: alpha };
    const vd = { p: d, n: [0, 0, 1], c: midC, a: alpha };
    m.quadV(bucket, va, vb, vc, vd);
    // Bridge skirts: where the deck floats far above the carved terrain,
    // drop wooden sides so crossings read as bridges, not floating roads.
    if (bucket === 'opaque') {
      for (const [p, q] of [[a, d], [b, c]]) {
        const gap = Math.min(p[2] - terrainHeight(p[0], p[1]), q[2] - terrainHeight(q[0], q[1]));
        if (gap > 9) {
          const p2 = [p[0], p[1], Math.max(WATER_Z - 4, p[2] - gap - 2)];
          const q2 = [q[0], q[1], Math.max(WATER_Z - 4, q[2] - gap - 2)];
          m.quad('opaque', q, p, p2, q2, hex('#9a6b42'));
        }
      }
    }
  }
}
function buildRoads(m) {
  for (const road of ROADS) {
    ribbon(m, road, 40, (x, y) => groundHeight(x, y) + 1.1, C.roadEdge);
    ribbon(m, road, 31, (x, y) => groundHeight(x, y) + 1.7, C.road);
  }
  // Lamp posts along the golden route; their glow is added dynamically.
  const lamps = [];
  for (const road of ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      const [ax, ay] = road[i], [bx, by] = road[i + 1];
      const len = Math.hypot(bx - ax, by - ay);
      for (let d = 90; d < len; d += 230) {
        const x = lerp(ax, bx, d / len) + 30, y = lerp(ay, by, d / len) + 14;
        if (riverDistance(x, y) < 60) continue;
        const z = groundHeight(x, y);
        m.cylinder(x, y, z, z + 46, 2.4, 5, C.timber);
        m.box(x, y, z + 46, z + 58, 6, 6, [hex('#5a4632'), hex('#5a4632')]);
        lamps.push([x, y, z + 52]);
      }
    }
  }
  return lamps;
}

// --- nature ---------------------------------------------------------------
function tree(m, t) {
  const z = terrainHeight(t.x, t.y) - 2, s = t.s;
  // Tapered, slightly leaning trunk with a root flare.
  m.cone(t.x, t.y, z, z + 30 * s, 7 * s, 3.6 * s, 8, C.trunk, t.hue * 3);
  if (t.pine) {
    // Storybook pine: stacked squashed spheres, like scoops of moss.
    const c = mix(C.pine, C.pineLight, t.hue);
    m.sphere(t.x, t.y, z + 40 * s, 23 * s, c, 0.78, 'opaque', 1, 7, 4);
    m.sphere(t.x, t.y, z + 62 * s, 18 * s, shade(c, 1.07), 0.82, 'opaque', 1, 7, 4);
    m.sphere(t.x, t.y, z + 82 * s, 12 * s, shade(c, 1.14), 0.95, 'opaque', 1, 7, 5);
    m.sphere(t.x, t.y, z + 104 * s, 7 * s, shade(c, 1.2), 1.1, 'opaque', 1, 7, 4);
  } else {
    const c = t.hue > 0.9 ? C.autumn : (t.hue > 0.84 ? C.pink : mix(C.leaf, C.leafLight, t.hue));
    m.sphere(t.x, t.y, z + 52 * s, 26 * s, c, 0.94, 'opaque', 1, 8, 5);
    m.sphere(t.x + 15 * s, t.y + 8 * s, z + 42 * s, 18 * s, shade(c, 1.08), 0.92, 'opaque', 1, 7, 5);
    m.sphere(t.x - 14 * s, t.y - 6 * s, z + 65 * s, 16 * s, shade(c, 1.15), 0.92, 'opaque', 1, 7, 5);
    m.sphere(t.x + 4 * s, t.y - 15 * s, z + 48 * s, 16 * s, shade(c, 0.96), 0.9, 'opaque', 1, 7, 4);
  }
}
function buildNature(m, world) {
  for (const t of world.trees) tree(m, t);
  for (const r of world.rocks) {
    // Rounded boulders, half-buried, lavender-grey.
    const z = terrainHeight(r.x, r.y);
    const c = mix(C.rock, C.rockDark, r.v);
    m.sphere(r.x, r.y, z + 6 * r.s, 17 * r.s, c, 0.72, 'opaque', 1, 9, 6);
    m.sphere(r.x + 11 * r.s, r.y + 5 * r.s, z + 3 * r.s, 11 * r.s, shade(c, 1.06), 0.7, 'opaque', 1, 7, 4);
  }
  const flowerCols = [hex('#ff9fb8'), hex('#ffd873'), hex('#ffffff'), hex('#c3aef0')];
  for (const f of world.flowers) {
    const z = terrainHeight(f.x, f.y);
    m.cylinder(f.x, f.y, z, z + 8, 1.1, 5, C.deepGrass);
    m.sphere(f.x, f.y, z + 10, 4.6, flowerCols[f.c], 0.8, 'opaque', 1, 6, 4);
  }
  // Grass tufts: soft green pom-poms scattered through the meadows.
  const rngTuft = makeRng(31415);
  for (let i = 0; i < 420; i++) {
    const x = 50 + rngTuft() * (WORLD_W - 100), y = 50 + rngTuft() * (WORLD_H - 100);
    const t = world.tileAt(x, y);
    if (!['grass', 'meadow', 'hill'].includes(t.kind) || roadDistance(x, y) < 34) continue;
    const z = terrainHeight(x, y);
    m.sphere(x, y, z + 3, 7 + rngTuft() * 6, mix(C.grass, C.leafLight, rngTuft()), 0.55, 'opaque', 1, 6, 3);
  }
  // Glow mushrooms (stems + caps here; their light is dynamic).
  for (const mu of world.mushrooms || []) {
    const z = terrainHeight(mu.x, mu.y), sc = mu.s;
    m.cylinder(mu.x, mu.y, z, z + 9 * sc, 3.2 * sc, 7, C.cream);
    const cap = mu.hue > 0.5 ? hex('#7fd4c9') : hex('#b79ced');
    m.sphere(mu.x, mu.y, z + 11 * sc, 8.5 * sc, cap, 0.62, 'opaque', 1, 9, 5);
  }
  // Backdrop mountains: smooth hazy cones with rounded snow caps.
  const rng = makeRng(777);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + rng() * 0.16;
    const d = 2650 + rng() * 700;
    const x = WORLD_W / 2 + Math.cos(a) * d * 1.25, y = WORLD_H / 2 + Math.sin(a) * d;
    if (x > 3300) continue; // keep the sea horizon open
    const h = 380 + rng() * 440, r = 430 + rng() * 360;
    m.cone(x, y, -60, h, r, r * 0.2, 14, mix(hex('#8aa7bd'), hex('#a4bfd2'), rng()), rng() * 6);
    m.sphere(x, y, h - 18, r * 0.2, mix(hex('#9db8cc'), hex('#b7cddd'), rng()), 0.9, 'opaque', 1, 9, 6);
    if (h > 790) m.sphere(x, y, h - 26, r * 0.17, C.white, 1.15, 'opaque', 1, 10, 6);
  }
}

// --- buildings ------------------------------------------------------------
function cottage(m, h) {
  const z = groundHeight(h.x, h.y) - 2;
  const w = h.w / 2, d = h.w * 0.42, wallH = 44 + h.v * 12;
  const yaw = h.v * 0.7 - 0.35;
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const at = (dx, dy) => [h.x + dx * cs - dy * sn, h.y + dx * sn + dy * cs];
  m.box(h.x, h.y, z, z + wallH, w, d, [C.cream, C.cream], yaw);
  // Rounded corner posts melt the box silhouette.
  for (const [cx, cy] of [[-w, -d], [w, -d], [w, d], [-w, d]]) {
    const [px, py] = at(cx, cy);
    m.cylinder(px, py, z, z + wallH, 5.5, 8, shade(C.cream, 0.94));
  }
  m.box(h.x, h.y, z, z + 9, w + 2, d + 2, [C.stoneDark, C.stoneDark], yaw);
  const roofs = [C.roofRed, C.roofBrown, C.roofBlue];
  m.curvedRoof(h.x, h.y, z + wallH, 36, w + 10, d + 10, roofs[h.roof % 3], yaw);
  // Arched door: slab plus a half-disc top.
  const [dx, dy] = at(0, d + 1);
  m.box(dx, dy, z + 6, z + 30, 8, 2, [C.timber, C.timber], yaw);
  const [ax, ay] = at(0, d + 2);
  m.sphere(ax, ay, z + 30, 8, C.timber, 1, 'opaque', 1, 7, 4);
  for (const sd of [-1, 1]) {
    const [wx, wy] = at(sd * w * 0.55, d + 1);
    m.box(wx, wy, z + 20, z + 33, 7, 1.6, [hex('#ffe2a0'), hex('#ffe2a0')], yaw, 'glow', 0.85);
    const [tx, ty] = at(sd * w * 0.55, d + 2);
    m.sphere(tx, ty, z + 33, 7, hex('#ffe2a0'), 1, 'glow', 0.85, 8, 5);
    // Flower box under each window.
    const [fx, fy] = at(sd * w * 0.55, d + 5);
    m.box(fx, fy, z + 15, z + 20, 9, 3.4, [C.timber, C.timber], yaw);
    for (let i = -1; i <= 1; i++) {
      const [gx, gy] = at(sd * w * 0.55 + i * 6, d + 6);
      m.sphere(gx, gy, z + 22, 3.6, i ? C.pink : hex('#ff8fb2'), 0.85, 'opaque', 1, 6, 4);
    }
  }
  const [cx, cy] = at(w * 0.5, 0);
  m.cylinder(cx, cy, z + wallH + 12, z + wallH + 40, 6.5, 8, C.stone); // round chimney
  m.sphere(cx, cy, z + wallH + 40, 7.5, C.stoneDark, 0.6, 'opaque', 1, 7, 4);
}
function stall(m, x, y, yaw, stripe) {
  const z = groundHeight(x, y);
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const at = (dx, dy, zz) => [x + dx * cs - dy * sn, y + dx * sn + dy * cs, zz];
  for (const [px, py] of [[-30, -20], [30, -20], [-30, 20], [30, 20]]) {
    const [lx, ly] = at(px, py, 0);
    m.cylinder(lx, ly, z, z + 52, 2.6, 5, C.timber);
  }
  m.box(x, y, z + 16, z + 30, 34, 24, [C.timber, hex('#a87a4c')], yaw); // counter
  // Striped awning with a scalloped, sagging curve toward the street.
  for (let i = 0; i < 6; i++) {
    const x0 = -38 + i * 12.7, x1 = x0 + 12.7;
    const col = i % 2 ? C.white : stripe;
    for (let k = 0; k < 3; k++) {
      const t0 = k / 3, t1 = (k + 1) / 3;
      const prof = (t) => [30 - 58 * t, z + 50 + 16 * Math.sin(t * Math.PI * 0.62)];
      const [dy0, zz0] = prof(t0), [dy1, zz1] = prof(t1);
      m.quad('opaque', at(x0, dy0, zz0), at(x1, dy0, zz0), at(x1, dy1, zz1), at(x0, dy1, zz1), shade(col, 0.94 + k * 0.05));
    }
    const [ex, ey, ez] = at((x0 + x1) / 2, 31, z + 49);
    m.sphere(ex, ey, ez, 6.4, col, 0.7, 'opaque', 1, 7, 4); // scallop
  }
  // Goods: bright little piles on the counter.
  const goods = [hex('#e4576b'), hex('#ffb347'), hex('#8cc464'), hex('#7ab5d9')];
  for (let i = 0; i < 4; i++) {
    const [gx, gy] = at(-24 + i * 16, 6, 0);
    m.sphere(gx, gy, z + 36, 8, goods[i % 4], 0.75, 'opaque', 1, 6, 4);
  }
}
function tower(m, x, y, z, r, h, roofColor) {
  m.cylinder(x, y, z, z + h, r, 10, C.stone);
  m.cylinder(x, y, z + h, z + h + 10, r + 5, 10, C.stoneDark);
  m.cone(x, y, z + h + 8, z + h + 58, r + 8, 1, 10, roofColor);
  m.box(x, y - r - 1, z + h * 0.55, z + h * 0.55 + 16, 5, 2, [hex('#ffe2a0'), hex('#ffe2a0')], 0, 'glow', 0.85);
}
function landmarkStatic(m, world) {
  const L = Object.fromEntries(LANDMARKS.map((l) => [l.id, l]));
  // Emberbrook well + notice board + fences.
  {
    const { x, y } = L.village, z = groundHeight(x, y);
    m.cylinder(x, y, z, z + 16, 24, 9, C.stone);
    m.cylinder(x, y, z + 12, z + 15, 19, 9, C.waterDeep);
    for (const s of [-1, 1]) m.cylinder(x + s * 26, y, z, z + 52, 3, 5, C.timber);
    m.roof(x, y, z + 52, 20, 34, 30, C.roofRed);
  }
  // Listening Stones: a ring of leaning monoliths.
  {
    const { x, y } = L.stones, z = groundHeight(x, y);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const sx = x + Math.cos(a) * 92, sy = y + Math.sin(a) * 92;
      const sh = 88 + (i % 3) * 22;
      m.sphere(sx, sy, groundHeight(sx, sy) + sh * 0.42, 21, mix(C.rock, C.rockDark, (i % 4) / 4), sh / 42, 'opaque', 1, 9, 7);
    }
    m.cylinder(x, y, z, z + 14, 30, 8, C.stoneDark);
  }
  // Shrine of the Dawn: stepped platform, pillars, braziers.
  {
    const { x, y } = L.shrine, z = groundHeight(x, y);
    m.cylinder(x, y, z - 4, z + 10, 112, 22, C.stone);
    m.cylinder(x, y, z + 10, z + 22, 88, 22, shade(C.stone, 1.05));
    m.torus([x, y, z + 23], [1, 0, 0], [0, 1, 0], 84, 3.2, C.gold, 'glow', 0.75, 30, 6);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.26;
      const px = x + Math.cos(a) * 64, py = y + Math.sin(a) * 64;
      m.cylinder(px, py, z + 22, z + 108, 9, 8, C.cream);
      m.sphere(px, py, z + 112, 12, C.stone, 0.72, 'opaque', 1, 9, 6);
    }
    for (let i = 0; i < 6; i++) { // architrave ring segments
      const a0 = (i / 6) * Math.PI * 2 + 0.26, a1 = ((i + 1) / 6) * Math.PI * 2 + 0.26;
      const p = (a, zz) => [x + Math.cos(a) * 64, y + Math.sin(a) * 64, zz];
      m.quad('opaque', p(a0, z + 118), p(a1, z + 118), p(a1, z + 134), p(a0, z + 134), C.cream);
      m.quad('opaque', p(a1, z + 134), p(a0, z + 134),
        [x + Math.cos(a0) * 40, y + Math.sin(a0) * 40, z + 134],
        [x + Math.cos(a1) * 40, y + Math.sin(a1) * 40, z + 134], shade(C.cream, 1.04));
    }
    for (const s of [-1, 1]) {
      m.cylinder(x + s * 46, y + 78, z + 10, z + 34, 10, 7, C.stoneDark);
      m.cone(x + s * 46, y + 78, z + 34, z + 58, 9, 1, 7, hex('#ff9a3d'), 0, 'glow', 0.9);
    }
  }
  // Castle Veyra: keep, curtain walls, four blue-roofed towers.
  {
    const { x, y } = L.castle, z = groundHeight(x, y);
    m.cylinder(x, y - 30, z, z + 128, 58, 18, C.stone);
    m.cylinder(x, y - 30, z + 118, z + 132, 64, 18, C.stoneDark);
    m.cone(x, y - 30, z + 130, z + 196, 66, 2, 18, C.roofBlue);
    m.torus([x, y - 30, z + 64], [1, 0, 0], [0, 1, 0], 59, 2.6, shade(C.stoneDark, 1.05), 'opaque', 1, 26, 6);
    for (const [tx, ty] of [[-105, -85], [105, -85], [-105, 75], [105, 75]]) {
      tower(m, x + tx, y + ty, groundHeight(x + tx, y + ty) - 4, 30, 138, C.roofBlue);
    }
    m.box(x, y - 85, z, z + 72, 105, 11, [C.stone, C.stoneDark]);
    m.box(x - 68, y + 75, z, z + 72, 38, 11, [C.stone, C.stoneDark]);
    m.box(x + 68, y + 75, z, z + 72, 38, 11, [C.stone, C.stoneDark]);
    m.box(x - 105, y - 5, z, z + 72, 11, 82, [C.stone, C.stoneDark]);
    m.box(x + 105, y - 5, z, z + 72, 11, 82, [C.stone, C.stoneDark]);
    m.box(x, y + 78, z, z + 42, 20, 8, [hex('#3a3040'), hex('#3a3040')]); // gate
    m.sphere(x, y + 80, z + 42, 20, hex('#3a3040'), 1, 'opaque', 1, 10, 6); // arched gate top
    m.torus([x, y + 84, z + 42], [1, 0, 0], [0, 0, 1], 23, 3, C.gold, 'opaque', 1, 18, 6);
    for (let i = -3; i <= 3; i++) m.box(x + i * 15, y + 24, z + 66, z + 88, 5, 2, [hex('#ffe2a0'), hex('#ffe2a0')], 0, 'glow', 0.85);
  }
  // Gullspire Lighthouse: red-white stripes on a rocky point.
  {
    const { x, y } = L.lighthouse, z = groundHeight(x, y);
    m.cone(x, y, WATER_Z - 6, z + 26, 95, 55, 8, C.rockDark, 0.4);
    const bands = 5, bandH = 34;
    for (let i = 0; i < bands; i++) {
      const r0 = 30 - i * 2.4, r1 = 30 - (i + 1) * 2.4;
      m.cone(x, y, z + 20 + i * bandH, z + 20 + (i + 1) * bandH, r0, r1, 12, i % 2 ? C.white : C.red);
    }
    const topZ = z + 20 + bands * bandH;
    m.cylinder(x, y, topZ, topZ + 10, 26, 12, C.stoneDark); // gallery
    m.cylinder(x, y, topZ + 10, topZ + 36, 15, 10, hex('#ffe9a8'), 0, 'glow', 0.95); // lamp room
    m.cone(x, y, topZ + 36, topZ + 66, 21, 1, 10, hex('#37455e'));
    cottage(m, { x: x - 95, y: y + 70, w: 76, roof: 0, v: 0.3 });
  }
  // Old Barley Windmill (blades are dynamic).
  {
    const { x, y } = L.windmill, z = groundHeight(x, y);
    m.cone(x, y, z - 4, z + 128, 44, 27, 10, C.cream);
    m.cone(x, y, z + 128, z + 168, 33, 4, 10, C.roofBrown);
    m.box(x, y + 40, z, z + 38, 10, 3, [C.timber, C.timber]);
    m.box(x - 30, y + 24, z + 62, z + 80, 7, 7, [hex('#ffe2a0'), hex('#ffe2a0')], 0.6, 'glow', 0.85);
    // Wheat field: golden tufts in rows.
    const rng = makeRng(42);
    for (let i = 0; i < 240; i++) {
      const fx = x - 260 + rng() * 340, fy = y + 90 + rng() * 220;
      if (roadDistance(fx, fy) < 46) continue;
      m.sphere(fx, fy, terrainHeight(fx, fy) + 10, 6.5, mix(hex('#eec96e'), hex('#dfb04a'), rng()), 1.5, 'opaque', 1, 5, 3);
    }
  }
  // Crossroads Market: stalls, bunting poles, crates.
  {
    const { x, y } = L.market;
    const stripes = [C.red, C.teal, hex('#e8a13d'), hex('#7a5fb0'), hex('#4a86c8')];
    const spots = [[-95, -60, 0.4], [95, -70, -0.3], [-110, 55, 1.2], [105, 60, -1.1], [0, -125, 0]];
    spots.forEach(([dx, dy, yaw], i) => stall(m, x + dx, y + dy, yaw, stripes[i]));
    for (let i = 0; i < 7; i++) {
      const cx = x - 140 + i * 46, cy = y + 128 + (i % 2) * 22;
      m.box(cx, cy, groundHeight(cx, cy), groundHeight(cx, cy) + 24, 13, 13, [C.timber, hex('#a87a4c')], i * 0.4);
    }
  }
  // Saltmere Harbor: dock planks reaching into the water, crates, barrels.
  {
    const { x, y } = L.harbor, z = groundHeight(x, y);
    for (let i = 0; i < 9; i++) {
      const dx = 60 + i * 34, dy = 40 + i * 15;
      m.box(x + dx, y + dy, WATER_Z + 9, WATER_Z + 15, 19, 30, [hex('#9a6b42'), hex('#b0824f')], 0.42);
      m.cylinder(x + dx, y + dy - 26, WATER_Z - 8, WATER_Z + 12, 4, 5, C.timber);
      m.cylinder(x + dx, y + dy + 26, WATER_Z - 8, WATER_Z + 12, 4, 5, C.timber);
    }
    for (let i = 0; i < 6; i++) {
      const cx = x - 70 + i * 30, cy = y + 105 + (i % 2) * 26;
      m.cylinder(cx, cy, groundHeight(cx, cy), groundHeight(cx, cy) + 26, 11, 8, C.timber);
    }
    void z;
  }
  // Veilwater Falls: cliff shoulders (the water itself is dynamic).
  {
    const { x, y } = L.falls;
    for (const s of [-1, 1]) {
      m.sphere(x + s * 88, y - 30, 48, 76, mix(C.rock, C.rockDark, 0.4), 1.05, 'opaque', 1, 11, 7);
      m.sphere(x + s * 40, y - 95, 62, 64, C.rock, 1.1, 'opaque', 1, 11, 7);
      m.sphere(x + s * 70, y - 70, 118, 42, C.hill, 0.7, 'opaque', 1, 9, 6);
    }
    m.sphere(x, y - 125, 104, 105, C.hill, 0.42, 'opaque', 1, 12, 7);
  }
  for (const h of world.houses) cottage(m, h);
}

export function buildStaticScene(world) {
  const m = new Mesh();
  buildTerrain(m);
  const lamps = buildRoads(m);
  buildNature(m, world);
  landmarkStatic(m, world);
  return { mesh: m, lamps };
}

// --- characters & creatures ----------------------------------------------
function person(m, x, y, heading, tunic, phase, opts = {}) {
  const baseZ = opts.z ?? groundHeight(x, y);
  const z = baseZ;
  const bob = Math.abs(Math.sin(phase)) * 3;
  const cs = Math.cos(heading), sn = Math.sin(heading);
  const at = (fwd, side, zz) => [x + fwd * cs - side * sn, y + fwd * sn + side * cs, zz];
  const skin = hex('#f4c9a0');
  // Soft contact shadow so characters sit in the picture, not on it.
  if (!opts.gliding) {
    m.sphere(x, y, groundHeight(x, y) + 1.5, 17, hex('#3d5a34'), 0.12, 'alpha', 0.32, 10, 4);
  }
  // Rounded legs with ball feet, swinging opposite each other.
  for (const sd of [-1, 1]) {
    const swing = opts.gliding ? -14 : Math.sin(phase + (sd > 0 ? 0 : Math.PI)) * (opts.moving ? 11 : 2);
    const hip = at(0, sd * 6, z + 30 + bob);
    const foot = at(swing, sd * 6.5, z + 5 + Math.max(0, Math.cos(phase + (sd > 0 ? 0 : Math.PI))) * (opts.moving ? 5 : 0));
    m.limb(hip, foot, 5.2, hex('#6b5138'));
    m.sphere(foot[0] + cs * 4, foot[1] + sn * 4, foot[2], 5.6, hex('#4f3a28'), 0.75, 'opaque', 1, 7, 5);
  }
  // Plump tunic body: a squashed sphere over a flared skirt cone.
  m.cone(x, y, z + 20 + bob, z + 46 + bob, 17, 12, 12, tunic, heading);
  m.sphere(x, y, z + 48 + bob, 15.5, tunic, 1.02, 'opaque', 1, 11, 7);
  m.torus([x, y, z + 40 + bob], [1, 0, 0], [0, 1, 0], 14.6, 2.6, hex('#7a5636'), 'opaque', 1, 16, 6);
  m.sphere(x + cs * 14, y + sn * 14, z + 40 + bob, 4.2, C.gold, 1, 'glow', 0.9, 7, 5);
  // Capsule arms.
  for (const sd of [-1, 1]) {
    if (opts.gliding) {
      const hand = at(2, sd * 34, z + 86 + bob);
      m.limb(at(0, sd * 14, z + 56 + bob), hand, 4.6, shade(tunic, 0.92));
      m.sphere(hand[0], hand[1], hand[2], 5, skin, 1, 'opaque', 1, 7, 5);
      continue;
    }
    const swing = Math.sin(phase + (sd > 0 ? Math.PI : 0)) * (opts.moving ? 8 : 1);
    const shoulder = at(0, sd * 15, z + 56 + bob);
    const hand = at(swing, sd * 18, z + 32 + bob);
    m.limb(shoulder, hand, 4.6, shade(tunic, 0.92));
    m.sphere(hand[0], hand[1], hand[2], 5, skin, 1, 'opaque', 1, 7, 5);
  }
  // Big round head, rosy cheeks, bead eyes.
  m.sphere(x, y, z + 72 + bob, 12.5, skin, 1.04, 'opaque', 1, 12, 8);
  for (const sd of [-1, 1]) {
    const [ex, ey] = at(11, sd * 4.6, 0);
    m.sphere(ex, ey, z + 74 + bob, 1.7, hex('#33302e'), 1, 'opaque', 1, 6, 4);
    const [cx2, cy2] = at(9.5, sd * 8.6, 0);
    m.sphere(cx2, cy2, z + 68.5 + bob, 3.1, C.pink, 0.7, 'alpha', 0.75, 7, 5);
  }
  if (opts.hood) {
    m.sphere(x - cs * 3.5, y - sn * 3.5, z + 76 + bob, 14, shade(tunic, 0.8), 1.02, 'opaque', 1, 11, 7);
    const [fx, fy] = at(5.5, 0, 0);
    m.sphere(fx, fy, z + 71 + bob, 10.6, skin, 1.04, 'opaque', 1, 11, 7);
    for (const sd of [-1, 1]) {
      const [ex, ey] = at(14.6, sd * 4.4, 0);
      m.sphere(ex, ey, z + 73.5 + bob, 1.7, hex('#33302e'), 1, 'opaque', 1, 6, 4);
      const [cx2, cy2] = at(13, sd * 8.2, 0);
      m.sphere(cx2, cy2, z + 68 + bob, 3, C.pink, 0.7, 'alpha', 0.75, 7, 5);
    }
    // Scarf ring + fluttering tail.
    m.torus([x, y, z + 60 + bob], [1, 0, 0], [0, 1, 0], 11.5, 3.6, hex('#e8a13d'), 'opaque', 1, 16, 6);
    const tail = at(-16 - Math.sin(phase * 1.4) * 3, 5, z + 50 + bob);
    m.limb(at(-9, 5, z + 58 + bob), tail, 3.4, hex('#e8a13d'));
  } else {
    m.sphere(x - cs * 2, y - sn * 2, z + 78 + bob, 12.8, opts.hair || hex('#6b4a2c'), 0.82, 'opaque', 1, 11, 7);
    const [fx, fy] = at(4.5, 0, 0);
    m.sphere(fx, fy, z + 70.5 + bob, 10.8, skin, 1.04, 'opaque', 1, 11, 7);
    for (const sd of [-1, 1]) {
      const [ex, ey] = at(13.8, sd * 4.4, 0);
      m.sphere(ex, ey, z + 73 + bob, 1.7, hex('#33302e'), 1, 'opaque', 1, 6, 4);
    }
  }
  if (opts.gliding) {
    // Leaf-glider: a curved canopy wing on two bent spars.
    const wingZ = z + 104 + bob;
    const span = 86, chord = 40;
    for (let i = 0; i < 8; i++) {
      const t0 = i / 8, t1 = (i + 1) / 8;
      const prof = (t) => {
        const side = (t - 0.5) * 2 * span;
        const lift = Math.cos((t - 0.5) * Math.PI) * 17;
        return { side, lift };
      };
      const a = prof(t0), b = prof(t1);
      const col = i % 2 ? hex('#f2e3ba') : C.teal;
      const P = (pr, fwd) => at(fwd, pr.side, wingZ + pr.lift - Math.abs(fwd) * 0.16);
      m.quad('opaque', P(a, chord / 2), P(b, chord / 2), P(b, -chord / 2), P(a, -chord / 2), col);
      m.quad('alpha', P(a, -chord / 2), P(b, -chord / 2), P(b, -chord / 2 - 13), P(a, -chord / 2 - 13), shade(col, 0.9), 0.75);
    }
    for (const sd of [-1, 1]) {
      m.limb(at(0, sd * 34, z + 86 + bob), at(6, sd * 62, wingZ + 8), 2.2, C.timber);
    }
    m.sphere(x, y, wingZ + 19, 6, C.gold, 0.8, 'glow', 0.95, 8, 5);
  }
  if (opts.sword !== undefined) {
    const sw = opts.sword;
    const ang = heading + lerp(-1.9, 0.9, sw);
    const [hx, hy] = at(10, -17, 0);
    const tip = [hx + Math.cos(ang) * 44, hy + Math.sin(ang) * 44, z + 62 + Math.sin(sw * Math.PI) * 14];
    const base = [hx, hy, z + 52 + bob];
    const side = [-Math.sin(ang) * 3.4, Math.cos(ang) * 3.4, 0];
    m.quad('opaque',
      [base[0] - side[0], base[1] - side[1], base[2]], [base[0] + side[0], base[1] + side[1], base[2]],
      [tip[0] + side[0] * 0.2, tip[1] + side[1] * 0.2, tip[2]], [tip[0] - side[0] * 0.2, tip[1] - side[1] * 0.2, tip[2]],
      hex('#dfe8f2'));
    m.quad('glow', base, tip,
      [x + Math.cos(heading + 1.1) * 58, y + Math.sin(heading + 1.1) * 58, z + 58],
      [x + Math.cos(heading + 1.1) * 20, y + Math.sin(heading + 1.1) * 20, z + 50],
      hex('#cfe8ff'), 0.28 * Math.sin(sw * Math.PI));
  } else if (opts.sheathed) {
    const [hx, hy] = at(-4, -15, 0);
    m.box(hx, hy, z + 26 + bob, z + 52 + bob, 3, 3, [hex('#8a5a34'), C.gold], heading + 0.4);
  }
  return z;
}
// Miso the fox: round body, cream muzzle and chest, huge ears, a tail
// like a plume. Hops when excited, digs where treasure sleeps.
function foxMesh(m, fox, time) {
  const z = groundHeight(fox.x, fox.y);
  const hop = fox.hopping ? Math.abs(Math.sin(time * 10)) * 13 : Math.abs(Math.sin(time * 5 + 1)) * 2.5;
  const heading = fox.heading ?? 0;
  const cs = Math.cos(heading), sn = Math.sin(heading);
  const at = (fwd, side, zz) => [fox.x + fwd * cs - side * sn, fox.y + fwd * sn + side * cs, zz];
  m.sphere(fox.x, fox.y, z + 1.5, 15, hex('#3d5a34'), 0.12, 'alpha', 0.3, 9, 4);
  const bodyZ = z + 22 + hop;
  m.sphere(fox.x, fox.y, bodyZ, 19, C.fox, 0.82, 'opaque', 1, 11, 7);
  const [chx, chy] = at(11, 0, 0);
  m.sphere(chx, chy, bodyZ - 5, 12.5, C.foxCream, 0.85, 'opaque', 1, 9, 6);
  const [hx, hy] = at(24, 0, 0);
  const headZ = bodyZ + 13 + Math.sin(time * 3.1) * 1.6;
  m.sphere(hx, hy, headZ, 13.5, C.fox, 0.95, 'opaque', 1, 11, 7);
  const [mx, my] = at(35, 0, 0);
  m.sphere(mx, my, headZ - 4, 8, C.foxCream, 0.8, 'opaque', 1, 9, 6);
  const [nx, ny] = at(42, 0, 0);
  m.sphere(nx, ny, headZ - 2, 3.2, hex('#33302e'), 0.9, 'opaque', 1, 7, 5);
  for (const sd of [-1, 1]) {
    const [ex, ey] = at(31, sd * 6.4, 0);
    m.sphere(ex, ey, headZ + 4, 2.1, hex('#33302e'), 1, 'opaque', 1, 6, 4);
    const [cx2, cy2] = at(30, sd * 10.5, 0);
    m.sphere(cx2, cy2, headZ - 3, 3.4, C.pink, 0.7, 'alpha', 0.7, 7, 5);
    // Tall ears with cream tips.
    const [earX, earY] = at(18, sd * 8, 0);
    m.cone(earX, earY, headZ + 8, headZ + 30, 6.4, 0.8, 7, C.fox, heading);
    m.cone(earX, earY, headZ + 21, headZ + 30, 3.4, 0.8, 7, C.foxCream, heading);
  }
  // Plume tail wagging behind.
  const wag = Math.sin(time * (fox.hopping ? 13 : 6.5)) * 9;
  const tailBase = at(-16, 0, bodyZ + 4);
  const tailMid = at(-34, wag * 0.5, bodyZ + 14);
  const tailTip = at(-46, wag, bodyZ + 26);
  m.limb(tailBase, tailMid, 9.5, C.fox);
  m.limb(tailMid, tailTip, 7.5, C.foxCream);
  // Little legs, paddling when hopping.
  for (const [fwd, sd, ph] of [[12, -9, 0], [12, 9, Math.PI], [-12, -9, Math.PI], [-12, 9, 0]]) {
    const paddle = fox.hopping ? Math.sin(time * 11 + ph) * 7 : 0;
    const hip = at(fwd, sd, bodyZ - 10);
    const foot = at(fwd + paddle, sd, z + 4 + (fox.hopping ? hop * 0.5 : 0));
    m.limb(hip, foot, 4.2, shade(C.fox, 0.92));
    m.sphere(foot[0], foot[1], foot[2], 4.6, C.foxCream, 0.8, 'opaque', 1, 7, 5);
  }
  if (fox.digging) {
    for (let i = 0; i < 5; i++) {
      const a = time * 7 + i * 1.26;
      m.billboard(fox.x + Math.cos(a) * 22, fox.y + Math.sin(a) * 22, z + 12 + Math.sin(time * 9 + i) * 8,
        4.5, C.gold, [1, 0, 0], [0, 0, 1], 0.9);
    }
  }
}
function slime(m, sl, time) {
  const z = groundHeight(sl.x, sl.y);
  const squash = 1 + Math.sin(time * 6 + sl.phase) * 0.22;
  const hurt = sl.hurt > 0;
  const col = hurt ? hex('#ff8f8f') : hex('#7ed957');
  m.sphere(sl.x, sl.y, z + 15 * squash, 21, col, 0.78 * squash, 'alpha', 0.88, 9, 5);
  m.sphere(sl.x, sl.y, z + 20 * squash, 12, shade(col, 1.18), 0.7 * squash, 'alpha', 0.7, 7, 4);
  for (const s of [-1, 1]) {
    m.box(sl.x + s * 8, sl.y - 18, z + 16 * squash, z + 24 * squash, 3, 2.4, [hex('#22331c'), hex('#22331c')]);
  }
}
function sheep(m, sh, time) {
  const z = groundHeight(sh.x, sh.y);
  const graze = Math.sin(time * 0.7 + sh.phase) > 0.3;
  m.sphere(sh.x, sh.y, z + 24, 21, hex('#f4efe2'), 0.82, 'opaque', 1, 7, 4);
  m.sphere(sh.x + 8, sh.y + 6, z + 32, 14, hex('#efe8d8'), 0.85, 'opaque', 1, 6, 4);
  m.box(sh.x + 22, sh.y, z + (graze ? 6 : 22), z + (graze ? 20 : 36), 8, 6, [hex('#4a4038'), hex('#4a4038')]);
  for (const [lx, ly] of [[-12, -8], [12, -8], [-12, 8], [12, 8]]) {
    m.box(sh.x + lx, sh.y + ly, z, z + 14, 3.4, 3.4, [hex('#4a4038'), hex('#4a4038')]);
  }
}
function wheel(m, x, y, z, r, heading) {
  const cs = Math.cos(heading), sn = Math.sin(heading);
  const rim = hex('#7a5230');
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
    const P = (a, rr) => [x + Math.cos(a) * rr * cs, y + Math.cos(a) * rr * sn, z + Math.sin(a) * rr];
    m.quad('opaque', P(a0, r), P(a1, r), P(a1, r * 0.82), P(a0, r * 0.82), rim);
    m.tri('opaque', [x, y, z], P(a0, r * 0.85), P(a1, r * 0.85), shade(rim, 0.75));
  }
  m.sphere(x, y, z, 6, C.gold, 1, 'opaque', 1, 6, 4);
}
function cartAndHorse(m, game, time) {
  const { cart, player } = game;
  const heading = cart.heading ?? Math.PI / 2;
  const cs = Math.cos(heading), sn = Math.sin(heading);
  const at = (fwd, side) => [cart.x + fwd * cs - side * sn, cart.y + fwd * sn + side * cs];
  const z = groundHeight(cart.x, cart.y);
  const trot = game.riding && game.moving ? time * 9 : 0;
  // Horse ahead of the shafts.
  const [hx, hy] = at(78, 0), hz = groundHeight(hx, hy);
  const coat = hex('#8a5a3a');
  m.sphere(hx, hy, hz + 52, 34, coat, 0.72, 'opaque', 1, 7, 4);
  const [nx, ny] = at(112, 0);
  m.box(nx, ny, hz + 58, hz + 96, 13, 10, [coat, shade(coat, 0.85)], heading);
  const [headX, headY] = at(132, 0);
  m.box(headX, headY, hz + 78, hz + 100, 17, 8, [shade(coat, 1.05), shade(coat, 0.9)], heading);
  for (const s of [-1, 1]) {
    const [ex, ey] = at(120, s * 7);
    m.cone(ex, ey, hz + 98, hz + 112, 4, 0.5, 4, coat);
  }
  m.box(nx - cs * 8, ny - sn * 8, hz + 66, hz + 104, 16, 4, [hex('#4a3220'), hex('#4a3220')], heading); // mane
  const [tailX, tailY] = at(42, 0);
  m.cone(tailX, tailY, hz + 30, hz + 66, 9, 4, 5, hex('#4a3220'));
  for (const [fwd, side, ph] of [[98, -15, 0], [98, 15, Math.PI], [58, -15, Math.PI], [58, 15, 0]]) {
    const [lx, ly] = at(fwd + Math.sin(trot + ph) * (trot ? 10 : 0), side);
    m.box(lx, ly, groundHeight(lx, ly), hz + 40, 5, 5, [shade(coat, 0.88), shade(coat, 0.88)], heading);
  }
  m.box(hx, hy, hz + 66, hz + 74, 30, 20, [C.red, C.red], heading); // saddle blanket
  // Cart bed, rails, canopy hoops, cargo, lantern.
  m.box(cart.x, cart.y, z + 34, z + 46, 46, 34, [hex('#a87a4c'), hex('#b98d58')], heading);
  for (const s of [-1, 1]) {
    const [rx, ry] = at(0, s * 34);
    m.box(rx, ry, z + 46, z + 66, 46, 3, [C.timber, C.timber], heading);
    const [wx, wy] = at(-6, s * 40);
    wheel(m, wx, wy, groundHeight(wx, wy) + 30, 30, heading);
    const [sx, sy] = at(52, s * 16);
    m.box(sx, sy, z + 44, z + 50, 30, 3, [C.timber, C.timber], heading); // shafts
  }
  for (let i = 0; i < 3; i++) {
    const [cx, cy] = at(-26 + i * 8, (i % 2) * 18 - 9);
    m.box(cx, cy, z + 46, z + 70, 13, 13, [C.timber, hex('#c09a68')], heading + i * 0.3);
  }
  const [barX, barY] = at(24, -14);
  m.cylinder(barX, barY, z + 46, z + 74, 12, 8, hex('#8a5a34'));
  if (game.riding) {
    const [px, py] = at(6, 0);
    person(m, px, py, heading, C.teal, 0, { hood: true, sheathed: true });
    void player;
  }
}

// --- landmarks that move --------------------------------------------------
function windmillBlades(m, time) {
  const L = LANDMARKS.find((l) => l.id === 'windmill');
  const z = groundHeight(L.x, L.y);
  const hub = [L.x, L.y + 36, z + 138];
  const rot = time * 0.55;
  for (let i = 0; i < 4; i++) {
    const a = rot + (i / 4) * Math.PI * 2;
    const dx = Math.cos(a), dz = Math.sin(a);
    const tip = [hub[0] + dx * 92, hub[1], hub[2] + dz * 92];
    const side = [-dz * 13, 0, dx * 13];
    m.quad('opaque', hub, [hub[0] + dx * 30, hub[1], hub[2] + dz * 30],
      [tip[0] + side[0], tip[1], tip[2] + side[2]], [tip[0] - side[0], tip[1], tip[2] - side[2]],
      i % 2 ? C.cream : hex('#e8d9b8'));
    m.tri('opaque', hub, [tip[0] - side[0], tip[1], tip[2] - side[2]], [hub[0] + dx * 30, hub[1], hub[2] + dz * 30], C.timber);
  }
  m.sphere(hub[0], hub[1], hub[2], 9, C.timber, 1, 'opaque', 1, 7, 5);
}
function lighthouseBeam(m, time, night) {
  if (night < 0.15) return;
  const L = LANDMARKS.find((l) => l.id === 'lighthouse');
  const z = groundHeight(L.x, L.y) + 20 + 5 * 34 + 23;
  const a = time * 0.35;
  for (const dir of [0, Math.PI]) {
    const dx = Math.cos(a + dir), dy = Math.sin(a + dir);
    const tip = [L.x + dx * 780, L.y + dy * 780, z - 130];
    const r = 95;
    const ring = [];
    for (let i = 0; i < 8; i++) {
      const th = (i / 8) * Math.PI * 2;
      ring.push([tip[0] + -dy * Math.cos(th) * r, tip[1] + dx * Math.cos(th) * r, tip[2] + Math.sin(th) * r]);
    }
    for (let i = 0; i < 8; i++) {
      m.tri('glow', [L.x, L.y, z], ring[i], ring[(i + 1) % 8], hex('#ffe9a8'), 0.10 * night);
    }
  }
}
function boat(m, x, y, heading, time, sailColor) {
  const bob = Math.sin(time * 1.3 + x) * 2.2;
  const z = WATER_Z + 4 + bob;
  const cs = Math.cos(heading), sn = Math.sin(heading);
  const at = (fwd, side, zz) => [x + fwd * cs - side * sn, y + fwd * sn + side * cs, zz];
  const hull = hex('#7a4a2e');
  m.quad('opaque', at(-46, -15, z + 16), at(38, -13, z + 16), at(58, 0, z + 20), at(-40, 0, z + 2), shade(hull, 0.9));
  m.quad('opaque', at(38, 13, z + 16), at(-46, 15, z + 16), at(-40, 0, z + 2), at(58, 0, z + 20), hull);
  m.quad('opaque', at(-46, -15, z + 16), at(-46, 15, z + 16), at(38, 13, z + 16), at(38, -13, z + 16), hex('#a87a4c'));
  const mastTop = at(6, 0, z + 104);
  m.cylinder(x + 6 * cs, y + 6 * sn, z + 14, z + 104, 3, 5, C.timber);
  const sway = Math.sin(time * 0.9 + x) * 6;
  m.tri('opaque', mastTop, at(6, sway, z + 24), at(-38, sway, z + 26), sailColor);
  m.tri('opaque', mastTop, at(44, -sway * 0.5, z + 30), at(6, -sway * 0.5, z + 24), shade(sailColor, 0.92));
}
function waterfall(m, time, cam) {
  const L = LANDMARKS.find((l) => l.id === 'falls');
  // Twin curtains of falling water between the cliff shoulders.
  for (const [off, w, alpha] of [[0, 58, 0.55], [-34, 26, 0.4], [36, 24, 0.4]]) {
    const x = L.x + off;
    const top = 122, bot = WATER_Z + 2;
    const segs = 5;
    for (let i = 0; i < segs; i++) {
      const z0 = lerp(bot, top, i / segs), z1 = lerp(bot, top, (i + 1) / segs);
      const wob = Math.sin(time * 3 + i * 1.7 + off) * 3;
      m.quad('alpha', [x - w / 2 + wob, L.y - 62, z0], [x + w / 2 + wob, L.y - 62, z0],
        [x + w / 2 - wob, L.y - 78, z1], [x - w / 2 - wob, L.y - 78, z1],
        i % 2 ? hex('#bfe6f7') : hex('#eaf6ff'), alpha);
    }
  }
  // Mist where it lands.
  const rng = makeRng(99);
  for (let i = 0; i < 26; i++) {
    const ph = (time * 0.35 + rng()) % 1;
    const x = L.x + (rng() - 0.5) * 130, y = L.y - 40 + rng() * 60;
    m.glowSprite(x, y, WATER_Z + 12 + ph * 55, 17 + ph * 26, C.foam, cam.right, cam.up, 0.24 * (1 - ph));
  }
  m.cylinder(L.x, L.y - 30, WATER_Z, WATER_Z + 3, 92, 12, C.foam, 0, 'alpha', 0.35);
}
function flags(m, time) {
  const castle = LANDMARKS.find((l) => l.id === 'castle');
  const z = groundHeight(castle.x, castle.y);
  for (const [tx, ty] of [[-105, -85], [105, -85], [-105, 75], [105, 75], [0, -30]]) {
    const topZ = z + (tx === 0 ? 196 : 204);
    m.cylinder(castle.x + tx, castle.y + ty, topZ - 26, topZ + 12, 1.8, 4, C.timber);
    const wave = Math.sin(time * 5 + tx) * 5;
    m.tri('opaque', [castle.x + tx, castle.y + ty, topZ + 12],
      [castle.x + tx + 34, castle.y + ty + wave, topZ + 4],
      [castle.x + tx, castle.y + ty, topZ - 4], C.gold);
  }
  // Market bunting between poles.
  const market = LANDMARKS.find((l) => l.id === 'market');
  const cols = [C.red, C.gold, C.teal, hex('#7a5fb0')];
  const poles = [[-120, -95], [0, -140], [120, -95], [135, 40], [60, 130], [-70, 130], [-135, 30]];
  const tops = poles.map(([dx, dy]) => {
    const x = market.x + dx, y = market.y + dy, zz = groundHeight(x, y);
    m.cylinder(x, y, zz, zz + 74, 2.6, 5, C.timber);
    return [x, y, zz + 74];
  });
  for (let i = 0; i < tops.length; i++) {
    const a = tops[i], b = tops[(i + 1) % tops.length];
    for (let s = 0; s < 7; s++) {
      const t0 = s / 7, t1 = (s + 1) / 7;
      const sag = (t) => -Math.sin(t * Math.PI) * 17;
      const p0 = [lerp(a[0], b[0], t0), lerp(a[1], b[1], t0), lerp(a[2], b[2], t0) + sag(t0)];
      const p1 = [lerp(a[0], b[0], t1), lerp(a[1], b[1], t1), lerp(a[2], b[2], t1) + sag(t1)];
      const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2 - 15];
      m.tri('opaque', p0, p1, mid, cols[(i + s) % 4]);
    }
  }
}

// --- sky, weather, magic --------------------------------------------------
function skyDome(m, cam, sky, time) {
  const R = 4300, cx = cam.target[0], cy = cam.target[1];
  const bands = 7;
  for (let j = 0; j < bands; j++) {
    const e0 = -0.06 + (j / bands) * 1.35, e1 = -0.06 + ((j + 1) / bands) * 1.35;
    const col = mix(sky.horizon, sky.top, Math.pow(j / bands, 0.72));
    const seg = 24;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const P = (a, e) => [cx + Math.cos(a) * Math.cos(e) * R, cy + Math.sin(a) * Math.cos(e) * R, Math.sin(e) * R - 120];
      m.quad('glow', P(a1, e0), P(a0, e0), P(a0, e1), P(a1, e1), col, 1);
    }
  }
  // Sun (or moon) disc with a soft halo, placed along the sun direction.
  const sp = sky.sunPos;
  if (sp[2] > -0.08) {
    const sx = cx + sp[0] * 3900, sy = cy + sp[1] * 3900, sz = Math.max(60, sp[2] * 3300);
    const col = sky.night > 0.6 ? hex('#e8eef7') : hex('#fff3c4');
    m.glowSprite(sx, sy, sz, 430, sky.sun, cam.right, cam.up, 0.42);
    m.glowSprite(sx, sy, sz, 165, col, cam.right, cam.up, 0.98);
  }
  if (sky.night > 0.25) {
    const rng = makeRng(1234);
    for (let i = 0; i < 340; i++) {
      const a = rng() * Math.PI * 2, e = 0.14 + rng() * 1.25;
      const x = cx + Math.cos(a) * Math.cos(e) * 4100;
      const y = cy + Math.sin(a) * Math.cos(e) * 4100;
      const z = Math.sin(e) * 4100 - 100;
      const tw = 0.55 + 0.45 * Math.sin(time * 2.4 + i * 1.7);
      m.billboard(x, y, z, 7 + rng() * 8, C.white, cam.right, cam.up, sky.night * tw * 0.9);
    }
  }
  // Drifting storybook clouds.
  const rng = makeRng(555);
  for (let i = 0; i < 15; i++) {
    const baseX = rng() * 3800 - 600, baseY = rng() * 3000 - 500;
    const x = ((baseX + time * 13) % 4000) - 700 + WORLD_W / 2 - 1300;
    const y = baseY, z = 560 + rng() * 260;
    const col = mix(C.white, sky.horizon, 0.35 + sky.night * 0.4);
    const s = 90 + rng() * 110;
    m.sphere(x, y, z, s, shade(col, 1 - sky.night * 0.55), 0.34, 'alpha', 0.88, 8, 4);
    m.sphere(x + s * 0.85, y + s * 0.2, z - 8, s * 0.66, shade(col, 1 - sky.night * 0.55), 0.36, 'alpha', 0.88, 7, 4);
    m.sphere(x - s * 0.8, y - s * 0.14, z - 12, s * 0.58, shade(col, 1 - sky.night * 0.55), 0.36, 'alpha', 0.85, 7, 4);
  }
  // Birds circling the shrine and the harbor.
  for (const [bx, by] of [[1320, 420], [2080, 1350], [620, 1050]]) {
    for (let i = 0; i < 5; i++) {
      const a = time * 0.22 + i * 1.26 + bx;
      const x = bx + Math.cos(a) * (150 + i * 26), y = by + Math.sin(a) * (150 + i * 26);
      const z = groundHeight(bx, by) + 250 + Math.sin(time * 0.8 + i) * 22;
      const flap = Math.sin(time * 9 + i * 2.1) * 9;
      const dir = a + Math.PI / 2;
      const px = Math.cos(dir), py = Math.sin(dir);
      m.tri('opaque', [x, y, z], [x - py * 17, y + px * 17, z + flap], [x - px * 9, y - py * 9, z], hex('#3a4258'));
      m.tri('opaque', [x, y, z], [x - px * 9, y - py * 9, z], [x + py * 17, y - px * 17, z + flap], hex('#3a4258'));
    }
  }
}
function shardMesh(m, s, time, cam) {
  const z = groundHeight(s.x, s.y);
  const hover = z + 62 + Math.sin(time * 2 + s.id * 1.3) * 9;
  m.crystal(s.x, s.y, hover, 17, 30, C.crystal, time * 1.4 + s.id);
  m.glowSprite(s.x, s.y, hover, 58, C.gold, cam.right, cam.up, 0.5 + 0.16 * Math.sin(time * 3 + s.id));
  // A pillar of light so shards can be spotted across the vale.
  for (const a of [0, Math.PI / 2]) {
    const dx = Math.cos(a + time * 0.4) * 8, dy = Math.sin(a + time * 0.4) * 8;
    m.quad('glow', [s.x - dx, s.y - dy, z + 4], [s.x + dx, s.y + dy, z + 4],
      [s.x + dx * 0.4, s.y + dy * 0.4, z + 260], [s.x - dx * 0.4, s.y - dy * 0.4, z + 260],
      C.gold, 0.09);
  }
  m.cylinder(s.x, s.y, z, z + 10, 26, 9, C.stoneDark);
  for (let i = 0; i < 6; i++) {
    const a = time * 1.8 + (i / 6) * Math.PI * 2 + s.id;
    m.billboard(s.x + Math.cos(a) * 34, s.y + Math.sin(a) * 34, hover + Math.sin(time * 3 + i) * 16,
      5, C.crystal, cam.right, cam.up, 0.85);
  }
}


// --- new wonders ----------------------------------------------------------
function skyRings(m, game, time, cam) {
  for (const r of game.world.rings || []) {
    if (r.taken) continue;
    if (dist(r.x, r.y, game.player.x, game.player.y) > 1500) continue;
    if (dist(r.x, r.y, cam.eye[0], cam.eye[1]) < 300) continue;
    const bob = Math.sin(time * 1.7 + r.id * 1.3) * 7;
    const yaw = time * 0.5 + r.id;
    const u = [Math.cos(yaw), Math.sin(yaw), 0];
    m.torus([r.x, r.y, r.z + bob], u, [0, 0, 1], 44, 5.5, C.gold, 'glow', 0.92, 26, 7);
    m.torus([r.x, r.y, r.z + bob], u, [0, 0, 1], 35, 2.2, hex('#fff3c4'), 'glow', 0.7, 26, 6);
    m.glowSprite(r.x, r.y, r.z + bob, 52, C.gold, cam.right, cam.up, 0.16);
    for (let i = 0; i < 4; i++) {
      const a = time * 2.2 + (i / 4) * Math.PI * 2 + r.id;
      m.billboard(r.x + Math.cos(a) * 52, r.y + Math.sin(a) * 52, r.z + bob + Math.sin(a * 2) * 12,
        5, C.crystal, cam.right, cam.up, 0.9);
    }
  }
}
function rainbow(m, game, time) {
  if (!game.rainbowUntil || game.time > game.rainbowUntil) return;
  const fade = Math.min(1, (game.rainbowUntil - game.time) / 4);
  const cols = ['#ff8f8f', '#ffb36b', '#ffe28a', '#9fe08a', '#7fc7e8', '#b79ced'];
  const cx = 1500, cy = 760;
  cols.forEach((col, band) => {
    const R = 980 - band * 34;
    const seg = 30;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI, a1 = ((i + 1) / seg) * Math.PI;
      const P = (a, r) => [cx + Math.cos(a) * r, cy + Math.sin(a) * 90, Math.sin(a) * r * 0.62 - 40];
      m.quad('glow', P(a0, R), P(a1, R), P(a1, R - 30), P(a0, R - 30), hex(col), 0.34 * fade);
    }
  });
  void time;
}
function shootingStars(m, game, time, cam) {
  const sky = skyAt(time);
  if (sky.night < 0.5) return;
  const cycle = Math.floor(time / 17);
  const ph = (time % 17) / 17;
  if (ph > 0.16) return;
  const rng = makeRng(cycle * 7919 + 13);
  const sx = cam.target[0] + (rng() - 0.5) * 2600;
  const sy = cam.target[1] - 1500 - rng() * 700;
  const sz = 1050 + rng() * 500;
  const t = ph / 0.16;
  const head = [sx + t * 720, sy + t * 260, sz - t * 330];
  for (let i = 0; i < 9; i++) {
    const f = i / 9;
    m.glowSprite(head[0] - f * 230, head[1] - f * 84, head[2] + f * 106,
      26 * (1 - f) + 5, hex('#fff3c4'), cam.right, cam.up, 0.85 * (1 - f) * Math.sin(t * Math.PI));
  }
}
function waterShimmer(m, game, time, cam) {
  // Sun glitter: drifting sparkle sprites on river and sea.
  const rng = makeRng(2468);
  const p = game.player;
  for (let i = 0; i < 90; i++) {
    const x = 120 + rng() * 2500, y = 120 + rng() * 1700;
    if (riverDistance(x, y) > 44 && x < 2180) continue;
    if (dist(x, y, p.x, p.y) > 1250) continue;
    const tw = 0.5 + 0.5 * Math.sin(time * 3.4 + i * 2.39);
    if (tw < 0.55) continue;
    m.glowSprite(x + Math.sin(time * 0.7 + i) * 9, y, WATER_Z + 3.5, 11 + tw * 13,
      hex('#dff6ff'), cam.right, [0, 0, 1], 0.34 * tw);
  }
  // Slow foam rings where the river meets the harbor.
  for (let i = 0; i < 5; i++) {
    const ph = (time * 0.16 + i / 5) % 1;
    m.torus([2160 + i * 46, 1490 + i * 22, WATER_Z + 2.5], [1, 0, 0], [0, 1, 0],
      16 + ph * 42, 1.8, C.foam, 'alpha', 0.4 * (1 - ph), 20, 5);
  }
}
function mushroomGlow(m, game, time, cam) {
  const sky = skyAt(time);
  const wet = game.wetUntil && game.time < game.wetUntil ? 1 : 0;
  const strength = Math.max(sky.night * 0.75, wet);
  if (strength < 0.12) return;
  const p = game.player;
  for (const mu of game.world.mushrooms || []) {
    if (dist(mu.x, mu.y, p.x, p.y) > 950) continue;
    const z = terrainHeight(mu.x, mu.y);
    const pulse = 0.75 + 0.25 * Math.sin(time * 2.6 + mu.x * 0.05);
    m.glowSprite(mu.x, mu.y, z + 13 * mu.s, 21 * mu.s,
      mu.hue > 0.5 ? hex('#7fd4c9') : hex('#b79ced'), cam.right, cam.up, 0.5 * strength * pulse);
  }
}
function fishingGear(m, game, time, cam) {
  const f = game.fishing;
  if (!f) return;
  const p = game.player;
  const z = groundHeight(p.x, p.y);
  const cs = Math.cos(p.heading), sn = Math.sin(p.heading);
  const hand = [p.x + cs * 16, p.y + sn * 16, z + 52];
  const tip = [p.x + cs * 74, p.y + sn * 74, z + 118 + Math.sin(time * 2.2) * 3];
  m.limb(hand, tip, 2.1, C.timber);
  const bobZ = WATER_Z + 5 + Math.sin(time * 3.1) * 2.4 - (f.biting ? 5 : 0);
  const bob = [f.x, f.y, bobZ];
  // Line as three sagging segments.
  let prev = tip;
  for (let i = 1; i <= 3; i++) {
    const t = i / 3;
    const pt = [
      tip[0] + (bob[0] - tip[0]) * t,
      tip[1] + (bob[1] - tip[1]) * t,
      tip[2] + (bob[2] - tip[2]) * t - Math.sin(t * Math.PI) * 17,
    ];
    m.limb(prev, pt, 0.75, hex('#f7f3e8'), 'alpha', 0.85);
    prev = pt;
  }
  m.sphere(bob[0], bob[1], bob[2], 6.5, C.red, 0.9, 'opaque', 1, 8, 6);
  m.sphere(bob[0], bob[1], bob[2] + 5, 4.4, C.white, 0.9, 'opaque', 1, 7, 4);
  const ph = (time * (f.biting ? 1.6 : 0.5)) % 1;
  m.torus([bob[0], bob[1], WATER_Z + 2.5], [1, 0, 0], [0, 1, 0], 10 + ph * 30, 1.6,
    C.foam, 'alpha', 0.55 * (1 - ph), 18, 5);
  if (f.biting) m.glowSprite(bob[0], bob[1], bob[2] + 18, 26, C.gold, cam.right, cam.up, 0.8);
}
function treasureSparkle(m, game, time, cam) {
  const tr = game.treasure;
  if (!tr) return;
  const z = groundHeight(tr.x, tr.y);
  m.sphere(tr.x, tr.y, z + 4, 17, hex('#a87a4c'), 0.42, 'opaque', 1, 9, 5);
  m.glowSprite(tr.x, tr.y, z + 26 + Math.sin(time * 4) * 5, 34, C.gold, cam.right, cam.up, 0.75);
  for (let i = 0; i < 5; i++) {
    const a = time * 3 + (i / 5) * Math.PI * 2;
    m.billboard(tr.x + Math.cos(a) * 24, tr.y + Math.sin(a) * 24, z + 20 + Math.sin(time * 5 + i) * 9,
      5, C.crystal, cam.right, cam.up, 0.95);
  }
}

export function buildDynamicScene(game, cam, lamps) {
  const m = new Mesh();
  const time = game.time;
  const sky = skyAt(time);
  skyDome(m, cam, sky, time);
  rainbow(m, game, time);
  shootingStars(m, game, time, cam);
  waterShimmer(m, game, time, cam);
  mushroomGlow(m, game, time, cam);
  skyRings(m, game, time, cam);
  treasureSparkle(m, game, time, cam);
  windmillBlades(m, time);
  lighthouseBeam(m, time, sky.night);
  waterfall(m, time, cam);
  flags(m, time);
  boat(m, 2380, 1560, -0.7 + Math.sin(time * 0.1) * 0.05, time, C.white);
  boat(m, 2260, 1300, 2.4, time + 3, hex('#f2d9a8'));
  boat(m, 2480, 1050, 1.2, time + 6, hex('#f7e8e8'));
  // Shrine heart crystal grows brighter with every shard home.
  {
    const L = LANDMARKS.find((l) => l.id === 'shrine');
    const z = groundHeight(L.x, L.y);
    const glow = 0.35 + game.shardsGot * 0.09 + (game.won ? 0.5 : 0);
    m.crystal(L.x, L.y, z + 92 + Math.sin(time * 1.6) * 7, 21 + game.shardsGot * 1.6, 40, C.crystal, time * 0.8);
    m.glowSprite(L.x, L.y, z + 94, 84 + game.shardsGot * 10, C.gold, cam.right, cam.up, Math.min(0.8, glow));
    if (game.won) {
      m.quad('glow', [L.x - 20, L.y, z + 60], [L.x + 20, L.y, z + 60], [L.x + 7, L.y, z + 720], [L.x - 7, L.y, z + 720], C.gold, 0.22);
    }
  }
  for (const s of game.world.shards) if (!s.taken) shardMesh(m, s, time, cam);
  for (const sh of game.world.sheep) sheep(m, sh, time);
  for (const sl of game.world.slimes) if (sl.hp > 0) slime(m, sl, time);
  const npcCols = [hex('#c94f6d'), hex('#3f7fbf'), hex('#7a9e43'), hex('#e8e3d5'), hex('#28418c')];
  game.world.npcs.forEach((npc, i) => {
    person(m, npc.x, npc.y, npc.heading ?? (npc.dir > 0 ? 0 : Math.PI), npcCols[i], time * 3 + npc.phase, { hair: hex('#4a3220') });
  });
  cartAndHorse(m, game, time);
  if (game.fox) foxMesh(m, game.fox, time);
  fishingGear(m, game, time, cam);
  if (!game.riding) {
    const p = game.player;
    person(m, p.x, p.y, p.heading ?? Math.PI / 2, C.teal, p.walkPhase,
      {
        hood: true, moving: game.moving, z: p.z, gliding: game.gliding,
        sword: p.swing > 0 ? 1 - p.swing / 0.22 : undefined, sheathed: p.swing <= 0,
      });
  }
  // Lamp glow at dusk and night.
  if (sky.night > 0.08) {
    for (const [x, y, z] of lamps) {
      m.glowSprite(x, y, z, 30, hex('#ffca7a'), cam.right, cam.up, 0.65 * sky.night);
      m.box(x, y, z - 5, z + 5, 4.6, 4.6, [hex('#ffd9a0'), hex('#ffd9a0')], 0, 'glow', 0.95);
    }
  }
  // Particles: bursts, petals, fireflies (positions carry their own z).
  for (const pt of game.particles) {
    const col = pt.rgb || hex('#ffd873');
    m.billboard(pt.x, pt.y, pt.z ?? groundHeight(pt.x, pt.y) + 34, pt.r * 1.7, col, cam.right, cam.up,
      clamp(pt.life, 0, 1) * 0.9);
  }
  if (game.rain) {
    const rng = makeRng(Math.floor(time * 14));
    const p = game.player;
    for (let i = 0; i < 260; i++) {
      const x = p.x + (rng() - 0.5) * 900, y = p.y + (rng() - 0.5) * 900;
      const z = groundHeight(p.x, p.y) + rng() * 320;
      m.quad('alpha', [x, y, z], [x + 2.2, y, z], [x + 7, y, z + 30], [x + 4.8, y, z + 30], hex('#bcd9ee'), 0.4);
    }
  }
  return { mesh: m, sky };
}
export { dist };
