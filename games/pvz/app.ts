import { ALL_PLANTS, LEVELS, PLANTS, seedRects } from './config.ts';
import { PvzGame } from './engine.ts';
import type { FinishPayload } from './engine.ts';
import type { PvzProgress, PvzStats, PvzStatusResponse, PvzSubmitResponse } from './protocol.ts';
import { PvzRenderer } from './renderer.ts';
import { Sound } from './audio.ts';

function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el as T;
}

const canvas = byId<HTMLCanvasElement>('game');
const stage = byId<HTMLElement>('stage');
const toastEl = byId<HTMLElement>('toast');
const menuOverlay = byId<HTMLElement>('menu-overlay');
const pauseOverlay = byId<HTMLElement>('pause-overlay');
const resultOverlay = byId<HTMLElement>('result-overlay');
const helpOverlay = byId<HTMLElement>('help-overlay');
const levelSelect = byId<HTMLElement>('level-select');
const bestScoreEl = byId<HTMLElement>('best-score');
const bestLevelEl = byId<HTMLElement>('best-level');
const syncNoteEl = byId<HTMLElement>('account-sync-note');
const resultTitleEl = byId<HTMLElement>('result-title');
const resultStarsEl = byId<HTMLElement>('result-stars');
const resultStatsEl = byId<HTMLElement>('result-stats');
const resultSyncEl = byId<HTMLElement>('result-sync');
const resultActionsEl = byId<HTMLElement>('result-actions');
const almanacEl = byId<HTMLElement>('almanac-plants');

const soundBtn = byId<HTMLButtonElement>('btn-sound');
const autoBtn = byId<HTMLButtonElement>('btn-auto');
const soundBarBtn = byId<HTMLButtonElement>('btn-sound-bar');
const autoBarBtn = byId<HTMLButtonElement>('btn-auto-bar');
const helpBarBtn = byId<HTMLButtonElement>('btn-help-bar');
const helpBtn2 = byId<HTMLButtonElement>('btn-help2');
const quickStartBtn = byId<HTMLButtonElement>('btn-quick-start');
const autoToggle = byId<HTMLInputElement>('toggle-autocollect');

const game = new PvzGame();
const renderer = new PvzRenderer(canvas, stage);

(window as unknown as { __pvzGame?: PvzGame }).__pvzGame = game;

let remoteStats: PvzStats | null = null;
let loggedIn = false;
let toastTimer = 0;

function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 1500);
}
game.onToast = showToast;

function mergedProgress(): PvzProgress {
  const local = PvzGame.loadLocalProgress();
  if (!remoteStats) return local;
  const stars: Record<number, number> = { ...local.stars };
  for (const [k, v] of Object.entries(remoteStats.stars)) {
    const id = Number(k);
    stars[id] = Math.max(stars[id] || 0, Number(v) || 0);
  }
  return {
    unlocked: Math.max(local.unlocked, remoteStats.unlocked || 1),
    best: Math.max(local.best, remoteStats.bestScore || 0),
    stars,
  };
}

function buildAlmanac(): void {
  almanacEl.innerHTML = ALL_PLANTS.map(id => {
    const def = PLANTS[id];
    return `<div class="almanac-item" title="${def.desc}">
      <img src="/games/pvz/assets/plants/${id}.webp" alt="${def.name}" loading="lazy">
      <span>${def.name}</span>
      <small>☀️ ${def.cost}</small>
    </div>`;
  }).join('');
}

function buildLevelSelect(): void {
  const progress = mergedProgress();
  levelSelect.innerHTML = '';
  LEVELS.forEach((lv, i) => {
    const locked = lv.id > progress.unlocked;
    const stars = progress.stars[lv.id] || 0;
    const card = document.createElement('div');
    card.className = `level-card${locked ? ' locked' : ''}`;
    card.dataset.levelId = String(lv.id);
    card.innerHTML = `
      <div class="lv-num">${lv.endless ? '♾️ ENDLESS' : `LEVEL ${lv.code}`}</div>
      <div class="lv-name">${locked ? '🔒 ' : ''}${lv.name}</div>
      <div class="lv-desc">${lv.desc}</div>
      <div class="lv-stars">${locked ? '未解锁' : (stars ? '⭐'.repeat(stars) + '☆'.repeat(3 - stars) : (lv.endless ? '随时挑战' : '未通关'))}</div>`;
    if (!locked) {
      card.addEventListener('click', () => { Sound.unlock(); Sound.click(); startGame(i); });
    }
    levelSelect.appendChild(card);
  });
  bestScoreEl.textContent = `${progress.best} 分`;
  bestLevelEl.textContent = `${Math.min(progress.unlocked, LEVELS.length)} 关`;
  syncNoteEl.textContent = loggedIn
    ? `已登录同步（累计 ${remoteStats?.games ?? 0} 局 · 通关 ${remoteStats?.wins ?? 0} 次）`
    : '本地存档（右上角登录后自动保存账号战绩）';
}

