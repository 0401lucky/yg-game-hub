import { CFG, PLANTS } from './config.ts';
import { Grid } from './entities.ts';
import type { PvzGame } from './engine.ts';
import { drawHud } from './hud.ts';
import { SpriteBank } from './sprites.ts';

function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function easeOutCubic(x: number): number {
  return 1 - Math.pow(1 - x, 3);
}

export class PvzRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly sprites: SpriteBank;
  scale = 1;
  private dpr = 1;
  private readonly stage: HTMLElement;

  constructor(canvas: HTMLCanvasElement, stage: HTMLElement, onAssetReady?: () => void) {
    this.canvas = canvas;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法初始化 2D 画布');
    this.ctx = context;
    this.stage = stage;
    this.sprites = new SpriteBank(onAssetReady);
    this.resize();
  }

  resize(): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const availW = Math.max(280, this.stage.clientWidth - 16);
    const availH = Math.max(200, this.stage.clientHeight - 16);
    const scale = Math.min(availW / CFG.W, availH / CFG.H, 1.15);

    const cssW = Math.floor(CFG.W * scale);
    const cssH = Math.floor(CFG.H * scale);
    this.canvas.style.width = `${cssW}px`;
    this.canvas.style.height = `${cssH}px`;
    this.canvas.width = Math.floor(cssW * this.dpr);
    this.canvas.height = Math.floor(cssH * this.dpr);

    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.scale(this.dpr * scale, this.dpr * scale);
    this.scale = scale;
  }

  toCanvasCoords(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const s = this.scale || 1;
    return { x: (clientX - rect.left) / s, y: (clientY - rect.top) / s };
  }

  private drawBackground(game: PvzGame): void {
    const { ctx } = this;
    const { W, H, HUD_W, TOP_OFFSET, COLS, ROWS, CELL_W, CELL_H } = CFG;
    const lawnY = TOP_OFFSET;
    const lawnH = ROWS * CELL_H;

    if (this.sprites.bgLawn.ready) {
      const bgImg = this.sprites.bgLawn.img;
      // 裁去底图最右侧的石路，使左侧小屋落在 0..HUD_W、绿色草坪刚好铺满 9 列种植区
      ctx.drawImage(bgImg, 0, 0, bgImg.width * 0.905, bgImg.height, 0, 0, W, H);
      // 叠加精准的 5x9 柔和棋盘格指引，与逻辑格子严格对齐
      ctx.save();
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const x = HUD_W + c * CELL_W;
          const y = lawnY + r * CELL_H;
          ctx.fillStyle = (r + c) % 2 === 0 ? 'rgba(168,218,74,0.36)' : 'rgba(92,154,36,0.34)';
          ctx.fillRect(x, y, CELL_W, CELL_H);
        }
      }
      ctx.strokeStyle = 'rgba(27,58,6,0.12)';
      ctx.lineWidth = 1;
      for (let r = 0; r <= ROWS; r++) {
        const y = lawnY + r * CELL_H + 0.5;
        ctx.beginPath(); ctx.moveTo(HUD_W, y); ctx.lineTo(HUD_W + COLS * CELL_W, y); ctx.stroke();
      }
      for (let c = 0; c <= COLS; c++) {
        const x = HUD_W + c * CELL_W + 0.5;
        ctx.beginPath(); ctx.moveTo(x, lawnY); ctx.lineTo(x, lawnY + lawnH); ctx.stroke();
      }
      // 底部泥土条压暗，保证进度条高对比度
      const bot = ctx.createLinearGradient(0, lawnY + lawnH, 0, H);
      bot.addColorStop(0, 'rgba(54,34,14,0.78)');
      bot.addColorStop(1, 'rgba(38,23,9,0.94)');
      ctx.fillStyle = bot;
      ctx.fillRect(0, lawnY + lawnH, W, H - (lawnY + lawnH));
      ctx.restore();
    } else {
      // 图片未就绪前的手绘兜底背景
      const sky = ctx.createLinearGradient(0, 0, 0, lawnY + 40);
      sky.addColorStop(0, '#8fd0f0');
      sky.addColorStop(0.6, '#bfe6b8');
      sky.addColorStop(1, '#9ecb7c');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, lawnY + 40);

      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? '#8fc63d' : '#7cb52f';
          ctx.fillRect(HUD_W + c * CELL_W, lawnY + r * CELL_H, CELL_W, CELL_H);
        }
      }
      ctx.fillStyle = '#a58a63';
      ctx.fillRect(0, 0, HUD_W, H);
      ctx.fillStyle = '#4a3318';
      ctx.fillRect(0, lawnY + lawnH, W, H - (lawnY + lawnH));
    }

    if (game.level?.fog) {
      ctx.save();
      const f = ctx.createLinearGradient(HUD_W, 0, W, 0);
      f.addColorStop(0, `rgba(210,222,235,${game.level.fog * 0.45})`);
      f.addColorStop(0.45, `rgba(210,222,235,${game.level.fog * 1.15})`);
      f.addColorStop(1, `rgba(210,222,235,${game.level.fog * 0.85})`);
      ctx.fillStyle = f;
      ctx.fillRect(HUD_W, lawnY, W - HUD_W, lawnH);
      ctx.restore();
    }
  }

  private drawHover(game: PvzGame, t: number): void {
    if (!game.hover) return;
    const { ctx } = this;
    const { col, row } = game.hover;
    const x = Grid.colX(col);
    const y = Grid.rowY(row);
    const occupied = game.grid[row][col];

    let ok = true;
    if (game.shovelMode) ok = Boolean(occupied);
    else if (!game.selected) return;
    else ok = !occupied && game.sun >= PLANTS[game.selected].cost;

    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = ok ? '#ffffff' : '#ff5252';
    ctx.fillRect(x, y, CFG.CELL_W, CFG.CELL_H);
    ctx.globalAlpha = 0.92;
    ctx.strokeStyle = ok ? '#fff59d' : '#ff5252';
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 2, y + 2, CFG.CELL_W - 4, CFG.CELL_H - 4);

    if (ok && game.selected && !game.shovelMode) {
      ctx.globalAlpha = 0.62;
      ctx.save();
      ctx.translate(x + CFG.CELL_W / 2, y + CFG.CELL_H / 2 + 30);
      this.sprites.drawPlant(ctx, game.selected, t, {});
      ctx.restore();
    }
    ctx.restore();
  }

  private drawPlants(game: PvzGame, t: number): void {
    const { ctx } = this;
    for (const p of game.plants) {
      const s = easeOutBack(p.scale);
      const bob = Math.sin(t * 2.4 + p.bob) * (p.isProducer ? 1.5 : 0.8);

      ctx.save();
      ctx.translate(p.x, p.y + 34 + bob);
      ctx.scale(s, s);

      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = '#1b3a06';
      ctx.beginPath();
      ctx.ellipse(0, 2, 28, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (p.hurtFlash > 0) {
        ctx.filter = `brightness(${1 + p.hurtFlash * 0.9}) saturate(${1 - p.hurtFlash * 0.3})`;
      }

      const opts = {
        seed: p.bob,
        damage: p.isBlocker ? 1 - p.hp / p.maxHp : 0,
        armed: p.isMine ? p.armed : undefined,
        armRatio: p.isMine ? 1 - Math.max(0, p.armedAt - game.now) / (p.def.armTime || 1) : undefined,
        chewing: p.isChomper ? p.chewingUntil > game.now : undefined,
        recoil: p.isShooter ? Math.max(0, 1 - (game.now - p.lastShot) / 150) : 0,
      };
      if (p.isInstant) ctx.globalAlpha = 0.88 + Math.sin(t * 14) * 0.12;

      this.sprites.drawPlant(ctx, p.defId, t, opts);
      ctx.filter = 'none';

      if (p.hp < p.maxHp && !p.isInstant) {
        const w = 46, h = 6;
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(-w / 2 - 1, -76, w + 2, h + 2);
        const ratio = Math.max(0, p.hp / p.maxHp);
        ctx.fillStyle = ratio > 0.5 ? '#66bb6a' : ratio > 0.25 ? '#ffca28' : '#ef5350';
        ctx.fillRect(-w / 2, -75, w * ratio, h);
      }
      ctx.restore();
    }
  }

  private drawZombies(game: PvzGame, t: number): void {
    const { ctx } = this;
    const list = [...game.zombies].sort((a, b) => a.y - b.y);
    for (const z of list) {
      ctx.save();
      ctx.translate(z.x, z.y + 34);

      ctx.save();
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = '#1b3a06';
      ctx.beginPath();
      ctx.ellipse(0, 2, z.defId === 'gargantuar' ? 34 : 24, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (z.hurtFlash > 0) {
        ctx.filter = `brightness(${1 + z.hurtFlash * 1.2}) saturate(0.6)`;
      } else if (z.frozen > 0.2 && !z.dead) {
        ctx.filter = `hue-rotate(155deg) saturate(1.45) brightness(${1 + z.frozen * 0.15})`;
      }

      const opts = {
        walk: z.walkPhase,
        hurt: z.hurtFlash,
        armLost: z.armLost,
        enraged: z.enraged,
        attacking: z.attacking,
        dying: z.dying,
        scale: z.defId === 'gargantuar' ? 1.38 : 1,
      };
      if (z.dead) this.sprites.drawZombieDying(ctx, z.defId, t, opts);
      else this.sprites.drawZombie(ctx, z.defId, t, opts);
      ctx.filter = 'none';

      if (!z.dead && z.hp < z.maxHp) {
        const w = 48, h = 6;
        const top = z.defId === 'gargantuar' ? -126 : -94;
        ctx.fillStyle = 'rgba(0,0,0,0.7)';
        ctx.fillRect(-w / 2 - 1, top - 1, w + 2, h + 2);
        const ratio = Math.max(0, z.hp / z.maxHp);
        ctx.fillStyle = ratio > 0.5 ? '#ff5252' : ratio > 0.22 ? '#ff9800' : '#b71c1c';
        ctx.fillRect(-w / 2, top, w * ratio, h);
      }
      ctx.restore();
    }
  }

  private drawProjectiles(game: PvzGame): void {
    const { ctx } = this;
    for (const p of game.projectiles) {
      const isSnow = p.type === 'snow';
      for (const tr of p.trail) {
        if (tr.life <= 0) continue;
        ctx.save();
        ctx.globalAlpha = tr.life * 0.42;
        ctx.fillStyle = isSnow ? '#b3e5fc' : '#9ccc65';
        ctx.beginPath();
        ctx.arc(tr.x, tr.y, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.save();
      ctx.translate(p.x, p.y);
      const r = 9;
      const g = ctx.createRadialGradient(-r * 0.35, -r * 0.35, 1, 0, 0, r);
      if (isSnow) {
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.45, '#9fe4f5');
        g.addColorStop(1, '#3699ba');
      } else {
        g.addColorStop(0, '#f8ffd0');
        g.addColorStop(0.45, '#c7ea55');
        g.addColorStop(1, '#6fb02d');
      }
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = '#1d360c';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.beginPath();
      ctx.arc(-2.8, -2.8, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawSuns(game: PvzGame, t: number): void {
    const { ctx } = this;
    for (const s of game.suns) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.globalAlpha = Math.min(1, s.life * 2.4);
      const pulse = 0.94 + Math.sin(t * 3.2 + s.phase) * 0.06;
      ctx.scale(pulse, pulse);
      this.sprites.drawSun(ctx, t + s.phase, 22);
      if (s.life < 0.3) {
        ctx.strokeStyle = `rgba(255,70,70,${Math.max(0, 0.9 - s.life * 3)})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, 28, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawMowers(game: PvzGame, t: number): void {
    const { ctx } = this;
    for (const m of game.mowers) {
      if (m.used && !m.active) continue;
      const y = Grid.cellCY(m.row) + 26;
      ctx.save();
      ctx.translate(m.x, y);
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.fillStyle = '#1b3a06';
      ctx.beginPath();
      ctx.ellipse(0, 6, 22, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (m.active) {
        ctx.save();
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = '#e6dcd5';
        for (let i = 0; i < 4; i++) {
          ctx.beginPath();
          ctx.arc(-24 - i * 13, Math.sin(t * 30 + i) * 4, 4 + (i % 2) * 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
      this.sprites.drawMower(ctx, t, m.active);
      ctx.restore();
    }
  }

  private drawParticles(game: PvzGame): void {
    const { ctx } = this;
    for (const p of game.particles) {
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * Math.max(0.2, p.life), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    for (const tx of game.texts) {
      ctx.globalAlpha = Math.max(0, tx.life);
      ctx.font = `bold ${tx.size}px "PingFang SC","Microsoft YaHei",sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.strokeText(tx.text, tx.x, tx.y);
      ctx.fillStyle = tx.color;
      ctx.fillText(tx.text, tx.x, tx.y);
    }
    ctx.globalAlpha = 1;
  }

  private drawExplosions(game: PvzGame): void {
    const { ctx } = this;
    for (const e of game.explosions) {
      const t = (game.now - e.start) / e.duration;
      if (t < 0 || t > 1) continue;
      ctx.save();
      ctx.globalAlpha = (1 - t) * 0.88;
      if (e.type === 'circle' && e.x !== undefined && e.radius !== undefined) {
        const r = e.radius * easeOutCubic(Math.min(1, t * 1.6));
        const g = ctx.createRadialGradient(e.x, e.y, r * 0.1, e.x, e.y, r);
        g.addColorStop(0, 'rgba(255,255,210,0.95)');
        g.addColorStop(0.35, 'rgba(255,170,40,0.85)');
        g.addColorStop(0.7, 'rgba(244,80,40,0.5)');
        g.addColorStop(1, 'rgba(180,40,20,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.type === 'lane') {
        const h = CFG.CELL_H * 0.95;
        const g = ctx.createLinearGradient(0, e.y - h / 2, 0, e.y + h / 2);
        g.addColorStop(0, 'rgba(255,193,7,0)');
        g.addColorStop(0.35, `rgba(255,120,20,${(1 - t) * 0.9})`);
        g.addColorStop(0.5, `rgba(255,235,120,${1 - t})`);
        g.addColorStop(0.65, `rgba(255,120,20,${(1 - t) * 0.9})`);
        g.addColorStop(1, 'rgba(255,193,7,0)');
        ctx.fillStyle = g;
        ctx.fillRect(CFG.HUD_W, e.y - h / 2, CFG.W - CFG.HUD_W, h);
      }
      ctx.restore();
    }
  }

  private drawWaveWarning(game: PvzGame): void {
    if (!game.waveWarnUntil || game.now > game.waveWarnUntil) return;
    const { ctx } = this;
    const left = game.waveWarnUntil - game.now;
    const alpha = Math.min(1, left / 400) * Math.abs(Math.sin(game.now / 190)) * 0.9;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = 'bold 42px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 7;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText('一大波僵尸正在接近！', CFG.W / 2, CFG.TOP_OFFSET + 110);
    ctx.fillStyle = '#ff5252';
    ctx.fillText('一大波僵尸正在接近！', CFG.W / 2, CFG.TOP_OFFSET + 110);
    ctx.restore();
  }

  private drawIntro(game: PvzGame): void {
    const el = game.introUntil - game.now;
    if (!game.level || !game.introUntil || el <= 0) return;
    const { ctx } = this;
    const k = 1 - el / game.introDuration;
    let text = '';
    let sub = '';
    if (k < 0.38) { text = game.level.code; sub = game.level.name; }
    else if (k < 0.7) { text = '准备…'; }
    else { text = '种植！'; }

    const a = Math.min(1, el / 300) * Math.min(1, k / 0.06);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(12,8,2,0.52)';
    ctx.fillRect(0, CFG.TOP_OFFSET + 120, CFG.W, 130);
    ctx.textAlign = 'center';
    ctx.font = 'bold 52px "PingFang SC","Microsoft YaHei",sans-serif';
    ctx.lineWidth = 8;
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.strokeText(text, CFG.W / 2, CFG.TOP_OFFSET + 178);
    ctx.fillStyle = '#ffe082';
    ctx.fillText(text, CFG.W / 2, CFG.TOP_OFFSET + 178);
    if (sub) {
      ctx.font = 'bold 20px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.lineWidth = 5;
      ctx.strokeText(sub, CFG.W / 2, CFG.TOP_OFFSET + 214);
      ctx.fillStyle = '#fff8dc';
      ctx.fillText(sub, CFG.W / 2, CFG.TOP_OFFSET + 214);
    }
    ctx.restore();
  }

  draw(game: PvzGame): void {
    const t = game.now / 1000;
    const { ctx } = this;
    ctx.clearRect(0, 0, CFG.W, CFG.H);
    this.drawBackground(game);
    if (game.level && game.state !== 'menu') {
      const off = game.shakeOffset;
      ctx.save();
      if (off.x || off.y) ctx.translate(off.x, off.y);
      this.drawHover(game, t);
      this.drawExplosions(game);
      this.drawMowers(game, t);
      this.drawPlants(game, t);
      this.drawProjectiles(game);
      this.drawZombies(game, t);
      this.drawSuns(game, t);
      this.drawParticles(game);
      ctx.restore();

      this.drawWaveWarning(game);
      this.drawIntro(game);
      drawHud(ctx, game, this.sprites, t);
    }
  }
}
