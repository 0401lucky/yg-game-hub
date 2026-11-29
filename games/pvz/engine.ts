import { CFG, LEVELS, PLANTS, UI, endlessWave, hitRect, parseTypes, pauseRect, seedRects, shovelRect } from './config.ts';
import type { Explosion, Mower } from './entities.ts';
import { FloatText, Grid, Particle, Plant, Projectile, Sun, Zombie } from './entities.ts';
import type { GamePhase, LevelDef, PlantId, PvzProgress } from './protocol.ts';
import { Sound } from './audio.ts';

export interface RunStats {
  killed: number;
  planted: number;
  sunCollected: number;
  score: number;
  waves: number;
  leaked: number;
}

export interface FinishPayload {
  win: boolean;
  score: number;
  stars: number;
  level: LevelDef;
  stats: RunStats;
  durationMs: number;
}

const PROGRESS_KEY = 'pvz-web-progress';
const AUTOCOLLECT_KEY = 'pvz-web-autocollect';

export class PvzGame {
  state: GamePhase = 'menu';
  level: LevelDef | null = null;
  levelIndex = 0;

  plants: Plant[] = [];
  zombies: Zombie[] = [];
  projectiles: Projectile[] = [];
  suns: Sun[] = [];
  particles: Particle[] = [];
  texts: FloatText[] = [];
  explosions: Explosion[] = [];
  mowers: Mower[] = [];
  grid: (Plant | null)[][] = [];

  sun: number = CFG.SUN_START;
  selected: PlantId | null = null;
  shovelMode = false;
  hover: { col: number; row: number } | null = null;

  cooldowns: Partial<Record<PlantId, number>> = {};
  waveIndex = 0;
  endlessN = 0;
  nextWaveAt = 0;
  gameTime = 0;
  /** 逻辑时钟（毫秒），暂停时不递增，确保冷却与波次不受暂停影响 */
  now = 0;

  stats: RunStats = { killed: 0, planted: 0, sunCollected: 0, score: 0, waves: 0, leaked: 0 };
  waveWarnUntil = 0;
  skySunTimer = 0;
  shakeUntil = 0;
  shakeMag = 0;
  sunBump = 0;
  introUntil = 0;
  readonly introDuration = 2400;
  autoCollect = false;

  onStateChange: () => void = () => {};
  onFinish: (payload: FinishPayload) => void = () => {};
  onPauseRequest: (() => void) | null = null;
  onToast: (msg: string) => void = () => {};

  constructor() {
    this.resetGrid();
    this.resetMowers();
    this.autoCollect = PvzGame.loadAutoCollect();
  }

  private resetGrid(): void {
    this.grid = Array.from({ length: CFG.ROWS }, () => Array<Plant | null>(CFG.COLS).fill(null));
  }

  private resetMowers(): void {
    this.mowers = Array.from({ length: CFG.ROWS }, (_, row) => ({
      row, x: CFG.HUD_W - 26, used: false, active: false, spin: 0,
    }));
  }

  startLevel(idx: number): void {
    const safeIdx = Math.max(0, Math.min(LEVELS.length - 1, idx));
    this.levelIndex = safeIdx;
    this.level = LEVELS[safeIdx];

    this.resetGrid();
    this.resetMowers();
    this.plants = [];
    this.zombies = [];
    this.projectiles = [];
    this.suns = [];
    this.particles = [];
    this.texts = [];
    this.explosions = [];

    this.now = 0;
    this.sun = this.level.sunStart ?? CFG.SUN_START;
    this.selected = null;
    this.shovelMode = false;
    this.hover = null;
    this.cooldowns = {};
    this.waveIndex = 0;
    this.endlessN = 0;
    this.gameTime = 0;
    this.stats = { killed: 0, planted: 0, sunCollected: 0, score: 0, waves: 0, leaked: 0 };
    this.waveWarnUntil = 0;
    this.skySunTimer = 3500;
    this.shakeUntil = 0;
    this.sunBump = 0;
    this.introUntil = this.introDuration;

    if (this.level.endless) {
      this.nextWaveAt = 10000;
    } else {
      this.nextWaveAt = this.level.waves[0]?.at ?? 12000;
    }

    this.state = 'playing';
    this.onStateChange();
  }

