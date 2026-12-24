// Canvas renderer: terrain, y-sorted props and people, landmarks,
// day/night light, minimap and HUD. Only a small Canvas2D subset is used
// (rects, paths, arcs, lines) so the game runs anywhere with no assets.
import { WORLD_W, WORLD_H, TILE, LANDMARKS, ROADS, RIVER, dist } from './world.js';
import { drawText, drawTextShadow, textWidth } from './font.js';

const TILE_COLORS = {
  grass: ['#69a84f', '#67a64e', '#6baa51'], meadow: ['#7fb95c', '#7db75b', '#81bb5e'],
  hill: ['#5d9448', '#5c9247', '#5f964a'], sand: ['#e3cf9a', '#e1cc97', '#e5d19d'],
  water: ['#2e7fb8', '#2a76ad', '#3388c2'], rock: ['#8d8d94', '#83838b', '#97979e'],
  road: ['#c9a86a', '#c2a163', '#d0b072'], bridge: ['#9a6b43', '#92653f', '#a2734a'],
};
function poly(ctx, pts, color) {
  ctx.fillStyle = color; ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath(); ctx.fill();
}
function circle(ctx, x, y, r, color) {
  ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
}
function ellipse(ctx, x, y, rx, ry, color) {
  ctx.save(); ctx.translate(x, y); ctx.scale(1, ry / rx);
  circle(ctx, 0, 0, rx, color); ctx.restore();
}
function line(ctx, ax, ay, bx, by, width, color) {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
  ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke();
}
function shadow(ctx, x, y, rx) { ellipse(ctx, x, y, rx, rx * 0.32, 'rgba(20,40,20,0.28)'); }

export function drawTerrain(ctx, game, cam, view) {
  const { world, time } = game;
  const x0 = Math.max(0, Math.floor(cam.x / TILE)), x1 = Math.min(world.cols - 1, Math.ceil((cam.x + view.w) / TILE));
  const y0 = Math.max(0, Math.floor(cam.y / TILE)), y1 = Math.min(world.rows - 1, Math.ceil((cam.y + view.h) / TILE));
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const t = world.tiles[ty * world.cols + tx];
      const sx = t.tx * TILE - cam.x, sy = t.ty * TILE - cam.y;
      const shades = TILE_COLORS[t.kind];
      ctx.fillStyle = shades[Math.floor(t.v * 3) % 3];
      ctx.fillRect(sx, sy, TILE + 1, TILE + 1);
      if (t.kind === 'water') {
        const w = Math.sin(time * 1.6 + t.x * 0.02 + t.y * 0.013);
        ctx.fillStyle = 'rgba(255,255,255,0.20)';
        ctx.fillRect(sx + 6 + w * 4, sy + 12 + (t.v * 20), 18, 3);
        ctx.fillRect(sx + 24 - w * 3, sy + 32 - (t.v * 12), 13, 3);
      } else if (t.kind === 'bridge') {
        ctx.fillStyle = 'rgba(60,35,15,0.35)';
        for (let i = 0; i < 4; i++) ctx.fillRect(sx, sy + i * 13, TILE, 3);
      } else if (t.kind === 'road') {
        ctx.fillStyle = 'rgba(120,90,50,0.25)';
        ctx.fillRect(sx + t.v * 34, sy + ((t.v * 97) % 38), 7, 4);
      } else if (t.v > 0.86) {
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.fillRect(sx + 8, sy + 30, 3, 9); ctx.fillRect(sx + 30, sy + 14, 3, 8);
      }
    }
  }
  // River sparkle and road edge stones read as a route at a glance.
  ctx.save(); ctx.translate(-cam.x, -cam.y);
  for (const road of ROADS) {
    ctx.strokeStyle = 'rgba(255,240,200,0.20)'; ctx.lineWidth = 5; ctx.beginPath();
    road.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke();
  }
  ctx.restore();
  for (const f of world.flowers) {
    const sx = f.x - cam.x, sy = f.y - cam.y;
    if (sx < -10 || sy < -10 || sx > view.w + 10 || sy > view.h + 10) continue;
    circle(ctx, sx, sy, 3, ['#f6d365', '#f28bb4', '#ffffff', '#b388eb'][f.c]);
  }
}

