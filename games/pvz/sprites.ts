import { ALL_PLANTS, ALL_ZOMBIES } from './config.ts';
import type { PlantId, ZombieId } from './protocol.ts';

export type PropId = 'sun' | 'mower' | 'shovel';

interface LoadedImage {
  img: HTMLImageElement;
  ready: boolean;
}

export interface PlantDrawOpts {
  seed?: number;
  damage?: number;
  armed?: boolean;
  armRatio?: number;
  chewing?: boolean;
  recoil?: number;
}

export interface ZombieDrawOpts {
  walk?: number;
  hurt?: number;
  armLost?: boolean;
  enraged?: boolean;
  attacking?: boolean;
  dying?: number;
  scale?: number;
}

function loadImg(src: string, onLoad: () => void): LoadedImage {
  const img = new Image();
  const entry: LoadedImage = { img, ready: false };
  img.onload = () => { entry.ready = true; onLoad(); };
  img.onerror = () => { entry.ready = false; };
  img.src = src;
  return entry;
}

export class SpriteBank {
  readonly plants: Record<PlantId, LoadedImage>;
  readonly zombies: Record<ZombieId, LoadedImage>;
  readonly props: Record<PropId, LoadedImage>;
  readonly bgLawn: LoadedImage;

  constructor(onReady: () => void = () => {}) {
    this.plants = Object.fromEntries(
      ALL_PLANTS.map(id => [id, loadImg(`/games/pvz/assets/plants/${id}.webp`, onReady)])
    ) as Record<PlantId, LoadedImage>;

    this.zombies = Object.fromEntries(
      ALL_ZOMBIES.map(id => [id, loadImg(`/games/pvz/assets/zombies/${id}.webp`, onReady)])
    ) as Record<ZombieId, LoadedImage>;

    this.props = {
      sun: loadImg('/games/pvz/assets/props/sun.webp', onReady),
      mower: loadImg('/games/pvz/assets/props/mower.webp', onReady),
      shovel: loadImg('/games/pvz/assets/props/shovel.webp', onReady),
    };

    this.bgLawn = loadImg('/games/pvz/assets/bg-lawn.webp', onReady);
  }

