import { CFG, PLANTS, UI, ZOMBIES } from './config.ts';
import type { PlantDef, PlantId, ProjectileType, ZombieDef, ZombieId } from './protocol.ts';
import { Sound } from './audio.ts';

export interface Mower {
  row: number;
  x: number;
  used: boolean;
  active: boolean;
  spin: number;
}

export interface Explosion {
  type: 'circle' | 'lane';
  x?: number;
  y: number;
  radius?: number;
  start: number;
  duration: number;
}

export interface EntityHost {
  readonly now: number;
  readonly zombies: Zombie[];
  plantAt(x: number, row: number): Plant | null;
  mowerFor(row: number): Mower | undefined;
  triggerMower(mower: Mower): void;
  onZombieReachedHouse(z: Zombie): void;
  spawnSun(x: number, y: number, source: 'sky' | 'plant'): void;
  spawnProjectile(plant: Plant, x: number, y: number): void;
  doChomp(plant: Plant, zombie: Zombie): void;
  puff(x: number, y: number, color: string, n?: number): void;
  showText(x: number, y: number, text: string, color?: string, size?: number): void;
}

let uid = 1;
const nextId = () => uid++;

export const Grid = {
  colX(c: number): number { return CFG.HUD_W + c * CFG.CELL_W; },
  rowY(r: number): number { return CFG.TOP_OFFSET + r * CFG.CELL_H; },
  cellCX(c: number): number { return this.colX(c) + CFG.CELL_W / 2; },
  cellCY(r: number): number { return this.rowY(r) + CFG.CELL_H / 2; },
  pick(x: number, y: number): { col: number; row: number } | null {
    const c = Math.floor((x - CFG.HUD_W) / CFG.CELL_W);
    const r = Math.floor((y - CFG.TOP_OFFSET) / CFG.CELL_H);
    if (c < 0 || c >= CFG.COLS || r < 0 || r >= CFG.ROWS) return null;
    return { col: c, row: r };
  },
  colAt(x: number): number { return Math.floor((x - CFG.HUD_W) / CFG.CELL_W); },
};

export class Plant {
  readonly id: number;
  readonly def: PlantDef;
  readonly defId: PlantId;
  readonly col: number;
  readonly row: number;
  readonly x: number;
  readonly y: number;
  readonly maxHp: number;
  hp: number;
  dead = false;
  readonly plantedAt: number;
  lastShot: number;
  shotQueue = 0;
  lastProduce: number;
  triggered = false;
  readonly armedAt: number;
  armed: boolean;
  chewingUntil = 0;
  scale = 0;
  hurtFlash = 0;
  readonly bob: number;

  constructor(defId: PlantId, col: number, row: number, now: number) {
    this.id = nextId();
    this.def = PLANTS[defId];
    this.defId = defId;
    this.col = col;
    this.row = row;
    this.x = Grid.cellCX(col);
    this.y = Grid.cellCY(row);
    this.maxHp = this.def.hp;
    this.hp = this.def.hp;
    this.plantedAt = now;
    this.lastShot = now + 300;
    this.lastProduce = now + 2000 + Math.random() * 1500;
    this.armedAt = now + (this.def.armTime || 0);
    this.armed = !this.def.armTime;
    this.bob = Math.random() * Math.PI * 2;
  }

  get isProducer(): boolean { return Boolean(this.def.produce); }
  get isShooter(): boolean  { return this.def.tags.includes('shooter'); }
  get isInstant(): boolean  { return this.def.tags.includes('instant'); }
  get isBlocker(): boolean  { return this.def.tags.includes('blocker'); }
  get isMine(): boolean     { return this.def.tags.includes('mine'); }
  get isChomper(): boolean  { return this.def.tags.includes('chomper'); }

  update(dt: number, game: EntityHost): void {
    const now = game.now;
    this.scale = Math.min(1, this.scale + dt * 5);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 4);

    if (this.isInstant) return;
    if (this.isChomper) {
      if (now < this.chewingUntil) return;
      const target = game.zombies.find(z =>
        !z.dead && z.row === this.row && !z.vaulting &&
        z.x > this.x - 10 && z.x < this.x + CFG.CELL_W * 1.1);
      if (target) game.doChomp(this, target);
      return;
    }
    if (this.isMine) return;

    if (this.isProducer && this.def.produce) {
      if (now - this.lastProduce >= this.def.produce) {
        this.lastProduce = now;
        game.spawnSun(this.x + (Math.random() * 20 - 10), this.y - 8, 'plant');
        game.puff(this.x, this.y - 10, '#ffe066', 6);
      }
    }