function drawTree(ctx, x, y, tree, time) {
  const s = tree.s, sway = Math.sin(time * 1.3 + tree.x * 0.01) * 2;
  shadow(ctx, x + 8 * s, y + 4, 26 * s);
  ctx.fillStyle = '#6d4a2f'; ctx.fillRect(x - 4 * s, y - 26 * s, 8 * s, 28 * s);
  if (tree.pine) {
    for (let i = 0; i < 3; i++) {
      const w = (44 - i * 11) * s, top = y - (96 - i * 26) * s;
      poly(ctx, [[x - w / 2 + sway * i * 0.4, top + 34 * s], [x + w / 2 + sway * i * 0.4, top + 34 * s], [x + sway * i * 0.4, top]], i ? '#2f6b3c' : '#357647');
    }
  } else {
    const greens = ['#3e7d3a', '#478a40', '#529a48'];
    circle(ctx, x - 18 * s + sway, y - 48 * s, 26 * s, greens[0]);
    circle(ctx, x + 18 * s + sway, y - 50 * s, 27 * s, greens[1]);
    circle(ctx, x + sway, y - 72 * s, 30 * s, greens[2]);
    circle(ctx, x - 10 * s + sway, y - 80 * s, 9 * s, 'rgba(255,255,220,0.35)');
    if (tree.hue > 0.8) { circle(ctx, x - 14 * s, y - 58 * s, 4, '#e4572e'); circle(ctx, x + 16 * s, y - 66 * s, 4, '#e4572e'); }
  }
}
function drawHouse(ctx, x, y, h, time) {
  const w = h.w, wallH = 52;
  shadow(ctx, x + 10, y + 6, w * 0.62);
  ctx.fillStyle = '#f2e4c8'; ctx.fillRect(x - w / 2, y - wallH, w, wallH);
  ctx.fillStyle = '#e2d0ac'; ctx.fillRect(x - w / 2, y - 12, w, 12);
  const roofs = ['#b5502f', '#8c5a3c', '#5d7d8c'];
  poly(ctx, [[x - w / 2 - 10, y - wallH], [x + w / 2 + 10, y - wallH], [x, y - wallH - 44]], roofs[h.roof]);
  poly(ctx, [[x, y - wallH - 44], [x + w / 2 + 10, y - wallH], [x + w / 2 - 6, y - wallH]], 'rgba(0,0,0,0.18)');
  ctx.fillStyle = '#6d4a2f'; ctx.fillRect(x - 9, y - 34, 18, 34);
  circle(ctx, x + 5, y - 17, 2.5, '#f6d365');
  const lit = game_isNight(time);
  ctx.fillStyle = lit ? '#ffd873' : '#9fc7d9';
  ctx.fillRect(x - w / 2 + 10, y - 40, 15, 15); ctx.fillRect(x + w / 2 - 25, y - 40, 15, 15);
  ctx.fillStyle = '#7a7a82'; ctx.fillRect(x + w / 4, y - wallH - 34, 11, 26);
  const puff = (time * 14 + h.v * 40) % 34;
  circle(ctx, x + w / 4 + 5 + puff * 0.25, y - wallH - 40 - puff, 5 + puff * 0.16, 'rgba(255,255,255,0.45)');
}
export function game_isNight(time) {
  const day = (time % 240) / 240;
  return day > 0.78 || day < 0.06;
}
function drawPerson(ctx, x, y, color, facing, walkPhase, isPlayer, name) {
  const bob = Math.abs(Math.sin(walkPhase)) * 3;
  shadow(ctx, x, y + 3, 15);
  const legSwing = Math.sin(walkPhase) * 7;
  ctx.fillStyle = '#3d3d55';
  ctx.fillRect(x - 8 + legSwing * 0.5, y - 16, 6, 16);
  ctx.fillRect(x + 3 - legSwing * 0.5, y - 16, 6, 16);
  ctx.fillStyle = color; ctx.fillRect(x - 11, y - 42 - bob, 22, 28);
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(x - 11, y - 20 - bob, 22, 6);
  circle(ctx, x, y - 52 - bob, 11, '#f2c49b');
  ctx.fillStyle = isPlayer ? '#274156' : '#5b4636';
  ctx.beginPath(); ctx.arc(x, y - 56 - bob, 11.5, 3.14, 6.2832); ctx.fill();
  if (isPlayer) { // teal hood + golden scarf: readable at any zoom
    poly(ctx, [[x - 13, y - 46 - bob], [x + 13, y - 46 - bob], [x, y - 74 - bob]], '#1f7a6d');
    ctx.fillStyle = '#f6c453'; ctx.fillRect(x - 12, y - 44 - bob, 24, 6);
  }
  ctx.fillStyle = '#22222e';
  ctx.fillRect(x + facing * 5 - 2, y - 53 - bob, 3, 4);
  if (name) drawTextShadow(ctx, name, x, y - 92 - bob, 1.6, '#ffffff', 'center');
}
function drawLandmark(ctx, x, y, lm, time) {
  if (lm.kind === 'lighthouse') {
    shadow(ctx, x + 14, y + 6, 46);
    poly(ctx, [[x - 26, y], [x + 26, y], [x + 15, y - 170], [x - 15, y - 170]], '#f4f1e8');
    for (let i = 0; i < 3; i++) {
      const yy = y - 34 - i * 46, w = 24 - i * 3.4;
      poly(ctx, [[x - w, yy], [x + w, yy], [x + w - 3, yy - 24], [x - w + 3, yy - 24]], '#c73e3a');
    }
    ctx.fillStyle = '#33384a'; ctx.fillRect(x - 18, y - 196, 36, 28);
    circle(ctx, x, y - 182, 10, '#ffe27a');
    poly(ctx, [[x - 22, y - 196], [x + 22, y - 196], [x, y - 226]], '#33384a');
    if (game_isNight(time)) {
      const a = Math.sin(time * 0.45) * 0.7;
      poly(ctx, [[x, y - 182], [x + Math.cos(a) * 340, y - 182 + Math.sin(a) * 120 - 46], [x + Math.cos(a) * 340, y - 182 + Math.sin(a) * 120 + 46]], 'rgba(255,226,122,0.20)');
    }
  } else if (lm.kind === 'castle') {
    shadow(ctx, x + 20, y + 8, 130);
    ctx.fillStyle = '#9aa0ad'; ctx.fillRect(x - 105, y - 120, 210, 120);
    ctx.fillStyle = '#878e9c'; ctx.fillRect(x - 105, y - 120, 210, 18);
    for (const dx of [-118, 82]) {
      ctx.fillStyle = '#a8aeba'; ctx.fillRect(x + dx, y - 190, 38, 190);
      poly(ctx, [[x + dx - 7, y - 190], [x + dx + 45, y - 190], [x + dx + 19, y - 238]], '#4a5d8f');
      ctx.fillStyle = '#ffd873'; ctx.fillRect(x + dx + 13, y - 158, 12, 18);
    }
    poly(ctx, [[x - 60, y - 120], [x + 60, y - 120], [x, y - 178]], '#5d6f9e');
    ctx.fillStyle = '#3d3d55'; ctx.fillRect(x - 24, y - 74, 48, 74);
    ctx.beginPath(); ctx.arc(x, y - 74, 24, 3.14, 6.2832); ctx.fill();
    const wave = Math.sin(time * 3) * 4;
    line(ctx, x, y - 178, x, y - 222, 4, '#5b4636');
    poly(ctx, [[x, y - 222], [x + 44, y - 212 + wave], [x, y - 200]], '#c73e3a');
    for (let i = 0; i < 5; i++) { ctx.fillStyle = '#ffd873'; ctx.fillRect(x - 84 + i * 40, y - 96, 13, 18); }
  } else if (lm.kind === 'windmill') {
    shadow(ctx, x + 16, y + 6, 58);
    poly(ctx, [[x - 42, y], [x + 42, y], [x + 24, y - 150], [x - 24, y - 150]], '#e8dcc0');
    poly(ctx, [[x - 32, y - 150], [x + 32, y - 150], [x, y - 196]], '#8c5a3c');
    ctx.fillStyle = '#6d4a2f'; ctx.fillRect(x - 11, y - 42, 22, 42);
    ctx.fillStyle = '#ffd873'; ctx.fillRect(x - 8, y - 104, 16, 20);
    for (let i = 0; i < 4; i++) {
      const a = time * 0.55 + i * 1.5708;
      const ex = x + Math.cos(a) * 86, ey = y - 158 + Math.sin(a) * 86;
      line(ctx, x, y - 158, ex, ey, 7, '#f2e4c8');
      line(ctx, x, y - 158, ex, ey, 3, '#8c5a3c');
    }
    circle(ctx, x, y - 158, 9, '#5b4636');
  } else if (lm.kind === 'shrine') {
    ellipse(ctx, x, y + 8, 92, 30, 'rgba(255,215,120,0.35)');
    for (const dx of [-64, -22, 22, 64]) {
      ctx.fillStyle = '#e9e2d0'; ctx.fillRect(x + dx - 9, y - 104, 18, 104);
      ctx.fillStyle = '#cbbf9e'; ctx.fillRect(x + dx - 13, y - 112, 26, 12);
    }
    poly(ctx, [[x - 92, y - 112], [x + 92, y - 112], [x, y - 164]], '#b5502f');
    const pulse = 12 + Math.sin(time * 2.4) * 3;
    circle(ctx, x, y - 66, pulse + 12, 'rgba(255,215,120,0.30)');
    circle(ctx, x, y - 66, pulse, '#ffd873');
    ctx.fillStyle = '#8a7a55'; ctx.fillRect(x - 34, y - 30, 68, 30);
  } else if (lm.kind === 'stones') {
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * 6.2832, sx = x + Math.cos(a) * 76, sy = y + Math.sin(a) * 40;
      shadow(ctx, sx + 6, sy + 4, 24);
      poly(ctx, [[sx - 16, sy], [sx + 16, sy], [sx + 10, sy - 74 - (i % 3) * 14], [sx - 12, sy - 64]], '#8d929e');
      ctx.fillStyle = 'rgba(120,220,255,0.75)'; ctx.fillRect(sx - 2, sy - 48, 4, 22);
    }
  } else if (lm.kind === 'falls') {
    poly(ctx, [[x - 110, y + 40], [x - 40, y - 150], [x + 70, y - 170], [x + 120, y + 40]], '#7d8794');
    poly(ctx, [[x - 40, y - 150], [x + 70, y - 170], [x + 30, y - 96], [x - 16, y - 92]], '#eef4f8');
    for (let i = 0; i < 5; i++) {
      const fx = x - 26 + i * 15, off = (time * 190 + i * 37) % 120;
      ctx.fillStyle = 'rgba(190,230,255,0.75)'; ctx.fillRect(fx, y - 132 + off, 8, 34);
    }
    ellipse(ctx, x + 6, y + 26, 86, 24, 'rgba(220,245,255,0.55)');
  } else if (lm.kind === 'harbor') {
    for (let i = 0; i < 3; i++) {
      const bx = x - 60 + i * 92, by = y + 58 + (i % 2) * 44, bob = Math.sin(time * 1.4 + i * 2) * 4;
      poly(ctx, [[bx - 44, by + bob], [bx + 44, by + bob], [bx + 28, by + 24 + bob], [bx - 28, by + 24 + bob]], ['#8c5a3c', '#5d7d8c', '#b5502f'][i]);
      line(ctx, bx, by + bob, bx, by - 76 + bob, 5, '#5b4636');
      poly(ctx, [[bx + 4, by - 72 + bob], [bx + 4, by - 8 + bob], [bx + 38, by - 8 + bob]], '#f6efdd');
    }
    ctx.fillStyle = '#9a6b43'; ctx.fillRect(x - 130, y + 18, 280, 16);
    for (let i = 0; i < 7; i++) ctx.fillRect(x - 120 + i * 42, y + 30, 9, 26);
  } else if (lm.kind === 'market') {
    for (let i = 0; i < 4; i++) {
      const sx = x - 110 + i * 72, sy = y + (i % 2) * 46 - 20;
      ctx.fillStyle = '#8c5a3c'; ctx.fillRect(sx - 30, sy - 26, 60, 30);
      for (let sIdx = 0; sIdx < 4; sIdx++) {
        ctx.fillStyle = sIdx % 2 ? '#f2e4c8' : ['#c73e3a', '#3f7fbf', '#7a9e43', '#e0a458'][i];
        poly(ctx, [[sx - 36 + sIdx * 18, sy - 26], [sx - 18 + sIdx * 18, sy - 26], [sx - 9 + sIdx * 18, sy - 56], [sx - 27 + sIdx * 18, sy - 56]], ctx.fillStyle);
      }
      circle(ctx, sx - 14, sy - 14, 7, '#e4572e'); circle(ctx, sx + 2, sy - 14, 7, '#f6d365'); circle(ctx, sx + 17, sy - 14, 7, '#7fb069');
    }
  } else if (lm.kind === 'village') {
    circle(ctx, x, y, 30, '#9aa0ad'); circle(ctx, x, y, 22, '#2e7fb8');
    ctx.fillStyle = '#8c5a3c'; ctx.fillRect(x - 4, y - 58, 8, 58);
    poly(ctx, [[x - 30, y - 56], [x + 30, y - 56], [x, y - 84]], '#b5502f');
  }
}

