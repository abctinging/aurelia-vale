// Aurelia Vale - an open world in the browser. Cross the vale on foot or
// by horse cart, follow the golden route between nine landmarks, talk to
// its people, fight slimes, and recover the eight Dawn Shards.
import { buildWorld, WORLD_W, WORLD_H, LANDMARKS, dist, roadDistance } from './world.js';
import { drawWorld, drawMinimap, drawHud, drawRain } from './render.js';

export function createGame(canvas, options = {}) {
  const ctx = canvas.getContext('2d');
  const world = buildWorld();
  const game = {
    world, time: options.time ?? 40, shardsGot: 0, won: false, riding: false,
    bigMap: false, rain: false, message: '', messageUntil: 0, dialog: null,
    particles: [],
    player: { x: 620, y: 1245, hp: 5, stamina: 1, facing: 1, walkPhase: 0, swing: 0, hurtCd: 0 },
    cart: { x: 716, y: 1216, dir: 1 },
    keys: new Set(),
  };
  const shrine = LANDMARKS.find((l) => l.id === 'shrine');
  function updateObjective() {
    if (game.won) { game.objective = null; return; }
    if (game.shardsGot >= 8) { game.objective = { x: shrine.x, y: shrine.y, name: 'Shrine of the Dawn' }; return; }
    let best = null, bestD = 1e9;
    for (const s of world.shards) {
      if (s.taken) continue;
      const d = dist(game.player.x, game.player.y, s.x, s.y);
      if (d < bestD) { bestD = d; best = s; }
    }
    game.objective = best;
  }
  function say(text, seconds = 3.5) {
    game.message = text; game.messageUntil = game.time + seconds;
  }
  function burst(x, y, color, n = 16) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.2832, sp = 30 + Math.random() * 90;
      game.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, r: 2 + Math.random() * 3, color, life: 0.9 });
    }
  }
  function passable(x, y) {
    if (x < 36 || y < 36 || x > WORLD_W - 36 || y > WORLD_H - 36) return false;
    const t = world.tileAt(x, y);
    return t.kind !== 'water' && t.kind !== 'rock';
  }
  function moveActor(actor, dx, dy) {
    if (passable(actor.x + dx, actor.y)) actor.x += dx;
    if (passable(actor.x, actor.y + dy)) actor.y += dy;
  }

  function interact() {
    const p = game.player;
    if (game.riding) {
      game.riding = false;
      p.x = game.cart.x - 56; p.y = game.cart.y + 30;
      say('YOU STEP DOWN FROM THE CART');
      return;
    }
    if (dist(p.x, p.y, game.cart.x, game.cart.y) < 110) {
      game.riding = true; game.dialog = null;
      say('RIDING THE CART - E TO DISMOUNT');
      return;
    }
    for (const npc of world.npcs) {
      if (dist(p.x, p.y, npc.x, npc.y) < 92) {
        game.dialog = npc; npc.dir = p.x >= npc.x ? 1 : -1;
        return;
      }
    }
    game.dialog = null;
  }
  function swingSword() {
    const p = game.player;
    if (p.swing > 0 || game.riding) return;
    p.swing = 0.22;
    for (const sl of world.slimes) {
      if (sl.hp > 0 && dist(p.x, p.y, sl.x, sl.y) < 96) {
        sl.hp -= 1; sl.hurt = 0.35;
        sl.x += (sl.x - p.x) * 0.35; sl.y += (sl.y - p.y) * 0.35;
        burst(sl.x, sl.y - 20, '#a8e063', 10);
        if (sl.hp <= 0) { burst(sl.x, sl.y - 16, '#ffd873', 22); say('SLIME DISPERSED'); }
      }
    }
  }

  function step(dt) {
    game.time += dt;
    const p = game.player, k = game.keys;
    let dx = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
    let dy = (k.has('s') || k.has('arrowdown') ? 1 : 0) - (k.has('w') || k.has('arrowup') ? 1 : 0);
    const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    const sprinting = k.has('shift') && p.stamina > 0.02 && (dx || dy);
    p.stamina = Math.max(0, Math.min(1, p.stamina + (sprinting ? -dt * 0.32 : dt * 0.16)));
    let speed = game.riding ? 330 : sprinting ? 300 : 185;
    if (game.riding && roadDistance(p.x, p.y) > 46) speed = 205; // carts love roads
    if (dx || dy) {
      p.facing = dx < 0 ? -1 : dx > 0 ? 1 : p.facing;
      p.walkPhase += dt * (game.riding ? 4 : 11);
      moveActor(p, dx * speed * dt, dy * speed * dt);
      game.dialog = null;
    }
    if (game.riding) {
      game.cart.x = p.x; game.cart.y = p.y + 6;
      game.cart.dir = p.facing;
      if ((dx || dy) && Math.random() < dt * 7) burst(p.x - dx * 40, p.y + 8, 'rgba(220,200,160,0.8)', 2);
    }
    p.swing = Math.max(0, p.swing - dt);
    p.hurtCd = Math.max(0, p.hurtCd - dt);
    // Shards
    for (const s of world.shards) {
      if (!s.taken && dist(p.x, p.y, s.x, s.y) < 58) {
        s.taken = true; game.shardsGot += 1;
        burst(s.x, s.y - 34, '#ffd873', 30);
        say('DAWN SHARD ' + game.shardsGot + ' OF 8 - ' + s.name.toUpperCase(), 4);
        updateObjective();
      }
    }
    if (!game.won && game.shardsGot >= 8 && dist(p.x, p.y, shrine.x, shrine.y) < 110) {
      game.won = true; updateObjective();
      burst(shrine.x, shrine.y - 90, '#ffe9b8', 70);
      say('DAWN RESTORED', 6);
    }
    // NPCs amble around their homes; sheep graze; slimes hunt.
    for (const npc of world.npcs) {
      npc.x = npc.homeX + Math.sin(game.time * 0.24 + npc.phase) * 46;
      npc.y = npc.homeY + Math.cos(game.time * 0.19 + npc.phase) * 26;
      npc.dir = Math.cos(game.time * 0.24 + npc.phase) >= 0 ? 1 : -1;
    }
    for (const sh of world.sheep) {
      sh.x += Math.sin(game.time * 0.3 + sh.phase) * dt * 14;
      sh.y += Math.cos(game.time * 0.23 + sh.phase) * dt * 9;
    }
    for (const sl of world.slimes) {
      if (sl.hp <= 0) continue;
      sl.hurt = Math.max(0, sl.hurt - dt);
      const d = dist(p.x, p.y, sl.x, sl.y);
      if (d < 300 && d > 44) moveActor(sl, (p.x - sl.x) / d * 62 * dt, (p.y - sl.y) / d * 62 * dt);
      if (d < 48 && p.hurtCd <= 0 && !game.riding) {
        p.hp -= 1; p.hurtCd = 1.1;
        burst(p.x, p.y - 40, '#e4576b', 12);
        say(p.hp > 0 ? 'A SLIME BUMPS YOU' : 'YOU WAKE IN EMBERBROOK');
        if (p.hp <= 0) { p.hp = 5; p.x = 620; p.y = 1245; }
      }
    }
    for (const pt of game.particles) {
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 130 * dt; pt.life -= dt;
    }
    game.particles = game.particles.filter((pt) => pt.life > 0);
    // Ambient petals by day, fireflies by night
    if (Math.random() < dt * 5) {
      game.particles.push({
        x: p.x + (Math.random() - 0.5) * 900, y: p.y + (Math.random() - 0.5) * 600,
        vx: 12, vy: 8, r: 2.4, color: 'rgba(255,240,180,0.85)', life: 2.4,
      });
    }
    if (game.message && game.time > game.messageUntil) game.message = '';
  }

  function render() {
    const view = { w: canvas.width, h: canvas.height };
    const cam = {
      x: Math.max(0, Math.min(WORLD_W - view.w, game.player.x - view.w / 2)),
      y: Math.max(0, Math.min(WORLD_H - view.h, game.player.y - view.h / 2)),
    };
    drawWorld(ctx, game, cam, view);
    if (game.rain) drawRain(ctx, game, view);
    drawMinimap(ctx, game, view);
    drawHud(ctx, game, view);
  }

  // Deterministic showcase scenes (?shot=1..4), also used for screenshots.
  const shot = options.shot || 0;
  if (shot === 1) { game.player.x = 700; game.player.y = 1210; game.time = 42; say('EMBERBROOK VILLAGE', 99); }
  if (shot === 2) { game.player.x = 1180; game.player.y = 1090; game.riding = true; game.cart.x = 1180; game.cart.y = 1096; game.time = 66; game.shardsGot = 3; world.shards[0].taken = world.shards[1].taken = world.shards[2].taken = true; say('THE GOLDEN ROUTE', 99); }
  if (shot === 3) { game.player.x = 1330; game.player.y = 520; game.time = 96; game.shardsGot = 6; say('SHRINE OF THE DAWN', 99); }
  if (shot === 4) { game.player.x = 2140; game.player.y = 1320; game.time = 214; game.shardsGot = 7; say('SALTMERE BY NIGHT', 99); }
  updateObjective();

  game.step = step; game.render = render; game.interact = interact; game.swingSword = swingSword; game.say = say;
  return game;
}

