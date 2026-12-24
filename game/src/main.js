// Aurelia Vale - The Dawn Shards. A 3D open world in the browser: cross
// the vale on foot or by horse cart, follow the golden route between nine
// landmarks, talk to its people, fight slimes, and recover the eight Dawn
// Shards for the Shrine of the Dawn. Hand-written WebGL, zero dependencies.
import { buildWorld, WORLD_W, WORLD_H, LANDMARKS, dist, roadDistance, riverDistance, groundHeight } from './world.js';
import { ValeMusic } from './audio.js';
import { buildStaticScene, buildDynamicScene, skyAt } from './scene.js';
import { Renderer, lookAt } from './gl.js';
import { drawHud } from './hud.js';
import { hex } from './mesh.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function angleLerp(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function createGame(glCanvas, options = {}) {
  const world = buildWorld();
  const { mesh: staticMesh, lamps } = buildStaticScene(world);
  const renderer = options.renderer || new Renderer(glCanvas);
  const hudCanvas = options.hudCanvas || null;
  const hudCtx = hudCanvas ? hudCanvas.getContext('2d') : null;
  const game = {
    world, time: options.time ?? 42, startedAt: 0, state: 'title',
    shardsGot: 0, won: false, riding: false, moving: false,
    bigMap: false, rain: false, message: '', messageUntil: 0, dialog: null,
    location: '', locationUntil: 0, lastLocation: '',
    particles: [], keys: new Set(), joy: { x: 0, y: 0, active: false },
    camYaw: -Math.PI / 2, camPitch: 0.42, camDist: 425,
    gliding: false, glideHeld: false, ringsGot: 0, fishGot: 0, stardust: 0, achievements: [],
    achievementText: '', achievementUntil: 0,
    weather: 'clear', weatherUntil: 95, rainbowUntil: 0, wetUntil: 0,
    fishing: null, treasure: null, treasureTimer: 38,
    fox: { x: 566, y: 1305, heading: -Math.PI / 2, hopping: false, digging: false },
    player: {
      x: 620, y: 1265, z: groundHeight(620, 1265), vz: 0, airborne: false,
      hp: 5, stamina: 1, heading: -Math.PI / 2, walkPhase: 0, swing: 0, hurtCd: 0,
    },
    cart: { x: 716, y: 1230, heading: -Math.PI / 2 },
    objective: null,
  };
  const shrine = LANDMARKS.find((l) => l.id === 'shrine');
  function updateObjective() {
    if (game.won) { game.objective = null; return; }
    if (game.shardsGot >= 8) { game.objective = { x: shrine.x, y: shrine.y, name: 'SHRINE OF THE DAWN' }; return; }
    let best = null, bestD = 1e9;
    for (const s of world.shards) {
      if (s.taken) continue;
      const d = dist(game.player.x, game.player.y, s.x, s.y);
      if (d < bestD) { bestD = d; best = s; }
    }
    game.objective = best ? { x: best.x, y: best.y, name: 'DAWN SHARD - ' + best.name.toUpperCase() } : null;
  }
  function say(text, seconds = 3.5) {
    game.message = text; game.messageUntil = game.time + seconds;
  }
  function achieve(id, label) {
    if (game.achievements.includes(id)) return;
    game.achievements.push(id);
    game.achievementText = 'ACHIEVEMENT - ' + label;
    game.achievementUntil = game.time + 4;
  }
  function burst(x, y, z, color, n = 16, spread = 95) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.2832, sp = 25 + Math.random() * spread;
      game.particles.push({
        x, y, z, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        vz: 55 + Math.random() * 95, r: 2.2 + Math.random() * 3,
        rgb: hex(color), life: 0.9 + Math.random() * 0.5,
      });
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
  function begin() {
    if (game.state !== 'title') return;
    game.state = 'play';
    game.startedAt = game.time;
    game.camYaw = game.player.heading;
    say('FIND THE EIGHT DAWN SHARDS - MISO THE FOX FOLLOWS YOU', 4.5);
  }
  function nearWater() {
    const p = game.player;
    return riverDistance(p.x, p.y) < 118 || p.x > 2050;
  }
  function interact() {
    if (game.state === 'title') { begin(); return; }
    const p = game.player;
    if (game.fishing) { strikeFish(); return; }
    if (game.treasure && dist(p.x, p.y, game.treasure.x, game.treasure.y) < 95) {
      const gain = 3 + Math.floor(Math.random() * 4);
      game.stardust += gain;
      burst(game.treasure.x, game.treasure.y, groundHeight(game.treasure.x, game.treasure.y) + 34, '#ffd873', 34, 130);
      game.treasure = null;
      game.fox.digging = false;
      say('MISO FOUND ' + gain + ' STARDUST');
      achieve('treasure', 'FOX TREASURE');
      return;
    }
    if (game.riding) {
      game.riding = false;
      p.x = game.cart.x - 52; p.y = game.cart.y + 34;
      say('YOU STEP DOWN FROM THE CART');
      return;
    }
    if (dist(p.x, p.y, game.cart.x, game.cart.y) < 125) {
      game.riding = true; game.dialog = null;
      p.x = game.cart.x; p.y = game.cart.y;
      say('RIDING THE CART - E TO DISMOUNT');
      return;
    }
    // Miso the fox trots after you and digs where stardust sleeps.
    {
      const fox = game.fox;
      const back = game.riding ? 150 : 86;
      const tx = p.x - Math.cos(p.heading) * back + Math.sin(p.heading) * 42;
      const ty = p.y - Math.sin(p.heading) * back - Math.cos(p.heading) * 42;
      const d = dist(fox.x, fox.y, tx, ty);
      fox.hopping = d > 150 || game.gliding;
      if (d > 26 && !fox.digging) {
        const sp = Math.min(d * 2.6, fox.hopping ? 430 : 275);
        fox.heading = angleLerp(fox.heading, Math.atan2(ty - fox.y, tx - fox.x), Math.min(1, dt * 7));
        fox.x += Math.cos(fox.heading) * sp * dt;
        fox.y += Math.sin(fox.heading) * sp * dt;
      } else if (game.objective && !fox.digging) {
        fox.heading = angleLerp(fox.heading,
          Math.atan2(game.objective.y - fox.y, game.objective.x - fox.x), Math.min(1, dt * 3));
      }
      if (game.state === 'play' && !game.treasure && !game.gliding) {
        game.treasureTimer -= dt;
        if (game.treasureTimer <= 0) {
          game.treasureTimer = 55 + Math.random() * 35;
          game.treasure = {
            x: clamp(fox.x + (Math.random() - 0.5) * 190, 70, WORLD_W - 70),
            y: clamp(fox.y + (Math.random() - 0.5) * 190, 70, WORLD_H - 70),
          };
          fox.digging = true;
          say('MISO IS DIGGING - SOMETHING SPARKLES!', 3.4);
        }
      }
    }
    for (const npc of world.npcs) {
      if (dist(p.x, p.y, npc.x, npc.y) < 100) {
        game.dialog = npc;
        npc.heading = Math.atan2(p.y - npc.y, p.x - npc.x);
        return;
      }
    }
    if (!game.riding && nearWater()) { startFishing(); return; }
    game.dialog = null;
  }
  // Fishing: cast, watch the bobber, strike when it dips and glows.
  function startFishing() {
    const p = game.player;
    const fx = p.x + Math.cos(p.heading) * 118;
    const fy = p.y + Math.sin(p.heading) * 118;
    game.fishing = {
      x: clamp(fx, 50, WORLD_W - 50), y: clamp(fy, 50, WORLD_H - 50),
      phase: 'waiting', biteAt: game.time + 1.6 + Math.random() * 2.6, biting: false,
    };
    game.dialog = null;
    say('CAST! PRESS E WHEN THE BOBBER GLOWS', 3);
  }
  function strikeFish() {
    const f = game.fishing;
    if (!f) return;
    if (f.biting) {
      const names = ['SUN PERCH', 'MOON TROUT', 'GOLDEN KOI', 'MIST EEL'];
      const name = names[Math.floor(Math.random() * names.length)];
      game.fishGot += 1;
      game.player.hp = Math.min(5, game.player.hp + 1);
      burst(f.x, f.y, 26, '#7fd4c9', 30, 120);
      say('CAUGHT A ' + name + '! (+1 HEART)', 3.6);
      achieve('fish', 'FIRST CATCH');
      if (game.fishGot >= 5) achieve('fish5', 'VALE ANGLER');
    } else {
      say('TOO SOON - THE FISH SLIPS AWAY', 2.4);
    }
    game.fishing = null;
  }
  // Jump, then hold to unfold the leaf-glider.
  function jumpGlide() {
    if (game.state === 'title') { begin(); return; }
    const p = game.player;
    if (game.riding) return;
    if (!p.airborne) {
      p.airborne = true;
      p.vz = 265;
      say('HOLD F TO GLIDE', 1.8);
    }
  }
  function swingSword() {
    if (game.state === 'title') { begin(); return; }
    const p = game.player;
    if (p.swing > 0 || game.riding) return;
    p.swing = 0.22;
    for (const sl of world.slimes) {
      if (sl.hp > 0 && dist(p.x, p.y, sl.x, sl.y) < 104) {
        sl.hp -= 1; sl.hurt = 0.35;
        sl.x += (sl.x - p.x) * 0.35; sl.y += (sl.y - p.y) * 0.35;
        burst(sl.x, sl.y, groundHeight(sl.x, sl.y) + 30, '#a8e063', 12);
        if (sl.hp <= 0) {
          burst(sl.x, sl.y, groundHeight(sl.x, sl.y) + 34, '#ffd873', 30, 130);
          say('SLIME DISPERSED');
        }
      }
    }
  }
  function checkLocation() {
    let best = null, bestD = 250;
    for (const l of LANDMARKS) {
      const d = dist(game.player.x, game.player.y, l.x, l.y);
      if (d < bestD) { bestD = d; best = l; }
    }
    const name = best ? best.name.toUpperCase() : '';
    if (name && name !== game.lastLocation) {
      game.location = name;
      game.locationUntil = game.time + 3.2;
    }
    game.lastLocation = name;
  }

  function step(dt) {
    game.time += dt;
    const p = game.player, k = game.keys;
    // Weather drifts: clear -> shower -> rainbow -> clear.
    if (game.state === 'play' && !game.shotFreeze && game.time > game.weatherUntil) {
      if (game.weather === 'clear' && !game.rain) {
        game.weather = 'rain'; game.rain = true;
        game.weatherUntil = game.time + 34;
        say('A SOFT SHOWER DRIFTS OVER THE VALE', 3);
      } else if (game.weather === 'rain') {
        game.weather = 'rainbow'; game.rain = false;
        game.rainbowUntil = game.time + 26;
        game.wetUntil = game.time + 55;
        game.weatherUntil = game.time + 26;
        say('RAINBOW! THE MUSHROOMS ARE GLOWING', 3.6);
        achieve('rainbow', 'AFTER THE RAIN');
      } else {
        game.weather = 'clear';
        game.weatherUntil = game.time + 105;
      }
    }
    if (game.fishing && !game.shotFreeze) {
      const f = game.fishing;
      if (!f.biting && game.time >= f.biteAt) { f.biting = true; f.biteUntil = game.time + 1.15; }
      if (f.biting && game.time > f.biteUntil) {
        game.fishing = null;
        say('IT GOT AWAY... CAST AGAIN WITH E', 2.4);
      }
      if (game.moving) game.fishing = null;
    }
    if (k.has(',')) game.camYaw -= dt * 1.7;
    if (k.has('.')) game.camYaw += dt * 1.7;
    let ix = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
    let iy = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0);
    if (game.joy.active) { ix = game.joy.x; iy = -game.joy.y; }
    const len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; }
    game.moving = game.state === 'play' && len > 0.12 && !game.shotFreeze;
    const sprinting = k.has('shift') && p.stamina > 0.02 && game.moving;
    p.stamina = clamp(p.stamina + (sprinting ? -dt * 0.32 : dt * 0.16), 0, 1);
    let speed = game.gliding ? 392 : game.riding ? 345 : sprinting ? 305 : 192;
    if (game.riding && roadDistance(p.x, p.y) > 46) speed = 212; // carts love roads
    if (game.gliding && len <= 0.12 && !game.shotFreeze) { ix = 0; iy = 1; game.moving = game.state === 'play'; }
    const inputMag = game.gliding ? Math.max(0.85, Math.min(1, len)) : Math.min(1, len);
    if (game.moving) {
      // Input is camera-relative: W runs away from the camera.
      const moveAng = game.camYaw + Math.atan2(ix, iy);
      const mag = inputMag;
      p.heading = angleLerp(p.heading, moveAng, Math.min(1, dt * 11));
      p.walkPhase += dt * (game.riding ? 4 : sprinting ? 14 : 11);
      if (game.gliding || p.airborne) {
        p.x = clamp(p.x + Math.cos(moveAng) * speed * mag * dt, 36, WORLD_W - 36);
        p.y = clamp(p.y + Math.sin(moveAng) * speed * mag * dt, 36, WORLD_H - 36);
      } else {
        moveActor(p, Math.cos(moveAng) * speed * mag * dt, Math.sin(moveAng) * speed * mag * dt);
      }
      game.dialog = null;
      if (!game.riding) {
        // Gentle follow: the camera drifts behind a running hero.
        game.camYaw = angleLerp(game.camYaw, p.heading, dt * 0.5);
      }
    }
    if (game.riding) {
      game.cart.x = p.x; game.cart.y = p.y;
      game.cart.heading = angleLerp(game.cart.heading, p.heading, Math.min(1, dt * 5));
      if (game.moving && Math.random() < dt * 8) {
        burst(p.x - Math.cos(p.heading) * 46, p.y - Math.sin(p.heading) * 46,
          groundHeight(p.x, p.y) + 8, '#dcc8a0', 2, 26);
      }
    }
    // Airborne physics: jump arc, then the leaf-glider catches wind.
    {
      const groundZ = groundHeight(p.x, p.y);
      const wantGlide = (k.has('f') || game.glideHeld) && p.airborne && p.vz < 60 && !game.riding;
      if (wantGlide && !game.gliding) {
        game.gliding = true;
        achieve('glide', 'FIRST FLIGHT');
        burst(p.x, p.y, p.z + 92, '#bfe8d8', 18, 90);
      }
      if (!wantGlide) game.gliding = false;
      if (p.airborne && !game.shotFreeze) {
        p.vz -= (game.gliding ? 46 : 620) * dt;
        if (game.gliding) p.vz = Math.max(p.vz, -52);
        p.z += p.vz * dt;
        if (game.gliding && Math.random() < dt * 22) {
          game.particles.push({
            x: p.x - Math.cos(p.heading) * 40, y: p.y - Math.sin(p.heading) * 40,
            z: p.z + 88, vx: -Math.cos(p.heading) * 60, vy: -Math.sin(p.heading) * 60,
            vz: -12, r: 3, rgb: hex('#dff6ff'), life: 0.8,
          });
        }
        if (p.z <= groundZ) {
          p.z = groundZ; p.vz = 0; p.airborne = false; game.gliding = false;
          burst(p.x, p.y, groundZ + 8, '#dcc8a0', 14, 70);
        }
      } else if (!game.shotFreeze) {
        p.z = groundZ;
      }
      if (game.gliding || p.airborne) {
        for (const r of world.rings) {
          if (r.taken) continue;
          if (dist(p.x, p.y, r.x, r.y) < 58 && Math.abs((p.z + 62) - r.z) < 72) {
            r.taken = true;
            game.ringsGot += 1;
            p.vz = Math.max(p.vz, 120);
            burst(r.x, r.y, r.z, '#ffd873', 40, 150);
            say('SKY RING ' + game.ringsGot + ' OF ' + world.rings.length, 3);
            achieve('ring', 'RING RUNNER');
            if (game.ringsGot >= world.rings.length) achieve('rings-all', 'SKY MASTER');
          }
        }
      }
    }
    p.swing = Math.max(0, p.swing - dt);
    p.hurtCd = Math.max(0, p.hurtCd - dt);
    if (game.state === 'play' && !game.shotFreeze) {
      checkLocation();
      for (const s of world.shards) {
        if (!s.taken && dist(p.x, p.y, s.x, s.y) < 62) {
          s.taken = true; game.shardsGot += 1;
          const z = groundHeight(s.x, s.y) + 66;
          burst(s.x, s.y, z, '#ffd873', 42, 150);
          burst(s.x, s.y, z, '#fff3c4', 20, 80);
          say('DAWN SHARD ' + game.shardsGot + ' OF 8 - ' + s.name.toUpperCase(), 4.2);
          achieve('shard', 'FIRST DAWN SHARD');
          updateObjective();
        }
      }
      if (!game.won && game.shardsGot >= 8 && dist(p.x, p.y, shrine.x, shrine.y) < 120) {
        game.won = true; updateObjective();
        const z = groundHeight(shrine.x, shrine.y) + 110;
        burst(shrine.x, shrine.y, z, '#ffe9b8', 90, 210);
        burst(shrine.x, shrine.y, z, '#ffd873', 60, 150);
        say('DAWN RESTORED', 6);
        achieve('win', 'DAWN RESTORED');
      }
    }
    for (const npc of world.npcs) {
      const nx = npc.homeX + Math.sin(game.time * 0.24 + npc.phase) * 46;
      const ny = npc.homeY + Math.cos(game.time * 0.19 + npc.phase) * 26;
      if (game.dialog !== npc) npc.heading = Math.atan2(ny - npc.y, nx - npc.x);
      npc.x = nx; npc.y = ny;
    }
    for (const sh of world.sheep) {
      sh.x += Math.sin(game.time * 0.3 + sh.phase) * dt * 14;
      sh.y += Math.cos(game.time * 0.23 + sh.phase) * dt * 9;
    }
    for (const sl of world.slimes) {
      if (sl.hp <= 0) continue;
      sl.hurt = Math.max(0, sl.hurt - dt);
      const d = dist(p.x, p.y, sl.x, sl.y);
      if (game.state === 'play' && d < 310 && d > 46) {
        moveActor(sl, (p.x - sl.x) / d * 64 * dt, (p.y - sl.y) / d * 64 * dt);
      }
      if (game.state === 'play' && d < 50 && p.hurtCd <= 0 && !game.riding) {
        p.hp -= 1; p.hurtCd = 1.1;
        burst(p.x, p.y, groundHeight(p.x, p.y) + 52, '#e4576b', 14);
        say(p.hp > 0 ? 'A SLIME BUMPS YOU' : 'YOU WAKE IN EMBERBROOK');
        if (p.hp <= 0) { p.hp = 5; p.x = 620; p.y = 1265; }
      }
    }
    for (const pt of game.particles) {
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      pt.z += (pt.vz || 0) * dt; pt.vz = (pt.vz || 0) - 150 * dt;
      pt.life -= dt;
    }
    game.particles = game.particles.filter((pt) => pt.life > 0);
    // Ambient life: petals by day, fireflies by night, chimney smoke.
    const sky = skyAt(game.time);
    if (Math.random() < dt * 6) {
      game.particles.push({
        x: p.x + (Math.random() - 0.5) * 800, y: p.y + (Math.random() - 0.5) * 800,
        z: groundHeight(p.x, p.y) + 26 + Math.random() * 70,
        vx: 14, vy: 6, vz: Math.sin(game.time * 2 + Math.random() * 6) * 7,
        r: 2.6, rgb: sky.night > 0.4 ? hex('#d8f79a') : hex('#ffe9f2'), life: 2.6,
      });
    }
    if (Math.random() < dt * 3) {
      const h = world.houses[Math.floor(Math.random() * world.houses.length)];
      if (dist(p.x, p.y, h.x, h.y) < 900) {
        game.particles.push({
          x: h.x + 18, y: h.y, z: groundHeight(h.x, h.y) + 96,
          vx: 9, vy: -3, vz: 30, r: 5.5, rgb: hex('#e8e4da'), life: 2.8,
        });
      }
    }
    if (game.message && game.time > game.messageUntil) game.message = '';
  }

  function camera() {
    let target, yaw = game.camYaw, pitch = game.camPitch, distC = game.camDist;
    if (game.state === 'title') {
      const v = LANDMARKS[0];
      target = [v.x, v.y, groundHeight(v.x, v.y) + 46];
      yaw = game.time * 0.07;
      pitch = 0.34; distC = 560;
    } else {
      const p = game.player;
      target = [p.x, p.y, (p.z ?? groundHeight(p.x, p.y)) + 58];
    }
    const eye = [
      target[0] - Math.cos(yaw) * Math.cos(pitch) * distC,
      target[1] - Math.sin(yaw) * Math.cos(pitch) * distC,
      target[2] + Math.sin(pitch) * distC,
    ];
    const basis = lookAt(eye, target);
    return { eye, target, fov: 0.98, right: basis.right, up: basis.up, forward: basis.forward };
  }
  function render() {
    const cam = camera();
    const { mesh: dynamicMesh, sky } = buildDynamicScene(game, cam, lamps);
    const aspect = glCanvas.width / Math.max(1, glCanvas.height);
    renderer.render(staticMesh, dynamicMesh, cam, sky, aspect);
    if (hudCtx) {
      hudCtx.clearRect(0, 0, hudCanvas.width, hudCanvas.height);
      drawHud(hudCtx, game, { w: hudCanvas.width, h: hudCanvas.height });
      if (!renderer.ok) {
        drawHud(hudCtx, { ...game, state: 'play', message: 'WEBGL UNAVAILABLE IN THIS BROWSER', dialog: null },
          { w: hudCanvas.width, h: hudCanvas.height });
      }
    }
    return { staticMesh, dynamicMesh, cam, sky };
  }

  // Deterministic showcase scenes (?shot=1..4), also used for screenshots.
  const shot = options.shot || 0;
  if (shot) { game.state = 'play'; game.startedAt = -999; game.shotFreeze = true; game.weatherUntil = 99999; }
  if (shot === 1) {
    game.player.x = 1160; game.player.y = 985; game.player.heading = -2.02;
    game.player.z = groundHeight(1160, 985) + 195;
    game.player.airborne = true; game.player.vz = -30;
    game.gliding = true; game.glideHeld = true;
    game.fox.x = 1215; game.fox.y = 1045; game.fox.heading = -2.02;
    game.cart.x = 900; game.cart.y = 1080; game.cart.heading = -1.62;
    game.camYaw = -2.02; game.camPitch = 0.22; game.camDist = 485; game.time = 46;
    game.location = 'OLD BARLEY WINDMILL'; game.locationUntil = 9999;
  }
  if (shot === 2) {
    game.player.x = 1272; game.player.y = 1128; game.riding = true;
    game.cart.x = 1272; game.cart.y = 1128; game.cart.heading = -1.42;
    game.player.heading = -1.42;
    game.fox.x = 1212; game.fox.y = 1146; game.fox.heading = -1.3;
    game.camYaw = -1.42; game.camPitch = 0.36; game.camDist = 360; game.time = 152;
    game.weather = 'rainbow'; game.rainbowUntil = 9999; game.wetUntil = 9999;
    game.shardsGot = 3; game.ringsGot = 4; game.fishGot = 2; game.stardust = 7;
    world.shards[0].taken = world.shards[1].taken = world.shards[2].taken = true;
    game.location = 'CROSSROADS MARKET'; game.locationUntil = 9999;
  }
  if (shot === 3) {
    game.player.x = 1322; game.player.y = 566; game.player.heading = -Math.PI / 2;
    game.fox.x = 1262; game.fox.y = 538; game.fox.heading = -Math.PI / 2;
    game.camYaw = -Math.PI / 2; game.camPitch = 0.32; game.camDist = 355; game.time = 100;
    game.shardsGot = 6; game.ringsGot = 7; game.stardust = 12;
    game.location = 'SHRINE OF THE DAWN'; game.locationUntil = 9999;
  }
  if (shot === 4) {
    game.player.x = 2172; game.player.y = 1452; game.player.heading = 0.42;
    game.fox.x = 2124; game.fox.y = 1428; game.fox.heading = 0.42;
    game.camYaw = 0.42; game.camPitch = 0.3; game.camDist = 350; game.time = 214;
    game.shardsGot = 7; game.fishGot = 4; game.stardust = 15;
    game.wetUntil = 9999;
    game.fishing = { x: 2278, y: 1502, phase: 'waiting', biteAt: 9999, biting: true, biteUntil: 9999 };
    game.location = 'SALTMERE HARBOR'; game.locationUntil = 9999;
  }
  updateObjective();
  game.step = step; game.render = render; game.interact = interact;
  game.swingSword = swingSword; game.say = say; game.begin = begin;
  game.jumpGlide = jumpGlide; game.startFishing = startFishing; game.strikeFish = strikeFish;
  game.camera = camera;
  return game;
}

