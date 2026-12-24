// Aurelia Vale: a hand-shaped open world. Terrain is generated from a
// seed, then carved by authored landmarks, a river, a lake and roads so
// every screenshot shows a route worth following.
export const WORLD_W = 2600;
export const WORLD_H = 1900;
export const TILE = 50;

export function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

export const LANDMARKS = [
  { id: 'village', name: 'Emberbrook Village', x: 620, y: 1180, kind: 'village' },
  { id: 'lighthouse', name: 'Gullspire Lighthouse', x: 2260, y: 420, kind: 'lighthouse' },
  { id: 'castle', name: 'Castle Veyra', x: 1780, y: 300, kind: 'castle' },
  { id: 'windmill', name: 'Old Barley Windmill', x: 980, y: 760, kind: 'windmill' },
  { id: 'shrine', name: 'Shrine of the Dawn', x: 1320, y: 420, kind: 'shrine' },
  { id: 'stones', name: 'The Listening Stones', x: 420, y: 420, kind: 'stones' },
  { id: 'harbor', name: 'Saltmere Harbor', x: 2080, y: 1420, kind: 'harbor' },
  { id: 'falls', name: 'Veilwater Falls', x: 300, y: 1500, kind: 'falls' },
  { id: 'market', name: 'Crossroads Market', x: 1280, y: 1080, kind: 'market' },
];

// The golden route: village -> market -> windmill -> shrine -> castle ->
// lighthouse, with a southern branch to the harbor.
export const ROADS = [
  [[620, 1180], [900, 1120], [1280, 1080], [1180, 880], [980, 760], [1120, 560], [1320, 420], [1560, 340], [1780, 300], [2020, 340], [2260, 420]],
  [[1280, 1080], [1520, 1220], [1800, 1340], [2080, 1420]],
  [[620, 1180], [480, 900], [420, 620], [420, 420]],
  [[620, 1180], [460, 1360], [300, 1500]],
];

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy), 0, 1);
  return dist(px, py, ax + dx * t, ay + dy * t);
}
export function roadDistance(x, y) {
  let best = 1e9;
  for (const road of ROADS) {
    for (let i = 0; i < road.length - 1; i++) {
      best = Math.min(best, distToSegment(x, y, road[i][0], road[i][1], road[i + 1][0], road[i + 1][1]));
    }
  }
  return best;
}
// River flowing from the falls, under the market bridge, to the harbor.
export const RIVER = [[300, 1500], [620, 1420], [980, 1300], [1280, 1180], [1560, 1280], [1840, 1400], [2140, 1500], [2460, 1600]];
export function riverDistance(x, y) {
  let best = 1e9;
  for (let i = 0; i < RIVER.length - 1; i++) {
    best = Math.min(best, distToSegment(x, y, RIVER[i][0], RIVER[i][1], RIVER[i + 1][0], RIVER[i + 1][1]));
  }
  return best;
}

export function elevation(x, y) {
  // Smooth value-noise hills, higher in the north-west, sea to the east.
  const n = Math.sin(x * 0.0016 + 1.7) * Math.cos(y * 0.0021 - 0.6)
    + 0.55 * Math.sin(x * 0.0042 - y * 0.0031)
    + 0.3 * Math.cos((x + y) * 0.006);
  const east = clamp((x - 2050) / 550, 0, 1) * -1.5;
  const north = clamp((520 - y) / 520, 0, 1) * 0.75;
  return n * 0.55 + east + north;
}