if (typeof document !== 'undefined') {
  const canvas = document.getElementById('game');
  const params = new URLSearchParams(location.search);
  const game = createGame(canvas, { shot: Number(params.get('shot') || 0) });
  function resize() {
    canvas.width = Math.min(1600, innerWidth);
    canvas.height = Math.min(1000, innerHeight);
  }
  addEventListener('resize', resize); resize();
  let audio = null;
  function chime(freq) {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      const osc = audio.createOscillator(), gain = audio.createGain();
      osc.frequency.value = freq; osc.type = 'sine';
      gain.gain.setValueAtTime(0.08, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.5);
      osc.connect(gain).connect(audio.destination); osc.start(); osc.stop(audio.currentTime + 0.5);
    } catch (e) { /* sound is optional */ }
  }
  addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
    game.keys.add(key === ' ' ? 'space' : key);
    if (key === 'e') { game.interact(); chime(523); }
    if (key === ' ') { game.swingSword(); chime(220); }
    if (key === 'm') game.bigMap = !game.bigMap;
    if (key === 'n') game.time = (Math.floor(game.time / 240) * 240) + (game.time % 240 > 150 ? 40 : 214);
    if (key === 'r') game.rain = !game.rain;
  });
  addEventListener('keyup', (e) => game.keys.delete(e.key.toLowerCase() === ' ' ? 'space' : e.key.toLowerCase()));
  canvas.addEventListener('pointerdown', () => { game.swingSword(); chime(220); });
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    game.step(dt); game.render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