export function drawWorld(ctx, game, cam, view) {
  drawTerrain(ctx, game, cam, view);
  const { world, player, time } = game;
  const items = [];
  const push = (y, fn) => items.push({ y, fn });
  for (const t of world.trees) if (Math.abs(t.x - player.x) < view.w && Math.abs(t.y - player.y) < view.h) push(t.y, () => drawTree(ctx, t.x - cam.x, t.y - cam.y, t, time));
  for (const r of world.rocks) push(r.y, () => {
    const x = r.x - cam.x, y = r.y - cam.y;
    shadow(ctx, x + 5, y + 3, 20 * r.s);
    poly(ctx, [[x - 20 * r.s, y], [x + 20 * r.s, y], [x + 10 * r.s, y - 24 * r.s], [x - 8 * r.s, y - 30 * r.s]], '#8d929e');
    poly(ctx, [[x - 8 * r.s, y - 30 * r.s], [x + 10 * r.s, y - 24 * r.s], [x + 2 * r.s, y - 8 * r.s]], '#a7adb8');
  });
  for (const h of world.houses) push(h.y, () => drawHouse(ctx, h.x - cam.x, h.y - cam.y, h, time));
  for (const lm of LANDMARKS) push(lm.y + 30, () => drawLandmark(ctx, lm.x - cam.x, lm.y - cam.y, lm, time));
  for (const s of world.shards) if (!s.taken) push(s.y, () => {
    const x = s.x - cam.x, y = s.y - cam.y - 34 + Math.sin(time * 2.6 + s.id) * 7;
    circle(ctx, x, y, 26, 'rgba(255,215,120,0.30)');
    poly(ctx, [[x, y - 22], [x + 13, y], [x, y + 22], [x - 13, y]], '#ffd873');
    poly(ctx, [[x, y - 22], [x + 13, y], [x, y + 6]], '#fff3c4');
  });
  for (const npc of world.npcs) push(npc.y, () => drawPerson(ctx, npc.x - cam.x, npc.y - cam.y, npc.color, npc.dir, time * 2 + npc.phase, false, npc.name));
  for (const sh of world.sheep) push(sh.y, () => {
    const x = sh.x - cam.x, y = sh.y - cam.y, bob = Math.sin(time * 2 + sh.phase) * 2;
    shadow(ctx, x, y + 3, 20);
    ellipse(ctx, x, y - 16 + bob, 24, 16, '#f6f1e3');
    circle(ctx, x + 24, y - 22 + bob, 9, '#4a4038');
    ctx.fillStyle = '#4a4038'; ctx.fillRect(x - 14, y - 8, 5, 10); ctx.fillRect(x + 9, y - 8, 5, 10);
  });
  for (const sl of world.slimes) if (sl.hp > 0) push(sl.y, () => {
    const x = sl.x - cam.x, y = sl.y - cam.y, sq = Math.sin(time * 6 + sl.phase) * 4;
    shadow(ctx, x, y + 3, 22);
    ellipse(ctx, x, y - 16 + sq * 0.4, 24 + sq, 19 - sq, sl.hurt > 0 ? '#ff8fa3' : '#58b368');
    circle(ctx, x - 8, y - 22, 4, '#17301f'); circle(ctx, x + 8, y - 22, 4, '#17301f');
    circle(ctx, x - 12, y - 30, 6, 'rgba(255,255,255,0.5)');
  });
  // The cart: your vehicle for crossing the vale.
  const cart = game.cart;
  push(cart.y, () => {
    const x = cart.x - cam.x, y = cart.y - cam.y;
    shadow(ctx, x + 8, y + 6, 52);
    ctx.fillStyle = '#8c5a3c'; ctx.fillRect(x - 42, y - 34, 84, 30);
    ctx.fillStyle = '#a8734a'; ctx.fillRect(x - 42, y - 34, 84, 9);
    for (const dx of [-30, 30]) {
      circle(ctx, x + dx, y - 2, 15, '#5b4636'); circle(ctx, x + dx, y - 2, 6, '#c9a86a');
    }
    poly(ctx, [[x - 40, y - 34], [x + 40, y - 34], [x + 26, y - 66], [x - 26, y - 66]], '#e8dcc0');
    // Horse
    const hx = x + cart.dir * 78, hy = y - 8, trot = Math.sin(time * (game.riding ? 11 : 2)) * 4;
    ellipse(ctx, hx, hy - 30, 34, 19, '#7a5230');
    poly(ctx, [[hx + cart.dir * 24, hy - 42], [hx + cart.dir * 52, hy - 66], [hx + cart.dir * 62, hy - 52], [hx + cart.dir * 36, hy - 28]], '#7a5230');
    poly(ctx, [[hx + cart.dir * 30, hy - 58], [hx + cart.dir * 44, hy - 70], [hx + cart.dir * 40, hy - 44]], '#4a3220');
    ctx.fillStyle = '#654325';
    ctx.fillRect(hx - 24, hy - 18 + trot * 0.4, 7, 22); ctx.fillRect(hx + 16, hy - 18 - trot * 0.4, 7, 22);
    line(ctx, x + cart.dir * 42, y - 22, hx - cart.dir * 30, hy - 30, 5, '#5b4636');
    if (game.riding) drawPerson(ctx, x, y - 18, '#1f7a6d', cart.dir, 0, true, null);
  });
  if (!game.riding) {
    push(player.y, () => {
      drawPerson(ctx, player.x - cam.x, player.y - cam.y, '#1f7a6d', player.facing, player.walkPhase, true, null);
      if (player.swing > 0) {
        const x = player.x - cam.x, y = player.y - cam.y - 36;
        const a = player.facing > 0 ? -0.9 + (0.22 - player.swing) * 7 : 3.14 + 0.9 - (0.22 - player.swing) * 7;
        line(ctx, x, y, x + Math.cos(a) * 52, y + Math.sin(a) * 52, 6, '#dfe6ee');
        line(ctx, x, y, x + Math.cos(a) * 52, y + Math.sin(a) * 52, 2, '#ffffff');
      }
    });
  }
  items.sort((a, b) => a.y - b.y);
  for (const it of items) it.fn();
  // Particles (petals / fireflies / sparks)
  for (const p of game.particles) {
    circle(ctx, p.x - cam.x, p.y - cam.y, p.r, p.color);
  }
  drawLight(ctx, game, view);
}