export function buildWorld() {
  const rng = makeRng(20261224);
  const tiles = [];
  const cols = Math.ceil(WORLD_W / TILE), rows = Math.ceil(WORLD_H / TILE);
  for (let ty = 0; ty < rows; ty++) {
    for (let tx = 0; tx < cols; tx++) {
      const x = tx * TILE + TILE / 2, y = ty * TILE + TILE / 2;
      const e = elevation(x, y);
      const rd = roadDistance(x, y), rv = riverDistance(x, y);
      let kind = 'grass';
      if (e < -0.95 || rv < 34) kind = 'water';
      else if (e < -0.72 || rv < 52) kind = 'sand';
      else if (e > 0.95) kind = 'rock';
      else if (e > 0.62) kind = 'hill';
      else if (e < -0.25) kind = 'meadow';
      if (rd < 30 && kind !== 'water') kind = 'road';
      if (rd < 30 && rv < 60) kind = 'bridge';
      tiles.push({ tx, ty, x, y, e, kind, v: rng() });
    }
  }
  const tileAt = (x, y) => {
    const tx = clamp(Math.floor(x / TILE), 0, cols - 1);
    const ty = clamp(Math.floor(y / TILE), 0, rows - 1);
    return tiles[ty * cols + tx];
  };
  const trees = [], rocks = [], flowers = [], houses = [];
  for (let i = 0; i < 2600 && trees.length < 435; i++) {
    const x = 60 + rng() * (WORLD_W - 120), y = 60 + rng() * (WORLD_H - 120);
    const t = tileAt(x, y);
    if (!['grass', 'meadow', 'hill'].includes(t.kind)) continue;
    if (roadDistance(x, y) < 108) continue;
    if (LANDMARKS.some((l) => dist(x, y, l.x, l.y) < 245)) continue;
    const forest = Math.sin(x * 0.0011) + Math.cos(y * 0.0013) > 0.15;
    if (!forest && rng() > 0.3) continue;
    trees.push({ x, y, s: 0.75 + rng() * 0.7, hue: rng(), pine: t.e > 0.35 || rng() > 0.72 });
  }
  for (let i = 0; i < 500 && rocks.length < 130; i++) {
    const x = 50 + rng() * (WORLD_W - 100), y = 50 + rng() * (WORLD_H - 100);
    const t = tileAt(x, y);
    if (t.kind === 'water' || roadDistance(x, y) < 55) continue;
    rocks.push({ x, y, s: 0.5 + rng() * 1.1, v: rng() });
  }
  for (let i = 0; i < 900; i++) {
    const x = 40 + rng() * (WORLD_W - 80), y = 40 + rng() * (WORLD_H - 80);
    const t = tileAt(x, y);
    if (t.kind !== 'meadow' && t.kind !== 'grass') continue;
    flowers.push({ x, y, c: Math.floor(rng() * 4), v: rng() });
  }
  // Emberbrook: a ring of cottages around a well and a notice board.
  const village = LANDMARKS[0];
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    houses.push({
      x: village.x + Math.cos(a) * (150 + (i % 3) * 55),
      y: village.y + Math.sin(a) * (115 + (i % 2) * 45),
      w: 74 + (i % 3) * 14, roof: i % 3, v: rng(),
    });
  }
  houses.push({ x: 1210, y: 1010, w: 92, roof: 1, v: 0.4 }, { x: 1370, y: 1150, w: 84, roof: 2, v: 0.7 });
  houses.push({ x: 2010, y: 1330, w: 88, roof: 0, v: 0.2 }, { x: 2160, y: 1520, w: 80, roof: 1, v: 0.9 });

  const shards = [
    { x: 420, y: 360, name: 'Listening Stones' }, { x: 980, y: 690, name: 'Windmill' },
    { x: 300, y: 1430, name: 'Veilwater Falls' }, { x: 1780, y: 230, name: 'Castle Veyra' },
    { x: 2260, y: 350, name: 'Gullspire' }, { x: 2080, y: 1350, name: 'Saltmere' },
    { x: 1280, y: 1010, name: 'Crossroads' }, { x: 760, y: 520, name: 'Pine Hollow' },
  ].map((s, i) => ({ ...s, id: i, taken: false }));

  const npcs = [
    { name: 'Mira', role: 'Herbalist', x: 660, y: 1130, color: '#c94f6d', line: 'The dawn shards hum when a storm is coming. Eight of them, scattered wide.' },
    { name: 'Tobias', role: 'Ferryman', x: 2040, y: 1390, color: '#3f7fbf', line: 'Roads are honest. Rivers are faster, if you can swim.' },
    { name: 'Old Fen', role: 'Shepherd', x: 1240, y: 1040, color: '#7a9e43', line: 'Take the cart, friend. The vale is kinder at a trot.' },
    { name: 'Sister Wren', role: 'Shrine keeper', x: 1330, y: 460, color: '#e8e3d5', line: 'Bring the shards home and the shrine will remember the sun.' },
    { name: 'Captain Rho', role: 'Harbor master', x: 2120, y: 1460, color: '#28418c', line: 'Gullspire light has guided my ships for forty years.' },
  ].map((n, i) => ({ ...n, id: i, homeX: n.x, homeY: n.y, phase: rng() * 6.28, dir: 1 }));

  const slimes = [];
  for (let i = 0; i < 14; i++) {
    const spots = [[820, 900], [1500, 700], [600, 700], [1900, 900], [1100, 1400], [2300, 900], [400, 1000]];
    const [sx, sy] = spots[i % spots.length];
    slimes.push({ x: sx + rng() * 160 - 80, y: sy + rng() * 160 - 80, hp: 3, phase: rng() * 6.28, hurt: 0 });
  }
  const sheep = [];
  for (let i = 0; i < 10; i++) sheep.push({ x: 1080 + rng() * 420, y: 880 + rng() * 260, phase: rng() * 6.28 });
  // Sky rings for the glider: golden hoops strung between the high
  // places, so a leap from the lighthouse becomes a flight home.
  const rings = [
    [2140, 470, 300], [1960, 560, 285], [1780, 430, 320], [1580, 380, 300],
    [1400, 470, 285], [1220, 620, 270], [1050, 760, 255], [880, 920, 240],
    [760, 1080, 225], [1980, 760, 260], [2050, 1050, 240], [2050, 1300, 225],
  ].map(([x, y, z], i) => ({ id: i, x, y, z, taken: false }));
  // Glow mushrooms in the damp hollows; they light up after rain.
  const mushrooms = [];
  for (let i = 0; i < 900 && mushrooms.length < 90; i++) {
    const x = 70 + rng() * (WORLD_W - 140), y = 70 + rng() * (WORLD_H - 140);
    const t = tileAt(x, y);
    if (!['grass', 'meadow', 'hill'].includes(t.kind) || roadDistance(x, y) < 58) continue;
    mushrooms.push({ x, y, s: 0.7 + rng() * 0.9, hue: rng() });
  }
  return { tiles, cols, rows, tileAt, trees, rocks, flowers, houses, shards, npcs, slimes, sheep, rings, mushrooms };
}