  step(dt: number): void {
    if (this.state !== 'playing') return;
    const clamped = Math.min(0.05, Math.max(0, dt));
    if (clamped <= 0) return;

    this.gameTime += clamped;
    this.now += clamped * 1000;

    this.updateWaves();
    this.updateMowers(clamped);

    for (const p of this.plants) p.update(clamped, this);
    for (const z of this.zombies) z.update(clamped, this);
    for (const pr of this.projectiles) pr.update(clamped, this);
    for (const s of this.suns) s.update(clamped);
    for (const pa of this.particles) pa.update(clamped);
    for (const tx of this.texts) tx.update(clamped);

    this.checkMines();
    this.updateSkySun();
    if (this.autoCollect) this.autoCollectSuns();

    this.plants = this.plants.filter(p => {
      if (p.dead) {
        if (this.grid[p.row] && this.grid[p.row][p.col] === p) this.grid[p.row][p.col] = null;
        this.puff(p.x, p.y, '#a5d6a7', 8);
        return false;
      }
      return true;
    });
    this.zombies = this.zombies.filter(z => {
      if (z.dead && z.dying >= 1) {
        if (!z.reachedHouse && z.hp <= 0) this.onZombieKilled(z);
        return false;
      }
      return true;
    });
    this.projectiles = this.projectiles.filter(p => !p.dead);
    this.suns = this.suns.filter(s => !s.dead);
    this.particles = this.particles.filter(p => !p.dead);
    this.texts = this.texts.filter(t => !t.dead);
    this.explosions = this.explosions.filter(e => this.now - e.start < e.duration);

    if (this.level && !this.level.endless &&
        this.waveIndex >= this.level.waves.length &&
        !this.zombies.some(z => !z.dead)) {
      this.finish(true);
    }
  }

  mowerFor(row: number): Mower | undefined {
    return this.mowers.find(m => m.row === row && !m.used);
  }

  triggerMower(mower: Mower): void {
    if (mower.used) return;
    mower.used = true;
    mower.active = true;
    mower.x = CFG.HUD_W - 26;
    this.toast('小推车出击！');
    Sound.shovel();
    this.shake(300, 8);
  }

  private updateMowers(dt: number): void {
    for (const m of this.mowers) {
      if (!m.active) continue;
      m.spin += dt * 30;
      m.x += 560 * dt;
      for (const z of this.zombies) {
        if (z.dead || z.row !== m.row) continue;
        if (Math.abs(z.x - m.x) < 46) {
          z.damage(999999);
          this.showText(z.x, z.y - 30, '💥', '#ffb300', 22);
          this.puff(z.x, z.y, '#ffb300', 8);
        }
      }
      if (m.x > CFG.W + 40) m.active = false;
    }
  }

  private updateWaves(): void {
    if (!this.level) return;
    if (this.level.endless) {
      if (this.now >= this.nextWaveAt) {
        this.endlessN++;
        const w = endlessWave(this.endlessN);
        if (w.big) this.warnWave();
        this.spawnWave(w.types);
        this.stats.waves++;
        this.nextWaveAt = this.now + w.interval;
        this.showText(CFG.W / 2, 132, `第 ${this.endlessN} 波`, '#ffd54f', 24);
      }
      return;
    }

    const waves = this.level.waves;
    if (this.waveIndex >= waves.length) return;
    const wave = waves[this.waveIndex];
    if (this.now >= this.nextWaveAt) {
      if (wave.big) this.warnWave();
      this.spawnWave(wave.types);
      this.stats.waves++;
      this.waveIndex++;
      if (this.waveIndex < waves.length) {
        this.nextWaveAt = this.now + (waves[this.waveIndex].at - wave.at);
      } else {
        this.nextWaveAt = Infinity;
      }
    }
  }

  private warnWave(): void {
    this.waveWarnUntil = this.now + 2600;
    Sound.waveWarn();
  }