function drawLight(ctx, game, view) {
  const day = (game.time % 240) / 240;
  // 0 dawn, .35 noon, .72 dusk, .85 night
  let darkness = 0, tint = null;
  if (day > 0.68 && day <= 0.85) { darkness = (day - 0.68) / 0.17 * 0.52; tint = 'rgba(255,140,60,'; }
  else if (day > 0.85 || day < 0.05) { darkness = 0.52; tint = 'rgba(20,30,90,'; }
  else if (day >= 0.05 && day < 0.16) { darkness = (0.16 - day) / 0.11 * 0.4; tint = 'rgba(255,170,90,'; }
  if (darkness > 0.01) {
    ctx.fillStyle = tint + darkness.toFixed(3) + ')';
    ctx.fillRect(0, 0, view.w, view.h);
  }
  if (game_isNight(game.time)) {
    for (let i = 0; i < 70; i++) {
      const sx = (i * 173 + 41) % view.w, sy = (i * 97 + 23) % Math.floor(view.h * 0.4);
      if (Math.sin(game.time * 2 + i) > 0) ctx.fillStyle = 'rgba(255,255,255,0.8)';
      else ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(sx, sy, 3, 3);
    }
    circle(ctx, view.w - 110, 84, 30, '#f4ead0');
    circle(ctx, view.w - 122, 76, 26, 'rgba(20,30,90,0.35)');
  } else {
    circle(ctx, 96, 84, 34, 'rgba(255,226,122,0.55)');
    circle(ctx, 96, 84, 25, '#ffe27a');
  }
  // Drifting cloud shadows
  for (let i = 0; i < 5; i++) {
    const cx = ((i * 430 + game.time * 14) % (view.w + 420)) - 210;
    ellipse(ctx, cx, 90 + i * 130, 150, 42, 'rgba(30,60,40,0.10)');
  }
}