    if (this.isShooter && this.def.rate) {
      const hasTarget = game.zombies.some(z => !z.dead && z.row === this.row && z.x > this.x - 20);
      if (hasTarget && now - this.lastShot >= this.def.rate) {
        this.lastShot = now;
        this.shotQueue = (this.def.shots || 1) - 1;
        this.fire(game);
      }
      if (this.shotQueue > 0 && now - this.lastShot >= 180) {
        this.shotQueue--;
        this.fire(game);
      }
      if (!hasTarget) this.shotQueue = 0;
    }
  }

  private fire(game: EntityHost): void {
    game.spawnProjectile(this, this.x + 22, this.y - 14);
    if (this.def.projectile === 'snow') Sound.snowShoot();
    else Sound.shoot();
  }

  damage(amount: number): void {
    this.hp -= amount;
    this.hurtFlash = 1;
    if (this.hp <= 0) this.dead = true;
  }

  chew(amount: number): void { this.damage(amount); }
}

export class Zombie {
  readonly id: number;
  readonly def: ZombieDef;
  readonly defId: ZombieId;
  readonly row: number;
  readonly maxHp: number;
  hp: number;
  x: number;
  y: number;
  speed: number;
  dead = false;
  reachedHouse = false;
  slowUntil = 0;
  frozen = 0;
  attacking = false;
  lastAttack = 0;
  vaulting = false;
  vaultT = 0;
  hasVaulted = false;
  enraged = false;
  walkPhase: number;
  hurtFlash = 0;
  armLost = false;
  helmetHp: number;
  dying = 0;

  constructor(defId: ZombieId, row: number, xOffset = 0) {
    this.id = nextId();
    this.def = ZOMBIES[defId];
    this.defId = defId;
    this.row = row;
    this.maxHp = this.def.hp;
    this.hp = this.def.hp;
    this.x = CFG.W + 30 + xOffset + Math.random() * 20;
    this.y = Grid.cellCY(row) + 6;
    this.speed = this.def.speed;
    this.walkPhase = Math.random() * Math.PI * 2;
    this.helmetHp = this.def.helmet ? this.maxHp * 0.5 : (this.def.enrage ? this.maxHp * 0.45 : 0);
  }

  isSlowedAt(now: number): boolean { return now < this.slowUntil; }

  applySlow(now: number, ms = 4000): void {
    this.slowUntil = Math.max(this.slowUntil, now + ms);
  }

  update(dt: number, game: EntityHost): void {
    const now = game.now;
    if (this.dead) {
      this.dying = Math.min(1, this.dying + dt * 2.6);
      return;
    }

    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 4);
    const slowed = this.isSlowedAt(now);
    this.frozen = slowed ? Math.min(1, this.frozen + dt * 4) : Math.max(0, this.frozen - dt * 2);

    if (this.vaulting) {
      this.vaultT += dt;
      this.x -= 130 * dt;
      this.y = Grid.cellCY(this.row) + 6 - Math.sin(Math.min(1, this.vaultT / 0.7) * Math.PI) * 58;
      if (this.vaultT >= 0.7) {
        this.vaulting = false;
        this.y = Grid.cellCY(this.row) + 6;
      }
      return;
    }

    const slowFactor = slowed ? 0.45 : 1;
    const speedMult = this.enraged && this.def.enrage ? this.def.enrage : 1;
    this.walkPhase += dt * 7 * slowFactor * Math.min(1.6, speedMult);

    const target = game.plantAt(this.x - 16, this.row);
    if (target) {
      if (this.def.canVault && !this.hasVaulted) {
        this.vaulting = true;
        this.hasVaulted = true;
        this.vaultT = 0;
        return;
      }
      this.attacking = true;
      if (now - this.lastAttack >= this.def.attackRate) {
        this.lastAttack = now;
        if (this.def.smash) {
          target.damage(target.maxHp);
          game.puff(target.x, target.y, '#8d6e63', 10);
          Sound.explode();
        } else {
          target.chew(this.def.damage);
          game.puff(target.x + 12, target.y, '#9ccc65', 3);
          Sound.hit();
        }
      }
      return;
    }

    this.attacking = false;
    this.x -= this.speed * speedMult * slowFactor * dt;

    if (this.x < CFG.HUD_W - 6) {
      const mower = game.mowerFor(this.row);
      if (mower) {
        game.triggerMower(mower);
        this.x = Math.max(this.x, CFG.HUD_W + 2);
      } else {
        this.reachedHouse = true;
        this.dead = true;
        game.onZombieReachedHouse(this);
      }
    }
  }

  damage(amount: number): void {
    if (this.dead) return;
    this.hp -= amount;
    this.hurtFlash = 1;
    if (this.helmetHp > 0) {
      this.helmetHp -= amount;
      if (this.helmetHp <= 0) {
        this.armLost = true;
        if (this.def.enrage) this.enraged = true;
      }
    }
    if (this.hp <= 0) {
      this.dead = true;
      this.dying = 0;
    }
  }
}

