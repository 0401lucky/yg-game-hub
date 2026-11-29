import crypto from 'node:crypto';
import express from 'express';
import type { Express, Request } from 'express';
import type { DailyStats } from '../../../backend/dailyStats.ts';
import type * as authModule from '../../../backend/auth.ts';
import { LEVELS } from '../config.ts';
import type { PvzStatusResponse, PvzSubmitResponse } from '../protocol.ts';

interface ServiceOptions {
  auth: typeof authModule;
  stats: DailyStats;
}

const RUN_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;

function clampInt(value: unknown, min: number, max: number): number | null {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  if (rounded < min || rounded > max) return null;
  return rounded;
}

export class PvzService {
  readonly auth: typeof authModule;
  readonly stats: DailyStats;
  private recentActivity = new Map<string, number>();

  constructor({ auth, stats }: ServiceOptions) {
    this.auth = auth;
    this.stats = stats;
  }

  touch(key: string): void {
    this.recentActivity.set(key, Date.now());
  }

  activeCount(): number {
    const cutoff = Date.now() - 5 * 60 * 1000;
    let count = 0;
    for (const ts of this.recentActivity.values()) if (ts >= cutoff) count++;
    return count;
  }

  prune(): number {
    const cutoff = Date.now() - 60 * 60 * 1000;
    let removed = 0;
    for (const [key, ts] of this.recentActivity) {
      if (ts < cutoff) { this.recentActivity.delete(key); removed++; }
    }
    return removed;
  }

  getStatus(req: Request): PvzStatusResponse {
    const user = this.auth.userFromCookieHeader(req.headers.cookie);
    if (!user) return { loggedIn: false, stats: null };
    this.touch(`user_${user.id}`);
    return { loggedIn: true, stats: this.auth.pvzStatsOf(user.id) };
  }

  submitResult(req: Request, body: Record<string, unknown>): { status: number; payload: PvzSubmitResponse | { error: string } } {
    const user = this.auth.userFromCookieHeader(req.headers.cookie);
    if (!user) return { status: 401, payload: { error: '请先登录账号再保存战绩' } };

    const runId = typeof body.run_id === 'string' && RUN_ID_RE.test(body.run_id)
      ? body.run_id
      : crypto.randomUUID();
    const levelId = clampInt(body.level_id, 1, LEVELS.length);
    const level = levelId ? LEVELS.find(l => l.id === levelId) : null;
    if (!level) return { status: 400, payload: { error: '关卡编号无效' } };

    const won = Boolean(body.won);
    const score = clampInt(body.score, 0, 10_000_000);
    const stars = clampInt(body.stars, 0, 3);
    const killed = clampInt(body.killed, 0, 100_000);
    const planted = clampInt(body.planted, 0, 100_000);
    const sunCollected = clampInt(body.sun_collected, 0, 10_000_000);
    const waves = clampInt(body.waves, 0, 10_000);
    const durationMs = clampInt(body.duration_ms, 0, 24 * 60 * 60 * 1000);

    if (score === null || stars === null || killed === null || planted === null ||
        sunCollected === null || waves === null || durationMs === null) {
      return { status: 400, payload: { error: '战绩参数无效' } };
    }

    const matchId = this.auth.recordPvzMatch({
      runId,
      userId: user.id,
      nickname: user.nickname || user.username || '庭院守卫',
      levelId: level.id,
      levelCode: level.code,
      endless: Boolean(level.endless),
      won,
      score,
      stars: won ? Math.max(1, stars) : 0,
      killed,
      planted,
      sunCollected,
      waves,
      durationMs,
    });

    this.touch(`user_${user.id}`);
    this.stats.recordPlayerConnected(`pvz_u_${user.id}`);
    this.stats.recordGameStarted();
    this.stats.recordGameFinished();

    return {
      status: 200,
      payload: {
        recorded: matchId !== null,
        stats: this.auth.pvzStatsOf(user.id),
      },
    };
  }
}

export function mountPvzRoutes(app: Express, options: ServiceOptions): PvzService {
  const service = new PvzService(options);
  const router = express.Router();
  router.use(express.json({ limit: '16kb' }));

  router.get('/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(service.getStatus(req));
  });

  router.post('/result', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body as Record<string, unknown>
      : {};
    const { status, payload } = service.submitResult(req, body);
    res.status(status).json(payload);
  });

  app.use('/api/pvz', router);
  return service;
}