  spawnWave(typesExpr: string): void {
    const types = parseTypes(typesExpr);
    types.forEach((id, i) => {
      const row = Math.floor(Math.random() * CFG.ROWS);
      this.zombies.push(new Zombie(id, row, i * 26 + Math.random() * 30));
    });
  }

  setAutoCollect(on: boolean): boolean {
    this.autoCollect = Boolean(on);
    try { localStorage.setItem(AUTOCOLLECT_KEY, this.autoCollect ? '1' : '0'); } catch { /* ignore */ }
    return this.autoCollect;
  }

  static loadAutoCollect(): boolean {
    try {
      const v = localStorage.getItem(AUTOCOLLECT_KEY);
      return v === '1';
    } catch { return false; }
  }

  private autoCollectSuns(): void {
    for (const s of this.suns) {
      if (s.collected) continue;
      if (s.age < 0.35) continue;
      if (s.falling && s.y < s.targetY - 120) continue;
      this.collectSun(s);
    }
  }

  private updateSkySun(): void {
    if (!this.level?.skySun) return;
    if (this.now < this.skySunTimer) return;
    this.skySunTimer = this.now + CFG.SKY_SUN_MIN + Math.random() * (CFG.SKY_SUN_MAX - CFG.SKY_SUN_MIN);
    const x = CFG.HUD_W + 40 + Math.random() * (CFG.COLS * CFG.CELL_W - 80);
    const targetY = CFG.TOP_OFFSET + 20 + Math.random() * (CFG.ROWS * CFG.CELL_H - 60);
    this.suns.push(new Sun(x, CFG.TOP_OFFSET + 6, targetY, 'sky'));
  }

  spawnSun(x: number, y: number, source: 'sky' | 'plant'): void {
    const targetY = Math.min(CFG.H - 76, Math.max(CFG.TOP_OFFSET + 24, y + 10));
    const s = new Sun(x, y, targetY, source);
    s.falling = false;
    this.suns.push(s);
  }

  spawnProjectile(plant: Plant, x: number, y: number): void {
    this.projectiles.push(new Projectile(plant, x, y));
  }

  collectSun(s: Sun): void {
    if (s.collected) return;
    s.collected = true;
    this.sun = Math.min(CFG.SUNBANK_MAX, this.sun + s.value);
    this.stats.sunCollected += s.value;
    this.stats.score += 2;
    Sound.sunCollect();
    this.sunBump = this.now;
  }

  plantAt(x: number, row: number): Plant | null {
    let best: Plant | null = null;
    for (const p of this.plants) {
      if (p.row !== row || p.dead) continue;
      if (x >= p.x - 30 && x <= p.x + 30) {
        if (!best || p.x > best.x) best = p;
      }
    }
    return best;
  }

  tryPlant(col: number, row: number): boolean {
    if (this.state !== 'playing' || !this.selected) return false;
    const def = PLANTS[this.selected];
    if (!def) return false;

    if (this.grid[row][col]) { this.toast('这里已经有植物了'); Sound.error(); return false; }
    if (this.sun < def.cost) { this.toast('阳光不足'); Sound.error(); return false; }
    const cdLeft = (this.cooldowns[def.id] || 0) - this.now;
    if (cdLeft > 0) { this.toast('该植物冷却中'); Sound.error(); return false; }

    const p = new Plant(def.id, col, row, this.now);
    this.plants.push(p);
    this.grid[row][col] = p;
    this.sun -= def.cost;
    this.cooldowns[def.id] = this.now + def.cd;
    this.stats.planted++;
    Sound.plant();
    this.puff(p.x, p.y + 24, '#8d6e63', 6);

    if (p.isInstant) this.triggerInstant(p);
    if (this.sun < def.cost) this.selected = null;
    return true;
  }

  tryShovel(col: number, row: number): boolean {
    const p = this.grid[row][col];
    if (!p) { this.toast('这里没有植物'); Sound.error(); return false; }
    this.removePlant(p);
    this.shovelMode = false;
    this.toast('已移除植物');
    Sound.shovel();
    return true;
  }