export function drawMinimap(ctx, game, view) {
  const mw = 252, mh = 184, mx = view.w - mw - 18, my = 18;
  const sx = mw / WORLD_W, sy = mh / WORLD_H;
  ctx.fillStyle = 'rgba(16,34,28,0.82)'; ctx.fillRect(mx - 6, my - 6, mw + 12, mh + 30);
  ctx.fillStyle = '#7fb069'; ctx.fillRect(mx, my, mw, mh);
  ctx.fillStyle = '#2e7fb8';
  ctx.fillRect(mx + 2050 * sx, my, mw - 2050 * sx, mh);
  ctx.strokeStyle = '#2e7fb8'; ctx.lineWidth = 5; ctx.beginPath();
  RIVER.forEach(([x, y], i) => (i ? ctx.lineTo(mx + x * sx, my + y * sy) : ctx.moveTo(mx + x * sx, my + y * sy)));
  ctx.stroke();
  ctx.strokeStyle = '#e8d9ae'; ctx.lineWidth = 3;
  for (const road of ROADS) {
    ctx.beginPath();
    road.forEach(([x, y], i) => (i ? ctx.lineTo(mx + x * sx, my + y * sy) : ctx.moveTo(mx + x * sx, my + y * sy)));
    ctx.stroke();
  }
  // Route to the current objective
  const obj = game.objective;
  if (obj) {
    ctx.strokeStyle = '#ffd873'; ctx.lineWidth = 3; ctx.beginPath();
    ctx.moveTo(mx + game.player.x * sx, my + game.player.y * sy);
    ctx.lineTo(mx + obj.x * sx, my + obj.y * sy); ctx.stroke();
    const pulse = 5 + Math.sin(game.time * 5) * 2;
    circle(ctx, mx + obj.x * sx, my + obj.y * sy, pulse + 4, 'rgba(255,216,115,0.45)');
    circle(ctx, mx + obj.x * sx, my + obj.y * sy, 4, '#ffd873');
  }
  for (const lm of LANDMARKS) {
    circle(ctx, mx + lm.x * sx, my + lm.y * sy, 3.5, '#ffffff');
  }
  for (const s of game.world.shards) if (!s.taken) {
    poly(ctx, [[mx + s.x * sx, my + s.y * sy - 6], [mx + s.x * sx + 4, my + s.y * sy], [mx + s.x * sx, my + s.y * sy + 6], [mx + s.x * sx - 4, my + s.y * sy]], '#ffd873');
  }
  circle(ctx, mx + game.player.x * sx, my + game.player.y * sy, 6, '#1f7a6d');
  circle(ctx, mx + game.player.x * sx, my + game.player.y * sy, 3, '#ffffff');
  const near = LANDMARKS.reduce((a, b) => (dist(game.player.x, game.player.y, a.x, a.y) < dist(game.player.x, game.player.y, b.x, b.y) ? a : b));
  drawText(ctx, near.name.toUpperCase(), mx + mw / 2, my + mh + 7, 1.6, '#ffe9b8', 'center');
}