function showMenu(): void {
  game.state = 'menu';
  buildLevelSelect();
  menuOverlay.classList.remove('hidden');
  resultOverlay.classList.add('hidden');
  pauseOverlay.classList.add('hidden');
}

function startGame(idx: number): void {
  menuOverlay.classList.add('hidden');
  resultOverlay.classList.add('hidden');
  pauseOverlay.classList.add('hidden');
  helpOverlay.classList.add('hidden');
  renderer.resize();
  game.startLevel(idx);
}

function togglePause(): void {
  if (game.state === 'playing') game.state = 'paused';
  else if (game.state === 'paused') game.state = 'playing';
  else return;
  pauseOverlay.classList.toggle('hidden', game.state !== 'paused');
}
game.onPauseRequest = () => { Sound.unlock(); togglePause(); };

async function fetchStatus(): Promise<void> {
  try {
    const res = await fetch('/api/pvz/status', { credentials: 'same-origin' });
    if (!res.ok) return;
    const data = await res.json() as PvzStatusResponse;
    loggedIn = Boolean(data.loggedIn);
    remoteStats = data.stats ?? null;
    if (game.state === 'menu') buildLevelSelect();
  } catch { /* ignore network errors */ }
}

async function submitRun(payload: FinishPayload): Promise<void> {
  resultSyncEl.textContent = loggedIn ? '正在保存战绩到账号…' : '本地进度已保存（登录后可计入账号战绩）';
  if (!loggedIn) return;
  try {
    const runId = typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const res = await fetch('/api/pvz/result', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        run_id: runId,
        level_id: payload.level.id,
        won: payload.win,
        score: payload.score,
        stars: payload.stars,
        killed: payload.stats.killed,
        planted: payload.stats.planted,
        sun_collected: payload.stats.sunCollected,
        waves: payload.stats.waves,
        duration_ms: payload.durationMs,
      }),
    });
    if (!res.ok) {
      resultSyncEl.textContent = '战绩同步失败，本地进度已保留';
      return;
    }
    const data = await res.json() as PvzSubmitResponse;
    if (data.stats) remoteStats = data.stats;
    resultSyncEl.textContent = data.recorded ? '已计入你的账号战绩' : '本地进度已保存';
    window.accountUI?.refresh();
  } catch {
    resultSyncEl.textContent = '网络波动，本地进度已保留';
  }
}

game.onFinish = (payload: FinishPayload) => {
  resultTitleEl.textContent = payload.win ? '🎉 关卡通过！' : '💀 僵尸吃掉了你的脑子…';
  resultTitleEl.className = payload.win ? 'win' : 'lose';
  resultStarsEl.textContent = payload.win ? '⭐'.repeat(payload.stars) + '☆'.repeat(3 - payload.stars) : '';

  const s = payload.stats;
  resultStatsEl.innerHTML = `
    <div class="stat"><span>最终得分</span><strong>${payload.score}</strong></div>
    <div class="stat"><span>消灭僵尸</span><strong>${s.killed}</strong></div>
    <div class="stat"><span>种植植物</span><strong>${s.planted}</strong></div>
    <div class="stat"><span>收集阳光</span><strong>${s.sunCollected}</strong></div>
    <div class="stat"><span>抵挡波次</span><strong>${s.waves}</strong></div>
    <div class="stat"><span>用时</span><strong>${Math.floor(payload.durationMs / 1000)} 秒</strong></div>`;

  resultActionsEl.innerHTML = '';
  const mk = (label: string, cls: string, fn: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls ? `btn ${cls}` : 'btn';
    b.textContent = label;
    b.addEventListener('click', () => { Sound.unlock(); Sound.click(); fn(); });
    resultActionsEl.appendChild(b);
  };
  if (payload.win && game.levelIndex + 1 < LEVELS.length) {
    mk('进入下一关 →', 'primary', () => startGame(game.levelIndex + 1));
  }
  mk('重玩本关', payload.win ? '' : 'primary', () => startGame(game.levelIndex));
  mk('返回选关', '', () => {
    resultOverlay.classList.add('hidden');
    showMenu();
  });

  resultOverlay.classList.remove('hidden');
  void submitRun(payload);
};