  removePlant(p: Plant): void {
    p.dead = true;
    if (this.grid[p.row] && this.grid[p.row][p.col] === p) this.grid[p.row][p.col] = null;
    this.plants = this.plants.filter(x => x !== p);
    this.puff(p.x, p.y, '#a5d6a7', 10);
  }

  private triggerInstant(p: Plant): void {
    if (p.def.tags.includes('explode')) {
      const r = (p.def.blastRadius ?? 1.6) * CFG.CELL_W;
      this.explosions.push({ type: 'circle', x: p.x, y: p.y, radius: r, start: this.now, duration: 620 });
      for (const z of this.zombies) {
        if (z.dead) continue;
        if (Math.hypot(z.x - p.x, z.y - p.y) < r + 20) {
          z.damage(p.def.blastDamage ?? 1800);
          this.showText(z.x, z.y - 30, '💥', '#ff7043', 22);
        }
      }
      this.shake(500, 12);
      Sound.explode();
      this.removePlant(p);
    } else if (p.def.tags.includes('laneBurn')) {
      this.explosions.push({ type: 'lane', y: Grid.cellCY(p.row), start: this.now, duration: 900 });
      for (const z of this.zombies) {
        if (z.dead || z.row !== p.row) continue;
        z.damage(p.def.burnDamage ?? 1800);
      }
      this.shake(420, 8);
      Sound.explode();
      this.removePlant(p);
    }
  }

  private checkMines(): void {
    for (const p of [...this.plants]) {
      if (!p.isMine || p.dead) continue;
      if (!p.armed && this.now >= p.armedAt) {
        p.armed = true;
        this.puff(p.x, p.y, '#ffd54f', 6);
      }
      if (!p.armed) continue;
      const hit = this.zombies.find(z => !z.dead && z.row === p.row && Math.abs(z.x - p.x) < 40);
      if (hit) {
        this.explosions.push({ type: 'circle', x: p.x, y: p.y, radius: CFG.CELL_W * 1.2, start: this.now, duration: 600 });
        for (const z of this.zombies) {
          if (!z.dead && Math.hypot(z.x - p.x, z.y - p.y) < CFG.CELL_W * 1.3) {
            z.damage(p.def.blastDamage ?? 1800);
          }
        }
        this.shake(360, 7);
        Sound.explode();
        this.removePlant(p);
      }
    }
  }

  doChomp(plant: Plant, zombie: Zombie): void {
    zombie.damage(999999);
    plant.chewingUntil = this.now + (plant.def.chewTime ?? 12000);
    this.showText(plant.x, plant.y - 34, '😋', '#aed581', 22);
    this.puff(plant.x, plant.y, '#c5e1a5', 8);
    Sound.chomp();
    this.stats.score += 3;
  }

  private onZombieKilled(z: Zombie): void {
    this.stats.killed++;
    this.stats.score += z.def.score;
    this.puff(z.x, z.y, '#7cb342', 10);
    Sound.zombieDie();
    if (z.defId === 'gargantuar') this.shake(400, 10);
  }

  onZombieReachedHouse(z: Zombie): void {
    this.stats.leaked += 1;
    this.puff(z.x, z.y, '#e53935', 14);
    this.shake(600, 16);
    Sound.lose();
    this.finish(false);
  }

  puff(x: number, y: number, color: string, n = 6): void {
    for (let i = 0; i < n; i++) {
      this.particles.push(new Particle(x, y, color, {
        vx: (Math.random() * 2 - 1) * 110,
        vy: (Math.random() * -1.2 - 0.2) * 80,
        size: 2 + Math.random() * 3,
        decay: 1.8 + Math.random(),
      }));
    }
  }

  showText(x: number, y: number, text: string, color = '#fff', size = 16): void {
    this.texts.push(new FloatText(x, y, text, color, size));
  }

  shake(duration: number, magnitude: number): void {
    this.shakeUntil = this.now + duration;
    this.shakeMag = magnitude;
  }