if (typeof document !== 'undefined') {
  const glCanvas = document.getElementById('game');
  const hudCanvas = document.getElementById('hud');
  const params = new URLSearchParams(location.search);
  const game = createGame(glCanvas, { hudCanvas, shot: Number(params.get('shot') || 0) });
  function resize() {
    const dpr = Math.min(1.6, window.devicePixelRatio || 1);
    for (const c of [glCanvas, hudCanvas]) {
      c.width = Math.floor(innerWidth * dpr);
      c.height = Math.floor(innerHeight * dpr);
      c.style.width = innerWidth + 'px';
      c.style.height = innerHeight + 'px';
    }
  }
  addEventListener('resize', resize); resize();
  const music = new ValeMusic();
  function chime(freq, dur = 0.5) { music.chime(freq, dur); }
  addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) e.preventDefault();
    if (game.state === 'title') { game.begin(); chime(659); return; }
    game.keys.add(key === ' ' ? 'space' : key);
    if (key === 'e') { game.interact(); chime(523); }
    if (key === ' ') { game.swingSword(); chime(220, 0.22); }
    if (key === 'm') game.bigMap = !game.bigMap;
    if (key === 'f') game.jumpGlide();
    if (key === 'p') { const on = music.toggle(); game.say(on ? 'MUSIC ON' : 'MUSIC OFF', 1.6); }
    if (key === 'n') game.time = (Math.floor(game.time / 240) * 240) + (game.time % 240 > 150 ? 44 : 214);
    if (key === 'r') {
      game.rain = !game.rain;
      game.weather = game.rain ? 'rain' : 'rainbow';
      game.weatherUntil = game.time + (game.rain ? 34 : 26);
      if (!game.rain) { game.rainbowUntil = game.time + 26; game.wetUntil = game.time + 55; }
    }
  });
  addEventListener('keyup', (e) => game.keys.delete(e.key.toLowerCase() === ' ' ? 'space' : e.key.toLowerCase()));
  // Drag to orbit, wheel to zoom, click (no drag) to swing.
  let drag = null;
  hudCanvas.addEventListener('pointerdown', (e) => {
    if (game.state === 'title') { game.begin(); chime(659); return; }
    drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
  });
  hudCanvas.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.moved += Math.abs(dx) + Math.abs(dy);
    game.camYaw += dx * 0.0052;
    game.camPitch = clamp(game.camPitch + dy * 0.0038, 0.1, 1.18);
    drag.x = e.clientX; drag.y = e.clientY;
  });
  hudCanvas.addEventListener('pointerup', (e) => {
    if (drag && e.pointerId === drag.id && drag.moved < 7 && e.pointerType === 'mouse') {
      game.swingSword(); chime(220, 0.22);
    }
    drag = null;
  });
  addEventListener('wheel', (e) => {
    game.camDist = clamp(game.camDist + e.deltaY * 0.42, 240, 820);
  }, { passive: true });
  buildTouchControls(game, chime);
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    game.step(dt); game.render();
    if (game.state === 'play') {
      const t = ((game.time % 240) + 240) % 240;
      music.update(t > 190 || t < 18 ? 1 : 0, game.rain);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// Virtual joystick + action buttons, shown on touch devices. Dragging
// anywhere else on the screen orbits the camera.
function buildTouchControls(game, chime) {
  if (!('ontouchstart' in window)) return;
  const wrap = document.createElement('div');
  wrap.id = 'touch';
  wrap.innerHTML = '<div id="joy"><div id="joyKnob"></div></div>'
    + '<div id="btns">'
    + '<button data-act="glide" aria-label="Jump and glide">FLY</button>'
    + '<button data-act="sword" aria-label="Sword">&#9876;</button>'
    + '<button data-act="interact" aria-label="Interact">E</button>'
    + '<button data-act="map" aria-label="Map">MAP</button>'
    + '</div>';
  document.body.appendChild(wrap);
  const joy = wrap.querySelector('#joy');
  const knob = wrap.querySelector('#joyKnob');
  let joyId = null;
  const setJoy = (e) => {
    const r = joy.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    game.joy.x = dx; game.joy.y = dy; game.joy.active = l > 0.14;
    knob.style.transform = 'translate(' + dx * 34 + 'px,' + dy * 34 + 'px)';
  };
  joy.addEventListener('pointerdown', (e) => {
    joyId = e.pointerId; joy.setPointerCapture(joyId); setJoy(e); e.stopPropagation();
  });
  joy.addEventListener('pointermove', (e) => { if (e.pointerId === joyId) setJoy(e); });
  const endJoy = () => {
    joyId = null; game.joy.active = false; game.joy.x = 0; game.joy.y = 0;
    knob.style.transform = '';
  };
  joy.addEventListener('pointerup', endJoy);
  joy.addEventListener('pointercancel', endJoy);
  for (const btn of wrap.querySelectorAll('button')) {
    btn.addEventListener('pointerdown', (e) => {
      e.stopPropagation(); e.preventDefault();
      if (game.state === 'title') { game.begin(); return; }
      if (btn.dataset.act === 'glide') { game.glideHeld = true; game.jumpGlide(); chime(880, 0.4); }
      if (btn.dataset.act === 'sword') { game.swingSword(); chime(220, 0.22); }
      if (btn.dataset.act === 'interact') { game.interact(); chime(523); }
      if (btn.dataset.act === 'map') game.bigMap = !game.bigMap;
    });
    btn.addEventListener('pointerup', () => { if (btn.dataset.act === 'glide') game.glideHeld = false; });
    btn.addEventListener('pointercancel', () => { if (btn.dataset.act === 'glide') game.glideHeld = false; });
  }
}