export function drawHud(ctx, game, view) {
  const { player } = game;
  // Quest banner
  ctx.fillStyle = 'rgba(16,34,28,0.82)'; ctx.fillRect(18, 18, 430, 86);
  ctx.fillStyle = '#ffd873'; ctx.fillRect(18, 18, 6, 86);
  drawText(ctx, 'THE DAWN SHARDS', 38, 30, 2.2, '#ffd873');
  const quest = game.won ? 'THE VALE REMEMBERS THE SUN'
    : game.shardsGot >= 8 ? 'RETURN TO THE SHRINE OF THE DAWN'
    : 'RECOVER THE SUN SHARDS  ' + game.shardsGot + ' / 8';
  drawText(ctx, quest, 38, 56, 1.8, '#ffffff');
  drawText(ctx, game.objective ? 'NEXT: ' + game.objective.name.toUpperCase() : 'EXPLORE FREELY', 38, 80, 1.5, '#bfe3cf');
  // Hearts and stamina
  for (let i = 0; i < 5; i++) {
    const hx = 30 + i * 34, hy = view.h - 46;
    ctx.fillStyle = i < player.hp ? '#e4576b' : 'rgba(255,255,255,0.25)';
    poly(ctx, [[hx, hy + 16], [hx - 13, hy], [hx - 6, hy - 11], [hx, hy - 4], [hx + 6, hy - 11], [hx + 13, hy]], ctx.fillStyle);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(24, view.h - 22, 190, 10);
  ctx.fillStyle = '#7fe0a8'; ctx.fillRect(26, view.h - 20, 186 * player.stamina, 6);
  // Controls card
  const lines = ['WASD MOVE   SHIFT SPRINT', 'SPACE SWORD   E TALK / RIDE', 'M MAP   N NIGHT   R RAIN'];
  ctx.fillStyle = 'rgba(16,34,28,0.72)';
  ctx.fillRect(view.w - 330, view.h - 96, 312, 78);
  lines.forEach((l, i) => drawText(ctx, l, view.w - 314, view.h - 84 + i * 24, 1.7, '#e8f4ec'));
  if (game.message) {
    const w = Math.max(420, textWidth(game.message, 2) + 48);
    ctx.fillStyle = 'rgba(16,34,28,0.88)';
    ctx.fillRect(view.w / 2 - w / 2, view.h - 150, w, 52);
    drawText(ctx, game.message, view.w / 2, view.h - 132, 2, '#ffe9b8', 'center');
  }
  if (game.dialog) {
    ctx.fillStyle = 'rgba(20,28,40,0.92)';
    ctx.fillRect(view.w / 2 - 380, view.h - 210, 760, 118);
    ctx.fillStyle = '#ffd873'; ctx.fillRect(view.w / 2 - 380, view.h - 210, 760, 5);
    drawText(ctx, game.dialog.name.toUpperCase() + ' - ' + game.dialog.role.toUpperCase(), view.w / 2 - 348, view.h - 188, 2, '#ffd873');
    wrapText(ctx, game.dialog.line, view.w / 2 - 348, view.h - 152, 1.9, '#ffffff', 700);
  }
  if (game.bigMap) drawBigMap(ctx, game, view);
  if (game.won) {
    ctx.fillStyle = 'rgba(255,215,120,0.16)'; ctx.fillRect(0, 0, view.w, view.h);
    drawTextShadow(ctx, 'DAWN RESTORED', view.w / 2, view.h / 2 - 70, 6, '#ffe9b8', 'center');
    drawTextShadow(ctx, 'ALL EIGHT SHARDS SING IN THE SHRINE', view.w / 2, view.h / 2 + 6, 2.4, '#ffffff', 'center');
    drawTextShadow(ctx, 'THE VALE IS YOURS TO CROSS - ON FOOT OR BY CART', view.w / 2, view.h / 2 + 44, 2, '#cfe8d8', 'center');
  }
}
function wrapText(ctx, text, x, y, scale, color, maxW) {
  const words = text.split(' ');
  let lineText = '', ly = y;
  for (const word of words) {
    if (textWidth(lineText + ' ' + word, scale) > maxW && lineText) {
      drawText(ctx, lineText, x, ly, scale, color); ly += 24; lineText = word;
    } else lineText = lineText ? lineText + ' ' + word : word;
  }
  if (lineText) drawText(ctx, lineText, x, ly, scale, color);
}
function drawBigMap(ctx, game, view) {
  const mw = Math.min(view.w - 160, 1040), mh = mw * WORLD_H / WORLD_W;
  const mx = (view.w - mw) / 2, my = (view.h - mh) / 2;
  ctx.fillStyle = 'rgba(10,24,20,0.92)'; ctx.fillRect(mx - 18, my - 54, mw + 36, mh + 84);
  drawText(ctx, 'MAP OF AURELIA VALE', view.w / 2, my - 40, 3, '#ffd873', 'center');
  const sx = mw / WORLD_W, sy = mh / WORLD_H;
  for (const t of game.world.tiles) {
    ctx.fillStyle = TILE_COLORS[t.kind][0];
    ctx.fillRect(mx + t.x * sx - 4, my + t.y * sy - 4, 9, 9);
  }
  ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 4;
  for (const road of ROADS) {
    ctx.beginPath();
    road.forEach(([x, y], i) => (i ? ctx.lineTo(mx + x * sx, my + y * sy) : ctx.moveTo(mx + x * sx, my + y * sy)));
    ctx.stroke();
  }
  for (const lm of LANDMARKS) {
    circle(ctx, mx + lm.x * sx, my + lm.y * sy, 6, '#ffffff');
    drawTextShadow(ctx, lm.name.toUpperCase(), mx + lm.x * sx + 10, my + lm.y * sy - 6, 1.5, '#ffffff');
  }
  circle(ctx, mx + game.player.x * sx, my + game.player.y * sy, 9, '#1f7a6d');
  circle(ctx, mx + game.player.x * sx, my + game.player.y * sy, 4, '#ffffff');
  drawText(ctx, 'YOU ARE HERE - PRESS M TO CLOSE', view.w / 2, my + mh + 12, 1.8, '#cfe8d8', 'center');
}
export function drawRain(ctx, game, view) {
  ctx.strokeStyle = 'rgba(190,225,255,0.55)'; ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < 130; i++) {
    const x = (i * 211 + game.time * 520) % view.w;
    const y = (i * 149 + game.time * 760) % view.h;
    ctx.moveTo(x, y); ctx.lineTo(x - 7, y + 22);
  }
  ctx.stroke();
  ctx.fillStyle = 'rgba(40,60,90,0.18)'; ctx.fillRect(0, 0, view.w, view.h);
}
