import { CFG, PLANTS, UI, pauseRect, seedRects, shovelRect } from './config.ts';
import type { Rect, SeedRect } from './config.ts';
import type { PvzGame } from './engine.ts';
import type { SpriteBank } from './sprites.ts';

function roundedPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function drawWoodPanel(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 10): void {
  ctx.save();
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, '#b57b42');
  g.addColorStop(0.5, '#8e5a2b');
  g.addColorStop(1, '#683f1d');
  roundedPath(ctx, x, y, w, h, r);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = '#3b2310';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.12;
  ctx.strokeStyle = '#3b2310';
  ctx.lineWidth = 1.4;
  for (let i = 1; i < 7; i++) {
    const yy = y + (h / 7) * i;
    ctx.beginPath();
    ctx.moveTo(x, yy);
    for (let xx = x; xx <= x + w; xx += 26) {
      ctx.lineTo(xx, yy + Math.sin(xx * 0.06 + i) * 1.6);
    }
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = 0.2;
  ctx.fillStyle = '#ffe0b2';
  ctx.fillRect(x + 6, y + 3, w - 12, 3);
  ctx.restore();
  ctx.restore();
}

function drawSunCounter(ctx: CanvasRenderingContext2D, game: PvzGame, sprites: SpriteBank, t: number): void {
  const b = UI.sunBox;
  drawWoodPanel(ctx, b.x, b.y, b.w, b.h, 8);

  const sinceBump = game.now - game.sunBump;
  const bump = sinceBump >= 0 && sinceBump < 260 ? 1 + Math.sin((1 - sinceBump / 260) * Math.PI) * 0.16 : 1;

  ctx.save();
  ctx.translate(b.x + b.w / 2, b.y + 26);
  ctx.scale(bump, bump);
  sprites.drawSun(ctx, t, 15);
  ctx.restore();

  ctx.save();
  ctx.font = 'bold 25px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(40,20,0,0.88)';
  ctx.strokeText(String(game.sun), b.x + b.w / 2, b.y + 59);
  ctx.fillStyle = '#fff8dc';
  ctx.fillText(String(game.sun), b.x + b.w / 2, b.y + 59);
  ctx.restore();
}