export class Projectile {
  readonly id: number;
  readonly row: number;
  x: number;
  y: number;
  readonly speed = 460;
  readonly damage: number;
  readonly type: ProjectileType;
  dead = false;
  readonly trail: { x: number; y: number; life: number }[] = [];

  constructor(plant: Plant, x: number, y: number) {
    this.id = nextId();
    this.row = plant.row;
    this.x = x;
    this.y = y;
    this.damage = plant.def.damage ?? 20;
    this.type = plant.def.projectile ?? 'pea';
  }

  update(dt: number, game: EntityHost): void {
    this.x += this.speed * dt;
    this.trail.push({ x: this.x, y: this.y, life: 1 });
    if (this.trail.length > 6) this.trail.shift();
    for (const tr of this.trail) tr.life -= dt * 5;

    if (this.x > CFG.W + 20) { this.dead = true; return; }

    const hit = game.zombies.find(z =>
      !z.dead && z.row === this.row && !z.vaulting &&
      Math.abs(z.x - this.x) < 26);
    if (hit) {
      hit.damage(this.damage);
      if (this.type === 'snow') hit.applySlow(game.now, 5000);
      game.puff(this.x, this.y, this.type === 'snow' ? '#b3e5fc' : '#8bc34a', 4);
      Sound.zombieHit();
      this.dead = true;
    }
  }
}

export class Sun {
  readonly id: number;
  x: number;
  y: number;
  readonly targetY: number;
  readonly value = 25;
  dead = false;
  readonly source: 'sky' | 'plant';
  life = 1;
  collected = false;
  collectT = 0;
  age = 0;
  readonly phase: number;
  falling: boolean;
  vy = 0;
  bob: number;

  constructor(x: number, y: number, targetY: number, source: 'sky' | 'plant' = 'sky') {
    this.id = nextId();
    this.x = x;
    this.y = y;
    this.targetY = targetY;
    this.source = source;
    this.phase = Math.random() * Math.PI * 2;
    this.falling = source === 'sky';
    this.bob = Math.random() * Math.PI * 2;
  }

  update(dt: number): void {
    this.age += dt;
    if (this.collected) {
      this.collectT += dt * 2.4;
      const tx = UI.sunBox.x + UI.sunBox.w / 2;
      const ty = UI.sunBox.y + UI.sunBox.h / 2;
      this.x += (tx - this.x) * Math.min(1, dt * 6);
      this.y += (ty - this.y) * Math.min(1, dt * 6);
      this.life = Math.max(0, 1 - this.collectT);
      if (this.collectT >= 1) this.dead = true;
      return;
    }

    if (this.falling) {
      this.vy = Math.min(60, this.vy + 26 * dt);
      this.y += this.vy * dt;
      if (this.y >= this.targetY) { this.y = this.targetY; this.falling = false; }
    } else {
      this.bob += dt * 3;
      this.y = this.targetY + Math.sin(this.bob) * 3;
    }

    this.life -= dt * 0.028;
    if (this.life <= 0) this.dead = true;
  }

  hitTest(x: number, y: number): boolean {
    return Math.hypot(x - this.x, y - this.y) < 34;
  }
}

export class Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life = 1;
  readonly decay: number;
  readonly size: number;
  readonly color: string;
  readonly gravity: number;
  dead = false;

  constructor(x: number, y: number, color: string, opts: { vx?: number; vy?: number; size?: number; decay?: number; gravity?: number } = {}) {
    this.x = x;
    this.y = y;
    this.vx = opts.vx ?? (Math.random() * 2 - 1) * 90;
    this.vy = opts.vy ?? (Math.random() * -1 - 0.3) * 90;
    this.decay = opts.decay ?? (1.6 + Math.random());
    this.size = opts.size ?? (2 + Math.random() * 3);
    this.color = color;
    this.gravity = opts.gravity ?? 180;
  }

  update(dt: number): void {
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.vy += this.gravity * dt;
    this.life -= this.decay * dt;
    if (this.life <= 0) this.dead = true;
  }
}

export class FloatText {
  x: number;
  y: number;
  readonly text: string;
  readonly color: string;
  readonly size: number;
  life = 1;
  dead = false;

  constructor(x: number, y: number, text: string, color = '#fff', size = 16) {
    this.x = x;
    this.y = y;
    this.text = text;
    this.color = color;
    this.size = size;
  }

  update(dt: number): void {
    this.y -= 34 * dt;
    this.life -= dt * 0.9;
    if (this.life <= 0) this.dead = true;
  }
}
