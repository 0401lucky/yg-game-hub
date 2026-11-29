import test from 'node:test';
import assert from 'node:assert/strict';
import { CFG, LEVELS, PLANTS, ZOMBIES, endlessWave, parseTypes } from '../../games/pvz/config.ts';
import { PvzGame } from '../../games/pvz/engine.ts';
import { Zombie } from '../../games/pvz/entities.ts';
import type { PvzStatusResponse, PvzSubmitResponse } from '../../games/pvz/protocol.ts';
import type { AccountStats } from '../../games/shared/protocol.ts';
import { startHub } from './helpers.ts';

test('植物大战僵尸引擎：种植、射杀、寒冰减速、樱桃炸弹、小推车与通关结算', () => {
  assert.equal(Object.keys(PLANTS).length, 9);
  assert.equal(Object.keys(ZOMBIES).length, 9);
  assert.equal(LEVELS.length, 5);
  assert.deepEqual(parseTypes('basic*2,cone*1'), ['basic', 'basic', 'cone']);
  assert(endlessWave(15, () => 0.5).types.length > 0);

  const game = new PvzGame();
  game.startLevel(0);
  game.sun = 500;

  // 种豌豆射手并放置同路普通僵尸，推进仿真至击杀
  game.selectPlant('peashooter');
  assert.equal(game.tryPlant(1, 2), true);
  assert.equal(game.stats.planted, 1);

  const z = new Zombie('basic', 2);
  z.x = CFG.HUD_W + CFG.CELL_W * 4;
  game.zombies.push(z);
  for (let i = 0; i < 600 && game.stats.killed === 0; i++) {
    game.step(0.05);
  }
  assert.equal(game.stats.killed, 1);

  // 樱桃炸弹秒杀范围内路障僵尸
  const cone = new Zombie('cone', 1);
  cone.x = CFG.HUD_W + CFG.CELL_W * 3 + 30;
  game.zombies.push(cone);
  game.selected = 'cherrybomb';
  assert.equal(game.tryPlant(3, 1), true);
  assert.equal(cone.dead, true);

  // 小推车保底：僵尸到达左侧触发小推车清空该行
  const row0 = new Zombie('basic', 0);
  row0.x = CFG.HUD_W - 8;
  game.zombies.push(row0);
  game.step(0.05);
  assert.equal(game.mowers[0].used, true);
  for (let i = 0; i < 40; i++) game.step(0.05);
  assert.equal(row0.dead, true);
  assert.equal(game.state, 'playing');

  // 所有波次放完且场上清空后判胜
  game.waveIndex = game.level!.waves.length;
  game.zombies = [];
  let finishedWin = false;
  game.onFinish = payload => { finishedWin = payload.win; };
  game.step(0.05);
  assert.equal(finishedWin, true);
  assert.equal(game.state, 'result');
});

test('植物大战僵尸 HTTP 与 SQLite：未登录拒绝写入、登录后记录战绩与幂等去重', async () => {
  const hub = await startHub();
  try {
    const anonStatus = await fetch(`${hub.base}/api/pvz/status`).then(r => r.json()) as PvzStatusResponse;
    assert.equal(anonStatus.loggedIn, false);
    assert.equal(anonStatus.stats, null);

    const anonSubmit = await fetch(`${hub.base}/api/pvz/result`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ run_id: 'pvz-anon-test-01', level_id: 1, won: true, score: 400, stars: 3, killed: 10, planted: 8, sun_collected: 500, waves: 5, duration_ms: 90000 }),
    });
    assert.equal(anonSubmit.status, 401);

    // 注册账号
    const reg = await fetch(`${hub.base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'pvz_tester', password: 'pvz-test-password', nickname: '戴夫邻居' }),
    });
    assert.equal(reg.status, 200);
    const cookie = reg.headers.getSetCookie()[0].split(';')[0];

    const payload = {
      run_id: 'pvz-run-12345678',
      level_id: 1,
      won: true,
      score: 680,
      stars: 3,
      killed: 15,
      planted: 12,
      sun_collected: 650,
      waves: 5,
      duration_ms: 112000,
    };

    const submit1 = await fetch(`${hub.base}/api/pvz/result`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(payload),
    });
    assert.equal(submit1.status, 200);
    const data1 = await submit1.json() as PvzSubmitResponse;
    assert.equal(data1.recorded, true);
    assert.equal(data1.stats?.games, 1);
    assert.equal(data1.stats?.wins, 1);
    assert.equal(data1.stats?.unlocked, 2);
    assert.equal(data1.stats?.stars[1], 3);
    assert.equal(data1.stats?.bestScore, 680);

    // 幂等重复提交不会多记一局
    const submit2 = await fetch(`${hub.base}/api/pvz/result`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(payload),
    });
    assert.equal(submit2.status, 200);
    const data2 = await submit2.json() as PvzSubmitResponse;
    assert.equal(data2.stats?.games, 1);

    // 校验共享账号总战绩包含 pvz
    const meStats = await fetch(`${hub.base}/api/me/stats`, { headers: { Cookie: cookie } }).then(r => r.json()) as { stats: AccountStats };
    assert.equal(meStats.stats.byGame.find(item => item.gameId === 'pvz')?.wins, 1);
  } finally {
    await hub.close();
  }
});
