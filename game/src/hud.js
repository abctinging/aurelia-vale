// 2D overlay HUD drawn above the 3D view: hearts, dawn shards, compass,
// minimap, dialog, title screen. Uses the tiny bitmap font so it renders
// identically in the browser and in the screenshot harness.
import { drawText, drawTextShadow, textWidth } from './font.js';
import { WORLD_W, WORLD_H, LANDMARKS, ROADS } from './world.js';

function panel(ctx, x, y, w, h, alpha = 0.55) {
  // Rounded storybook panel: soft corners, warm gold rim. Built as an
  // explicit polygon so it renders identically in browser and harness.
  const r = Math.min(15, h / 2 - 1);
  const pts = [];
  const corners = [[x + w - r, y + r, -Math.PI / 2], [x + w - r, y + h - r, 0],
    [x + r, y + h - r, Math.PI / 2], [x + r, y + r, Math.PI]];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= 4; i++) {
      const a = a0 + (i / 4) * Math.PI / 2;
      pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  }
  const draw = (inset, style) => {
    ctx.fillStyle = style;
    ctx.beginPath();
    pts.forEach(([px, py], i) => {
      const qx = px + (px < x + w / 2 ? inset : -inset);
      const qy = py + (py < y + h / 2 ? inset : -inset);
      if (i === 0) ctx.moveTo(qx, qy); else ctx.lineTo(qx, qy);
    });
    ctx.closePath(); ctx.fill();
  };
  draw(0, 'rgba(255,216,115,0.55)');
  draw(2, `rgba(22,34,44,${alpha})`);
}
function heart(ctx, x, y, filled) {
  ctx.fillStyle = filled ? '#e4576b' : 'rgba(255,255,255,0.25)';
  ctx.beginPath();
  ctx.arc(x - 6, y, 7, 0, Math.PI * 2);
  ctx.arc(x + 6, y, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x - 12, y + 3); ctx.lineTo(x + 12, y + 3); ctx.lineTo(x, y + 18);
  ctx.closePath(); ctx.fill();
}
function shardIcon(ctx, x, y, filled, scale = 1) {
  ctx.fillStyle = filled ? '#ffd873' : 'rgba(255,255,255,0.22)';
  ctx.beginPath();
  ctx.moveTo(x, y - 13 * scale); ctx.lineTo(x + 8 * scale, y);
  ctx.lineTo(x, y + 13 * scale); ctx.lineTo(x - 8 * scale, y);
  ctx.closePath(); ctx.fill();
  if (filled) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.moveTo(x, y - 13 * scale); ctx.lineTo(x + 8 * scale, y); ctx.lineTo(x, y);
    ctx.closePath(); ctx.fill();
  }
}
function wrap(text, maxChars) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars) { lines.push(line.trim()); line = w; }
    else line += ' ' + w;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

