import { test, expect, capture, register } from './fixtures.ts';
import type { PvzStatusResponse } from '../../games/pvz/protocol.ts';

test('植物大战僵尸：菜单选关、厚涂素材加载、种植与暂停、图鉴与账号战绩', async ({ page }, info) => {
  await page.goto('/games/pvz/');
  await expect(page.locator('#menu-overlay')).toBeVisible();
  await expect(page.locator('.level-card')).toHaveCount(5);
  await capture(page, info, 'pvz-menu');

  // 打开图鉴并验证 9 种植物缩略图完整加载
  await page.locator('#btn-help2').click();
  await expect(page.locator('#help-overlay')).toBeVisible();
  await expect(page.locator('.almanac-item img')).toHaveCount(9);
  const broken = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLImageElement>('.almanac-item img'))
      .filter(img => !img.complete || img.naturalWidth === 0).length
  );
  expect(broken).toBe(0);
  await page.locator('[data-act="close-help"]').click();

  // 进入第一关并种一株向日葵 + 放一只僵尸用于画面验证
  await page.locator('.level-card[data-level-id="1"]').click();
  await expect(page.locator('#menu-overlay')).toBeHidden();

  const canvas = page.locator('#game');
  await expect(canvas).toBeVisible();

  await page.evaluate(() => {
    const g = (window as unknown as { __pvzGame?: {
      sun: number; selectPlant(id: string): void; tryPlant(c: number, r: number): boolean;
      spawnWave(expr: string): void; step(dt: number): void;
    } }).__pvzGame;
    if (!g) throw new Error('missing __pvzGame');
    g.sun = 500;
    g.selectPlant('sunflower'); g.tryPlant(0, 1);
    g.selectPlant('peashooter'); g.tryPlant(1, 1);
    g.selectPlant('snowpea'); g.tryPlant(1, 2);
    g.selectPlant('wallnut'); g.tryPlant(4, 1);
    g.selectPlant('chomper'); g.tryPlant(3, 3);
    g.spawnWave('basic*1,cone*1,bucket*1,football*1');
    for (let i = 0; i < 40; i++) g.step(0.05);
  });
  await page.waitForTimeout(300);
  await capture(page, info, 'pvz-playing');

  // 空格暂停与恢复
  await page.keyboard.press('Space');
  await expect(page.locator('#pause-overlay')).toBeVisible();
  await page.locator('[data-act="resume"]').click();
  await expect(page.locator('#pause-overlay')).toBeHidden();

  // 注册账号并触发通关结算，校验服务端同步
  await register(page, `pvz_${info.project.name}`);
  await page.evaluate(() => {
    const g = (window as unknown as { __pvzGame?: { finish(win: boolean): void } }).__pvzGame;
    g?.finish(true);
  });
  await expect(page.locator('#result-overlay')).toBeVisible();
  await expect(page.locator('#result-title')).toContainText('关卡通过');
  await expect(page.locator('#result-sync')).toContainText('已计入你的账号战绩');
  await capture(page, info, 'pvz-result');

  const status = await page.request.get('/api/pvz/status').then(r => r.json()) as PvzStatusResponse;
  expect(status.loggedIn).toBe(true);
  expect(status.stats?.wins).toBeGreaterThanOrEqual(1);
  expect(status.stats?.unlocked).toBeGreaterThanOrEqual(2);
});