  toast(msg: string): void {
    this.onToast(msg);
  }

  computeStars(win: boolean): number {
    if (!win) return 0;
    const usedMowers = this.mowers.filter(m => m.used).length;
    if (usedMowers === 0) return 3;
    if (usedMowers <= 1) return 2;
    return 1;
  }

  finish(win: boolean): void {
    if (this.state === 'result' || !this.level) return;
    this.state = 'result';

    const score = this.stats.score + (win ? 200 + this.level.id * 100 : 0);
    this.stats.score = score;
    const stars = this.computeStars(win);
    PvzGame.saveLocalProgress(this.level.id, win, score, stars);

    if (win) Sound.win(); else Sound.lose();

    this.onFinish({
      win,
      score,
      stars,
      level: this.level,
      stats: { ...this.stats },
      durationMs: Math.round(this.gameTime * 1000),
    });
    this.onStateChange();
  }

  static saveLocalProgress(levelId: number, win: boolean, score: number, stars: number): PvzProgress {
    const data = PvzGame.loadLocalProgress();
    data.best = Math.max(data.best || 0, score);
    if (win) {
      data.unlocked = Math.max(data.unlocked || 1, Math.min(levelId + 1, LEVELS.length));
      data.stars[levelId] = Math.max(data.stars[levelId] || 0, stars);
    }
    try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(data)); } catch { /* ignore */ }
    return data;
  }

  static loadLocalProgress(): PvzProgress {
    try {
      const raw = localStorage.getItem(PROGRESS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PvzProgress>;
        return {
          unlocked: Math.max(1, Math.min(LEVELS.length, Number(parsed.unlocked) || 1)),
          best: Math.max(0, Number(parsed.best) || 0),
          stars: parsed.stars && typeof parsed.stars === 'object' ? { ...parsed.stars } : {},
        };
      }
    } catch { /* ignore */ }
    return { unlocked: 1, best: 0, stars: {} };
  }

  selectPlant(id: PlantId): void {
    if (this.shovelMode) this.shovelMode = false;
    if (this.selected === id) {
      this.selected = null;
      return;
    }
    const cdLeft = (this.cooldowns[id] || 0) - this.now;
    if (cdLeft > 0) { this.toast('该植物冷却中'); Sound.error(); return; }
    if (this.sun < PLANTS[id].cost) { this.toast('阳光不足'); Sound.error(); return; }
    this.selected = id;
    Sound.click();
  }

  toggleShovel(): void {
    this.shovelMode = !this.shovelMode;
    if (this.shovelMode) this.selected = null;
    Sound.click();
  }

  onPointerMove(x: number, y: number): void {
    this.hover = Grid.pick(x, y);
  }

  onPointerDown(x: number, y: number): void {
    if (this.state !== 'playing' && this.state !== 'paused') return;
    if (hitRect(pauseRect(), x, y)) { this.onPauseRequest?.(); return; }
    if (this.state !== 'playing' || !this.level) return;

    for (let i = this.suns.length - 1; i >= 0; i--) {
      const s = this.suns[i];
      if (!s.collected && s.hitTest(x, y)) { this.collectSun(s); return; }
    }

    if (y <= UI.panel.y + UI.panel.h) {
      for (const r of seedRects(this.level.plants)) {
        if (hitRect(r, x, y)) { this.selectPlant(r.id); return; }
      }
      if (hitRect(shovelRect(this.level.plants), x, y)) { this.toggleShovel(); return; }
      return;
    }

    const cell = Grid.pick(x, y);
    if (!cell) return;
    if (this.shovelMode) { this.tryShovel(cell.col, cell.row); return; }
    if (this.selected) { this.tryPlant(cell.col, cell.row); }
  }

  get shakeOffset(): { x: number; y: number } {
    if (this.now > this.shakeUntil) return { x: 0, y: 0 };
    const k = (this.shakeUntil - this.now) / 500;
    return {
      x: (Math.random() * 2 - 1) * this.shakeMag * k,
      y: (Math.random() * 2 - 1) * this.shakeMag * k,
    };
  }
}