export function drawHud(ctx, game, view) {
  const { w, h } = view;
  const p = game.player;
  if (game.state === 'title') return drawTitle(ctx, game, view);
  // Top-left: hearts + stamina.
  panel(ctx, 16, 14, 196, 66, 0.45);
  for (let i = 0; i < 5; i++) heart(ctx, 42 + i * 34, 36, i < p.hp);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(28, 62, 172, 7);
  ctx.fillStyle = '#8cc464';
  ctx.fillRect(28, 62, 172 * p.stamina, 7);
  // Left under hearts: sky rings, fish, stardust, weather.
  panel(ctx, 16, 90, 196, 58, 0.42);
  drawText(ctx, `RINGS ${game.ringsGot || 0}/${game.world.rings ? game.world.rings.length : 12}`, 30, 98, 2, '#ffd873');
  drawText(ctx, `FISH ${game.fishGot || 0}  DUST ${game.stardust || 0}`, 30, 115, 2, '#bfe8d8');
  const weatherLabel = game.rain ? 'RAIN' : (game.weather === 'rainbow' ? 'RAINBOW' : (game.gliding ? 'GLIDING' : 'CLEAR'));
  drawText(ctx, weatherLabel, 30, 132, 2, '#ffffff');
  // Top-center: shard collection.
  panel(ctx, w / 2 - 150, 14, 300, 52, 0.45);
  for (let i = 0; i < 8; i++) shardIcon(ctx, w / 2 - 122 + i * 35, 40, i < game.shardsGot);
  // Objective compass under the shards.
  if (game.objective) {
    const dx = game.objective.x - p.x, dy = game.objective.y - p.y;
    const distM = Math.round(Math.hypot(dx, dy) / 10);
    const rel = Math.atan2(dy, dx) - game.camYaw;
    const cx = w / 2, cy = 96;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rel + Math.PI / 2);
    ctx.fillStyle = '#ffd873';
    ctx.beginPath();
    ctx.moveTo(0, -13); ctx.lineTo(8, 8); ctx.lineTo(0, 3); ctx.lineTo(-8, 8);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    const label = `${game.objective.name} - ${distM}M`;
    drawTextShadow(ctx, label, cx, cy + 20, 2, '#ffe9b8', 'center');
  }
  drawMinimap(ctx, game, view);
  // Location toast + message banner.
  if (game.location && game.time < game.locationUntil) {
    drawTextShadow(ctx, game.location, w / 2, 150, 3, '#ffffff', 'center');
    ctx.fillStyle = 'rgba(255,216,115,0.9)';
    ctx.fillRect(w / 2 - 70, 178, 140, 3);
  }
  if (game.message) {
    const tw = textWidth(game.message, 3);
    panel(ctx, w / 2 - tw / 2 - 26, h - 118, tw + 52, 52, 0.6);
    drawText(ctx, game.message, w / 2, h - 104, 3, '#ffe9b8', 'center');
  }
  if (game.dialog) {
    const lines = wrap(game.dialog.line, 52);
    const bh = 64 + lines.length * 24;
    panel(ctx, w / 2 - 340, h - bh - 26, 680, bh, 0.78);
    drawText(ctx, `${game.dialog.name} - ${game.dialog.role}`, w / 2 - 312, h - bh - 2, 3, '#ffd873');
    lines.forEach((line, i) => drawText(ctx, line, w / 2 - 312, h - bh + 34 + i * 24, 2, '#ffffff'));
  }
  if (game.won) {
    panel(ctx, w / 2 - 320, h / 2 - 110, 640, 190, 0.72);
    drawText(ctx, 'DAWN RESTORED', w / 2, h / 2 - 78, 6, '#ffd873', 'center');
    drawText(ctx, 'THE EIGHT SHARDS SING IN THE SHRINE', w / 2, h / 2 - 6, 2, '#ffffff', 'center');
    drawText(ctx, 'AND AURELIA VALE WAKES TO MORNING', w / 2, h / 2 + 24, 2, '#ffffff', 'center');
    for (let i = 0; i < 8; i++) shardIcon(ctx, w / 2 - 122 + i * 35, h / 2 + 58, true, 0.9);
  }
  // Fishing timing bar: strike while the marker is in the gold zone.
  if (game.fishing) {
    const bw = 420, bx = w / 2 - bw / 2, by = h - 196;
    panel(ctx, bx - 16, by - 34, bw + 32, 74, 0.62);
    drawText(ctx, game.fishing.biting ? 'NOW! PRESS E!' : 'WAITING FOR A BITE...', w / 2, by - 24, 2,
      game.fishing.biting ? '#ffd873' : '#ffffff', 'center');
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(bx, by + 8, bw, 14);
    ctx.fillStyle = 'rgba(255,216,115,0.9)';
    ctx.fillRect(bx + bw * 0.42, by + 8, bw * 0.16, 14);
    const phase = game.fishing.biting ? 0.5 : (0.5 + 0.5 * Math.sin(game.time * 2.4));
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(bx + bw * phase, by + 15, 10, 0, Math.PI * 2); ctx.fill();
  }
  // Achievement toast, top-right under the minimap.
  if (game.achievementText && game.time < game.achievementUntil) {
    const tw = textWidth(game.achievementText, 2);
    panel(ctx, w - tw - 64, 176, tw + 44, 42, 0.66);
    shardIcon(ctx, w - tw - 40, 197, true, 0.85);
    drawText(ctx, game.achievementText, w - tw - 22, 189, 2, '#ffe9b8');
  }
  if (game.bigMap) drawBigMap(ctx, game, view);
  // Controls hint, bottom-left, fades after the first minute.
  if (game.time - game.startedAt < 75 && !game.dialog) {
    drawTextShadow(ctx, 'WASD MOVE - F JUMP/GLIDE - E TALK/RIDE/FISH - SPACE SWORD - M MAP - P MUSIC', 18, h - 30, 2, 'rgba(255,255,255,0.85)');
  }
}

