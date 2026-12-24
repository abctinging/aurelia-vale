// Headless logic tests: movement, camera-relative input, cart, combat,
// shard quest, win state, and that the 3D scene builders produce sane
// triangle counts at day and night. Run: node tools/test.mjs
import assert from 'node:assert';
import { createGame } from '../game/src/main.js';
import { skyAt } from '../game/src/scene.js';

const fakeCanvas = { width: 1280, height: 720, getContext: () => null };
const game = createGame(fakeCanvas, {});
assert.equal(game.state, 'title');
game.begin();
assert.equal(game.state, 'play');

// Camera-relative movement: facing north, W moves north (y decreases).
game.camYaw = -Math.PI / 2;
game.keys.add('w');
const y0 = game.player.y;
for (let i = 0; i < 60; i++) game.step(1 / 60);
game.keys.delete('w');
assert.ok(game.player.y < y0 - 120, 'player moved north: ' + (y0 - game.player.y));

// Joystick input moves the player too.
game.joy.active = true; game.joy.x = 1; game.joy.y = 0;
const x0 = game.player.x;
for (let i = 0; i < 30; i++) game.step(1 / 60);
game.joy.active = false;
assert.ok(Math.abs(game.player.x - x0) > 30, 'joystick moved player');

// Cart: walk to it, mount, ride faster than walking, dismount.
game.player.x = game.cart.x - 40; game.player.y = game.cart.y;
game.interact();
assert.equal(game.riding, true);
game.camYaw = 0; game.keys.add('w');
const cx0 = game.player.x;
for (let i = 0; i < 60; i++) game.step(1 / 60);
game.keys.delete('w');
assert.ok(game.player.x - cx0 > 200, 'cart rode east: ' + (game.player.x - cx0));
game.interact();
assert.equal(game.riding, false);

// Sword kills a slime in three swings.
const sl = game.world.slimes[0];
sl.x = game.player.x + 40; sl.y = game.player.y; sl.hp = 3;
for (let i = 0; i < 3; i++) {
  game.player.swing = 0;
  sl.x = game.player.x + 40; sl.y = game.player.y;
  game.swingSword();
}
assert.equal(sl.hp, 0);

// Jump and glide: airborne, glider opens, forward flight, soft landing.
game.player.x = 980; game.player.y = 760; game.player.heading = -Math.PI / 2;
game.camYaw = -Math.PI / 2;
game.jumpGlide();
assert.equal(game.player.airborne, true);
game.keys.add('f');
for (let i = 0; i < 50; i++) game.step(1 / 60);
assert.equal(game.gliding, true, 'glider opened');
const gy = game.player.y;
for (let i = 0; i < 60; i++) game.step(1 / 60);
assert.ok(game.player.y < gy - 150, 'glided forward: ' + (gy - game.player.y));
game.keys.delete('f');
for (let i = 0; i < 600 && game.player.airborne; i++) game.step(1 / 60);
assert.equal(game.player.airborne, false, 'landed');

// Sky ring collection while airborne.
{
  const ring = game.world.rings[0];
  game.player.x = ring.x; game.player.y = ring.y;
  game.player.z = ring.z - 62; game.player.airborne = true; game.player.vz = 0;
  game.gliding = true; game.glideHeld = true;
  const before = game.ringsGot;
  game.step(1 / 60);
  assert.equal(game.ringsGot, before + 1, 'ring collected');
  game.glideHeld = false; game.gliding = false; game.player.airborne = false;
}

// Fox follows the player.
game.player.x = 700; game.player.y = 1100; game.player.heading = 0;
game.fox.x = 500; game.fox.y = 1100;
for (let i = 0; i < 240; i++) game.step(1 / 60);
assert.ok(Math.hypot(game.fox.x - game.player.x, game.fox.y - game.player.y) < 220,
  'fox followed: ' + Math.hypot(game.fox.x - game.player.x, game.fox.y - game.player.y));

// Fox treasure: dig spot appears, collecting grants stardust.
game.treasure = { x: game.player.x + 30, y: game.player.y };
game.fox.digging = true;
const dust0 = game.stardust;
game.interact();
assert.ok(game.stardust > dust0, 'stardust gained');
assert.equal(game.treasure, null);

// Fishing: cast near water, bite, strike, catch.
game.player.x = 2050; game.player.y = 1380; game.player.heading = 0.6;
game.startFishing();
assert.ok(game.fishing, 'cast');
game.fishing.biting = true; game.fishing.biteUntil = game.time + 1;
const fish0 = game.fishGot;
game.strikeFish();
assert.equal(game.fishGot, fish0 + 1, 'fish caught');
assert.equal(game.fishing, null);

// Weather cycle: rain ends into a rainbow with glowing mushrooms.
game.weather = 'rain'; game.rain = true; game.weatherUntil = game.time - 1;
game.step(1 / 60);
assert.equal(game.weather, 'rainbow');
assert.equal(game.rain, false);
assert.ok(game.rainbowUntil > game.time && game.wetUntil > game.time);
assert.ok(game.achievements.includes('rainbow'));

// Collect all eight shards, return to the shrine, win.
for (const s of game.world.shards) {
  game.player.x = s.x; game.player.y = s.y;
  game.step(1 / 60);
}
assert.equal(game.shardsGot, 8);
game.player.x = 1320; game.player.y = 470;
game.step(1 / 60);
assert.equal(game.won, true);

// Scene builders: static world is substantial, dynamic frame is sane,
// night sky is darker than noon.
const frame = game.render();
const counts = frame.staticMesh.counts();
assert.ok(counts.opaque > 40000, 'static tris ' + counts.opaque);
const dyn = frame.dynamicMesh.counts();
assert.ok(dyn.opaque > 500 && dyn.glow > 200, 'dynamic tris ' + JSON.stringify(dyn));
assert.ok(skyAt(214).night > 0.9 && skyAt(100).night < 0.05);
assert.ok(skyAt(214).ambient < skyAt(100).ambient);
console.log('all tests passed', { static: counts, dynamic: dyn });