// --- 3D ground -----------------------------------------------------------
// The vale is a heightfield: elevation() becomes real hills, the river is
// carved into a channel, roads and landmark terraces are flattened so
// buildings and the cart sit level.
export const WATER_Z = -15;
const landmarkBase = LANDMARKS.map((l) => ({ ...l, z: 30 + elevation(l.x, l.y) * 42 }));
export function groundHeight(x, y) { return heightAt(x, y, true); }
// Terrain mesh height: same land, but the river stays carved under roads
// so bridges actually span water.
export function terrainHeight(x, y) { return heightAt(x, y, false); }
function heightAt(x, y, forActor) {
  let z = 30 + elevation(x, y) * 42;
  // Gentle extra relief so slopes catch the light.
  z += Math.sin(x * 0.011) * Math.cos(y * 0.009) * 3.2;
  const rd = roadDistance(x, y);
  if (forActor && rd < 60) { // roads hug a smoothed version of the hill
    const smooth = 30 + elevation(Math.round(x / 160) * 160, Math.round(y / 160) * 160) * 42;
    const t = clamp(rd / 60, 0, 1);
    z = smooth + (z - smooth) * t;
  }
  for (const l of landmarkBase) {
    const d = dist(x, y, l.x, l.y);
    if (d < 150) {
      const t = clamp((d - 65) / 85, 0, 1);
      z = l.z + (z - l.z) * (t * t * (3 - 2 * t));
    }
  }
  const rv = riverDistance(x, y);
  if (rv < 95 && !(forActor && roadDistance(x, y) < 36)) { // actors cross on bridges // carve the river channel below water level
    const t = clamp(rv / 95, 0, 1);
    z = -26 + (z + 26) * (t * t * (3 - 2 * t));
  }
  return z;
}
export function landmarkZ(id) {
  const l = landmarkBase.find((m) => m.id === id);
  return l ? l.z : 0;
}