function drawSeedPacket(ctx: CanvasRenderingContext2D, game: PvzGame, sprites: SpriteBank, r: SeedRect, index: number): void {
  const def = PLANTS[r.id];
  const cdLeft = Math.max(0, (game.cooldowns[def.id] || 0) - game.now);
  const cdRatio = def.cd > 0 ? Math.min(1, cdLeft / def.cd) : 0;
  const afford = game.sun >= def.cost;
  const selected = game.selected === def.id;

  ctx.save();
  ctx.translate(r.x, r.y);
  if (selected) ctx.translate(0, -3);

  const g = ctx.createLinearGradient(0, 0, 0, r.h);
  g.addColorStop(0, selected ? '#fff5c8' : '#efe2b8');
  g.addColorStop(1, selected ? '#e0c678' : '#c9ae72');
  roundedPath(ctx, 0, 0, r.w, r.h, 8);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = selected ? '#fff59d' : '#653e1b';
  ctx.lineWidth = selected ? 3.6 : 2.4;
  ctx.stroke();

  ctx.save();
  roundedPath(ctx, 2, 2, r.w - 4, r.h - 4, 6);
  ctx.clip();
  sprites.drawPacketIcon(ctx, def.id, r.w / 2, r.h * 0.4, Math.min(r.w * 0.92, 66));
  ctx.restore();

  // 快捷键小角标
  ctx.save();
  ctx.font = 'bold 10px ui-monospace, Consolas, monospace';
  ctx.fillStyle = 'rgba(59,35,16,0.72)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(String(index + 1), 5, 3);
  ctx.restore();

  ctx.save();
  ctx.font = 'bold 10px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.78)';
  ctx.strokeText(def.name, r.w / 2, r.h - 19);
  ctx.fillStyle = '#452e0d';
  ctx.fillText(def.name, r.w / 2, r.h - 19);
  ctx.restore();

  ctx.save();
  ctx.font = 'bold 13.5px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.strokeText(String(def.cost), r.w / 2, r.h - 6);
  ctx.fillStyle = afford ? '#2c1e04' : '#c62828';
  ctx.fillText(String(def.cost), r.w / 2, r.h - 6);
  ctx.restore();

  if (cdRatio > 0) {
    ctx.save();
    roundedPath(ctx, 0, 0, r.w, r.h, 8);
    ctx.clip();
    ctx.fillStyle = 'rgba(15,10,4,0.62)';
    ctx.fillRect(0, 0, r.w, r.h * cdRatio);
    ctx.restore();
  }

  if (!afford) {
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#1b1b2f';
    roundedPath(ctx, 0, 0, r.w, r.h, 8);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawShovelBtn(ctx: CanvasRenderingContext2D, game: PvzGame, sprites: SpriteBank, r: Rect): void {
  const active = game.shovelMode;
  ctx.save();
  ctx.translate(r.x, r.y);
  const g = ctx.createLinearGradient(0, 0, 0, r.h);
  g.addColorStop(0, active ? '#c5e1a5' : '#dfd2a8');
  g.addColorStop(1, active ? '#7cb342' : '#ab9b67');
  roundedPath(ctx, 0, 0, r.w, r.h, 8);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = active ? '#33691e' : '#653e1b';
  ctx.lineWidth = active ? 3.8 : 2.4;
  ctx.stroke();

  ctx.save();
  ctx.translate(r.w / 2, r.h * 0.42);
  sprites.drawShovel(ctx, 42);
  ctx.restore();

  ctx.save();
  ctx.font = 'bold 10.5px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.strokeText('铲子', r.w / 2, r.h - 10);
  ctx.fillStyle = '#452e0d';
  ctx.fillText('铲子', r.w / 2, r.h - 10);
  ctx.restore();
  ctx.restore();
}

function drawPauseBtn(ctx: CanvasRenderingContext2D, r: Rect, paused: boolean): void {
  ctx.save();
  ctx.translate(r.x, r.y);
  roundedPath(ctx, 0, 0, r.w, r.h, 7);
  ctx.fillStyle = '#8b5a2b';
  ctx.fill();
  ctx.strokeStyle = '#3d2612';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.fillStyle = '#fff8dc';
  if (paused) {
    ctx.beginPath();
    ctx.moveTo(r.w * 0.35, r.h * 0.25);
    ctx.lineTo(r.w * 0.72, r.h * 0.5);
    ctx.lineTo(r.w * 0.35, r.h * 0.75);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillRect(r.w * 0.32, r.h * 0.26, r.w * 0.13, r.h * 0.48);
    ctx.fillRect(r.w * 0.55, r.h * 0.26, r.w * 0.13, r.h * 0.48);
  }
  ctx.restore();
}

function drawProgress(ctx: CanvasRenderingContext2D, game: PvzGame, sprites: SpriteBank, t: number): void {
  const b = UI.progress;
  const L = game.level;
  if (!L) return;

  ctx.save();
  roundedPath(ctx, b.x, b.y, b.w, b.h, b.h / 2);
  ctx.fillStyle = 'rgba(20,12,4,0.85)';
  ctx.fill();
  ctx.strokeStyle = '#3d2612';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.restore();

  let ratio = 0;
  let total = 0;
  let cur = 0;
  if (L.endless) {
    total = 10;
    cur = game.endlessN % 10;
    ratio = cur / total;
  } else {
    total = L.waves.length;
    cur = game.waveIndex;
    ratio = total ? cur / total : 0;
  }

  ctx.save();
  roundedPath(ctx, b.x, b.y, b.w, b.h, b.h / 2);
  ctx.clip();
  const g = ctx.createLinearGradient(0, b.y, 0, b.y + b.h);
  g.addColorStop(0, '#8ad258');
  g.addColorStop(1, '#4c8b26');
  ctx.fillStyle = g;
  ctx.fillRect(b.x, b.y, b.w * Math.max(0, Math.min(1, ratio)), b.h);
  ctx.restore();

  if (!L.endless) {
    ctx.save();
    for (let i = 1; i <= total; i++) {
      const x = b.x + (b.w * i) / total;
      const done = i <= cur;
      ctx.strokeStyle = done ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, b.y + 2);
      ctx.lineTo(x, b.y + b.h - 2);
      ctx.stroke();
      if (done) {
        ctx.fillStyle = '#ff5252';
        ctx.beginPath();
        ctx.moveTo(x, b.y + 3);
        ctx.lineTo(x + 9, b.y + 7);
        ctx.lineTo(x, b.y + 11);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 僵尸头图标标记
  ctx.save();
  const mx = b.x + b.w * Math.max(0, Math.min(1, ratio));
  ctx.translate(mx, b.y + b.h / 2);
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.fillStyle = '#f2e8d4';
  ctx.fill();
  ctx.strokeStyle = '#3d2612';
  ctx.lineWidth = 2.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 12.5, 0, Math.PI * 2);
  ctx.clip();
  ctx.save();
  ctx.translate(0, 26);
  ctx.scale(0.38, 0.38);
  sprites.drawZombie(ctx, 'basic', t, { walk: 0 });
  ctx.restore();
  ctx.restore();

  ctx.save();
  ctx.font = 'bold 13px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(20,12,4,0.9)';
  const label = L.endless ? `第 ${game.endlessN} 波` : `波次 ${cur}/${total}`;
  ctx.strokeText(label, b.x - 14, b.y + b.h / 2);
  ctx.fillStyle = '#ffe082';
  ctx.fillText(label, b.x - 14, b.y + b.h / 2);
  ctx.restore();
}

function drawLevelTag(ctx: CanvasRenderingContext2D, game: PvzGame): void {
  if (!game.level) return;
  ctx.save();
  ctx.font = 'bold 13.5px "PingFang SC","Microsoft YaHei",sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(20,12,4,0.9)';
  const txt = `${game.level.code}  ${game.level.name}`;
  ctx.strokeText(txt, UI.progress.x, UI.progress.y - 14);
  ctx.fillStyle = '#ffe082';
  ctx.fillText(txt, UI.progress.x, UI.progress.y - 14);
  ctx.restore();
}

export function drawHud(ctx: CanvasRenderingContext2D, game: PvzGame, sprites: SpriteBank, t: number): void {
  if (!game.level) return;
  drawWoodPanel(ctx, UI.panel.x, UI.panel.y, UI.panel.w, UI.panel.h, 10);
  drawSunCounter(ctx, game, sprites, t);
  const rects = seedRects(game.level.plants);
  rects.forEach((r, i) => drawSeedPacket(ctx, game, sprites, r, i));
  drawShovelBtn(ctx, game, sprites, shovelRect(game.level.plants));
  drawPauseBtn(ctx, pauseRect(), game.state === 'paused');
  drawProgress(ctx, game, sprites, t);
  drawLevelTag(ctx, game);
}