function syncSettingsUI(): void {
  const sOn = Sound.isEnabled();
  const sLabel = sOn ? '🔊 音效：开' : '🔇 音效：关';
  soundBtn.textContent = sLabel;
  soundBarBtn.textContent = sLabel;
  soundBtn.classList.toggle('muted', !sOn);

  const aOn = game.autoCollect;
  const aLabel = aOn ? '☀️ 自动拾取：开' : '☀️ 自动拾取：关';
  autoBtn.textContent = aOn ? '☀️ 自动拾取阳光：开' : '☀️ 自动拾取阳光：关';
  autoBarBtn.textContent = aLabel;
  autoBtn.classList.toggle('active', aOn);
  autoBarBtn.classList.toggle('active', aOn);
  autoToggle.checked = aOn;
}

function setAuto(on: boolean): void {
  game.setAutoCollect(on);
  syncSettingsUI();
  showToast(on ? '已开启自动拾取阳光' : '已关闭自动拾取阳光');
}

const toggleSound = () => {
  Sound.unlock();
  Sound.setEnabled(!Sound.isEnabled());
  syncSettingsUI();
};

soundBtn.addEventListener('click', toggleSound);
soundBarBtn.addEventListener('click', toggleSound);
autoBtn.addEventListener('click', () => { Sound.unlock(); setAuto(!game.autoCollect); });
autoBarBtn.addEventListener('click', () => { Sound.unlock(); setAuto(!game.autoCollect); });
autoToggle.addEventListener('change', () => setAuto(autoToggle.checked));

const openHelp = () => {
  Sound.unlock();
  helpOverlay.classList.remove('hidden');
  if (game.state === 'playing') togglePause();
};
const closeHelp = () => helpOverlay.classList.add('hidden');

helpBarBtn.addEventListener('click', openHelp);
helpBtn2.addEventListener('click', openHelp);
quickStartBtn.addEventListener('click', () => {
  Sound.unlock();
  Sound.click();
  const p = mergedProgress();
  const nextIdx = Math.min(Math.max(0, p.unlocked - 1), LEVELS.length - 1);
  startGame(nextIdx);
});

helpOverlay.addEventListener('click', e => {
  const target = e.target as HTMLElement | null;
  if (target === helpOverlay || target?.dataset.act === 'close-help') closeHelp();
});

pauseOverlay.addEventListener('click', e => {
  const act = (e.target as HTMLElement | null)?.dataset.act;
  if (act === 'resume') togglePause();
  else if (act === 'restart') { pauseOverlay.classList.add('hidden'); startGame(game.levelIndex); }
  else if (act === 'menu') { pauseOverlay.classList.add('hidden'); showMenu(); }
});

canvas.addEventListener('pointerdown', e => {
  e.preventDefault();
  Sound.unlock();
  const { x, y } = renderer.toCanvasCoords(e.clientX, e.clientY);
  game.onPointerMove(x, y);
  game.onPointerDown(x, y);
});

canvas.addEventListener('pointermove', e => {
  const { x, y } = renderer.toCanvasCoords(e.clientX, e.clientY);
  game.onPointerMove(x, y);
});

canvas.addEventListener('pointerleave', () => { game.hover = null; });
canvas.addEventListener('contextmenu', e => {
  e.preventDefault();
  game.selected = null;
  game.shovelMode = false;
});

window.addEventListener('keydown', e => {
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA') return;
  const k = e.key.toLowerCase();

  if (k === ' ') {
    e.preventDefault();
    if (game.state === 'playing' || game.state === 'paused') togglePause();
    return;
  }
  if (k === 'escape') {
    if (!helpOverlay.classList.contains('hidden')) { closeHelp(); return; }
    if (game.state === 'playing') { game.selected = null; game.shovelMode = false; }
    return;
  }
  if (k === 's' && game.state === 'playing') { game.toggleShovel(); return; }
  if (k === 'g') { setAuto(!game.autoCollect); return; }
  if (k === 'h') { openHelp(); return; }

  if (game.state === 'playing' && game.level && /^[1-9]$/.test(k)) {
    const idx = parseInt(k, 10) - 1;
    const rects = seedRects(game.level.plants);
    if (rects[idx]) game.selectPlant(rects[idx].id);
  }
});

window.addEventListener('resize', () => renderer.resize());

window.accountUI?.onChange((user) => {
  loggedIn = Boolean(user);
  void fetchStatus();
});

buildAlmanac();
syncSettingsUI();
showMenu();
void fetchStatus();

let lastFrame = performance.now();
function loop(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  if (game.state === 'playing') game.step(dt);
  renderer.draw(game);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