function mapPoint(x, y, mx, my, mw, mh) {
  return [mx + (x / WORLD_W) * mw, my + (y / WORLD_H) * mh];
}
function drawMapBase(ctx, game, mx, my, mw, mh, detailed) {
  ctx.fillStyle = '#7fb069';
  ctx.fillRect(mx, my, mw, mh);
  ctx.fillStyle = '#3d8fc4';
  ctx.beginPath(); // sea to the east
  ctx.moveTo(mx + mw * 0.84, my);
  ctx.lineTo(mx + mw, my); ctx.lineTo(mx + mw, my + mh); ctx.lineTo(mx + mw * 0.8, my + mh);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#dcbc82';
  ctx.lineWidth = detailed ? 5 : 3;
  for (const road of ROADS) {
    ctx.beginPath();
    road.forEach(([x, y], i) => {
      const [px, py] = mapPoint(x, y, mx, my, mw, mh);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
  for (const l of LANDMARKS) {
    const [px, py] = mapPoint(l.x, l.y, mx, my, mw, mh);
    ctx.fillStyle = '#fff3d6';
    ctx.beginPath(); ctx.arc(px, py, detailed ? 6 : 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8a5a34'; ctx.lineWidth = 2; ctx.stroke();
    if (detailed) drawTextShadow(ctx, l.name, px + 11, py - 7, 2, '#ffffff');
  }
  if (detailed) {
    for (const r of game.world.rings || []) {
      if (r.taken) continue;
      const [rx, ry] = mapPoint(r.x, r.y, mx, my, mw, mh);
      ctx.strokeStyle = '#ffd873'; ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.arc(rx, ry, 6, 0, Math.PI * 2); ctx.stroke();
    }
  }
  for (const s of game.world.shards) {
    if (s.taken) continue;
    const [px, py] = mapPoint(s.x, s.y, mx, my, mw, mh);
    shardIcon(ctx, px, py, true, detailed ? 0.85 : 0.6);
  }
  const [px, py] = mapPoint(game.player.x, game.player.y, mx, my, mw, mh);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(game.camYaw + Math.PI / 2);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8);
  ctx.closePath(); ctx.fill();
  ctx.restore();
}
function drawMinimap(ctx, game, view) {
  const mw = 196, mh = 144, mx = view.w - mw - 16, my = 14;
  panel(ctx, mx - 6, my - 6, mw + 12, mh + 12, 0.5);
  ctx.save();
  ctx.beginPath(); ctx.rect(mx, my, mw, mh); ctx.clip();
  drawMapBase(ctx, game, mx, my, mw, mh, false);
  ctx.restore();
  drawTextShadow(ctx, 'N', mx + mw - 16, my + 5, 2, '#ffffff');
}
function drawBigMap(ctx, game, view) {
  const mw = Math.min(view.w - 140, 880), mh = mw * (WORLD_H / WORLD_W);
  const mx = (view.w - mw) / 2, my = (view.h - mh) / 2;
  ctx.fillStyle = 'rgba(10,18,26,0.72)';
  ctx.fillRect(0, 0, view.w, view.h);
  panel(ctx, mx - 14, my - 52, mw + 28, mh + 78, 0.85);
  drawText(ctx, 'AURELIA VALE', view.w / 2, my - 40, 4, '#ffd873', 'center');
  drawMapBase(ctx, game, mx, my, mw, mh, true);
  drawText(ctx, 'M - CLOSE MAP', view.w / 2, my + mh + 8, 2, '#ffffff', 'center');
}
function drawTitle(ctx, game, view) {
  const { w, h } = view;
  const grad = ctx.createLinearGradient ? ctx.createLinearGradient(0, h * 0.45, 0, h) : null;
  if (grad) {
    grad.addColorStop(0, 'rgba(10,20,34,0)');
    grad.addColorStop(1, 'rgba(10,20,34,0.78)');
    ctx.fillStyle = grad;
  } else ctx.fillStyle = 'rgba(10,20,34,0.45)';
  ctx.fillRect(0, h * 0.45, w, h * 0.55);
  drawTextShadow(ctx, 'AURELIA VALE', w / 2, h * 0.52, 9, '#ffd873', 'center');
  drawTextShadow(ctx, 'THE DAWN SHARDS', w / 2, h * 0.52 + 82, 4, '#ffffff', 'center');
  const lines = [
    'EIGHT DAWN SHARDS LIE SCATTERED ACROSS THE VALE.',
    'GLIDE THROUGH SKY RINGS, FISH THE RIVER,',
    'AND FOLLOW MISO THE FOX HOME TO THE SHRINE.',
  ];
  lines.forEach((line, i) => drawTextShadow(ctx, line, w / 2, h * 0.52 + 140 + i * 27, 2, '#ffe9b8', 'center'));
  if (Math.sin(game.time * 3.2) > -0.25) {
    drawTextShadow(ctx, 'PRESS ANY KEY OR TAP TO BEGIN', w / 2, h - 74, 3, '#ffffff', 'center');
  }
  drawTextShadow(ctx, 'WASD MOVE - F JUMP AND GLIDE - E TALK, RIDE AND FISH', w / 2, h - 36, 2, 'rgba(255,255,255,0.8)', 'center');
}