  /** 绘制植物（原点位于脚底中心） */
  drawPlant(ctx: CanvasRenderingContext2D, id: PlantId, t: number, o: PlantDrawOpts = {}): void {
    const entry = this.plants[id];
    const seed = o.seed ?? 0;
    const recoil = o.recoil ?? 0;
    const sway = Math.sin(t * 2.5 + seed) * (id === 'sunflower' ? 0.055 : 0.032);
    let sx = 1 - recoil * 0.08;
    let sy = 1 + recoil * 0.07;

    if (id === 'potatomine' && o.armed === false) {
      sx *= 0.72;
      sy *= 0.56;
    }
    if (id === 'chomper' && o.chewing) {
      const chew = Math.sin(t * 11) * 0.08;
      sx *= 1 + chew;
      sy *= 1 - chew;
    }

    ctx.save();
    ctx.rotate(sway);
    ctx.scale(sx, sy);

    const drawSize = id === 'wallnut' ? 74 : id === 'potatomine' ? 68 : id === 'chomper' ? 88 : 82;
    if (entry.ready) {
      ctx.drawImage(entry.img, -drawSize / 2, -drawSize + 6, drawSize, drawSize);
    } else {
      ctx.fillStyle = '#66bb6a';
      ctx.beginPath();
      ctx.arc(0, -28, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#241608';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // 坚果墙受损裂纹叠加
    if (id === 'wallnut' && (o.damage ?? 0) > 0.35) {
      ctx.strokeStyle = '#3b210d';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-10, -48); ctx.lineTo(-2, -36); ctx.lineTo(-9, -24);
      if ((o.damage ?? 0) > 0.68) {
        ctx.moveTo(12, -46); ctx.lineTo(5, -32); ctx.lineTo(14, -20);
      }
      ctx.stroke();
    }

    // 土豆雷武装状态指示灯
    if (id === 'potatomine') {
      if (o.armed) {
        const blink = 0.55 + Math.sin(t * 14) * 0.45;
        ctx.save();
        ctx.globalAlpha = blink;
        ctx.fillStyle = '#ff5252';
        ctx.beginPath();
        ctx.arc(0, -drawSize + 18, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (o.armRatio !== undefined) {
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.fillRect(-20, -8, 40, 5);
        ctx.fillStyle = '#ffd54f';
        ctx.fillRect(-19, -7, 38 * Math.max(0, Math.min(1, o.armRatio)), 3);
      }
    }

    // 大嘴花咀嚼提示
    if (id === 'chomper' && o.chewing) {
      ctx.fillStyle = '#fff59d';
      ctx.font = 'bold 12px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(20,10,0,0.85)';
      ctx.lineWidth = 3;
      ctx.strokeText('咀嚼中…', 0, -drawSize + 10);
      ctx.fillText('咀嚼中…', 0, -drawSize + 10);
    }

    ctx.restore();
  }

  /** 种子卡片上的植物图标 */
  drawPacketIcon(ctx: CanvasRenderingContext2D, id: PlantId, cx: number, cy: number, size: number): void {
    const entry = this.plants[id];
    if (entry.ready) {
      const s = size * 0.78;
      ctx.drawImage(entry.img, cx - s / 2, cy - s / 2, s, s);
    } else {
      ctx.save();
      ctx.translate(cx, cy + 16);
      ctx.scale(0.55, 0.55);
      this.drawPlant(ctx, id, 0, {});
      ctx.restore();
    }
  }

  /** 绘制僵尸（原点位于脚底中心） */
  drawZombie(ctx: CanvasRenderingContext2D, id: ZombieId, t: number, o: ZombieDrawOpts = {}): void {
    const entry = this.zombies[id];
    const scale = o.scale ?? (id === 'gargantuar' ? 1.38 : 1);
    const walk = o.walk ?? 0;
    const bounce = Math.abs(Math.sin(walk)) * (o.attacking ? 2 : 5);
    const tilt = o.attacking
      ? Math.sin(t * 14) * 0.08 - 0.06
      : Math.sin(walk) * 0.045;

    ctx.save();
    ctx.translate(0, -bounce);
    ctx.rotate(tilt);
    ctx.scale(scale, scale);

    const drawSize = id === 'pole' ? 102 : id === 'screen' ? 98 : 94;
    if (entry.ready) {
      ctx.drawImage(entry.img, -drawSize / 2, -drawSize + 6, drawSize, drawSize);
    } else {
      ctx.fillStyle = '#8fa876';
      ctx.fillRect(-16, -64, 32, 60);
    }

    // 护具脱落提示 / 报纸暴走光晕
    if (o.enraged) {
      ctx.save();
      ctx.globalAlpha = 0.75 + Math.sin(t * 18) * 0.25;
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('💢', 0, -drawSize + 6);
      ctx.restore();
    } else if (o.armLost) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -drawSize * 0.72, 14, 0.2, Math.PI * 1.1);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  /** 僵尸倒地消散动画 */
  drawZombieDying(ctx: CanvasRenderingContext2D, id: ZombieId, t: number, o: ZombieDrawOpts = {}): void {
    const d = Math.max(0, Math.min(1, o.dying ?? 0));
    ctx.save();
    ctx.globalAlpha = Math.max(0, 1 - d);
    ctx.translate(d * 18, -d * 6);
    ctx.rotate(d * 1.35);
    this.drawZombie(ctx, id, t, { ...o, attacking: false });
    ctx.restore();
  }

  /** 绘制阳光（原点在中心） */
  drawSun(ctx: CanvasRenderingContext2D, t: number, radius = 24): void {
    const entry = this.props.sun;
    ctx.save();
    ctx.rotate(t * 0.45);
    if (entry.ready) {
      const s = radius * 2.55;
      ctx.drawImage(entry.img, -s / 2, -s / 2, s, s);
    } else {
      ctx.fillStyle = '#ffd54f';
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /** 绘制小推车（原点在轮底中心） */
  drawMower(ctx: CanvasRenderingContext2D, t: number, active: boolean): void {
    const entry = this.props.mower;
    ctx.save();
    if (active) ctx.translate(0, Math.sin(t * 48) * 1.8);
    if (entry.ready) {
      const s = 68;
      ctx.drawImage(entry.img, -s / 2, -s + 14, s, s);
    } else {
      ctx.fillStyle = '#d32f2f';
      ctx.fillRect(-20, -24, 40, 20);
    }
    ctx.restore();
  }

  /** 绘制铲子（原点在中心） */
  drawShovel(ctx: CanvasRenderingContext2D, size = 44): void {
    const entry = this.props.shovel;
    if (entry.ready) {
      ctx.drawImage(entry.img, -size / 2, -size / 2, size, size);
    } else {
      ctx.fillStyle = '#9e9e9e';
      ctx.fillRect(-8, -14, 16, 28);
    }
  }
}
