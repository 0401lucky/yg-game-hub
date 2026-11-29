import type { DatabaseSync } from 'node:sqlite';
import { LEVELS } from '../games/pvz/config.ts';
import type { PvzStats } from '../games/pvz/protocol.ts';

export function readPvzStats(db: DatabaseSync, userId: number): PvzStats {
  const summary = db.prepare(`
    SELECT COUNT(*) AS games,
           SUM(mp.is_winner) AS wins,
           MAX(p.score) AS best_score,
           MAX(CASE WHEN p.endless = 1 THEN p.waves ELSE 0 END) AS best_endless_waves,
           MAX(CASE WHEN mp.is_winner = 1 THEN p.level_id ELSE 0 END) AS max_won_level
    FROM match_players mp
    JOIN matches m ON m.id = mp.match_id
    JOIN pvz_results p ON p.match_id = m.id
    WHERE mp.user_id = ?
  `).get(userId);

  const starRows = db.prepare(`
    SELECT p.level_id AS level_id, MAX(p.stars) AS stars
    FROM match_players mp
    JOIN matches m ON m.id = mp.match_id
    JOIN pvz_results p ON p.match_id = m.id
    WHERE mp.user_id = ? AND mp.is_winner = 1
    GROUP BY p.level_id
  `).all(userId);

  const stars: Record<number, number> = {};
  for (const row of starRows) {
    stars[Number(row.level_id)] = Number(row.stars) || 0;
  }

  const recent = db.prepare(`
    SELECT p.*, m.duration_ms, m.ended_at, mp.is_winner
    FROM match_players mp
    JOIN matches m ON m.id = mp.match_id
    JOIN pvz_results p ON p.match_id = m.id
    WHERE mp.user_id = ?
    ORDER BY m.id DESC
    LIMIT 10
  `).all(userId);

  const maxWon = Number(summary?.max_won_level ?? 0);
  const unlocked = Math.max(1, Math.min(LEVELS.length, maxWon + 1));

  return {
    games: Number(summary?.games ?? 0),
    wins: Number(summary?.wins ?? 0),
    bestScore: Number(summary?.best_score ?? 0),
    bestEndlessWaves: Number(summary?.best_endless_waves ?? 0),
    unlocked,
    stars,
    recent: recent.map(row => ({
      id: String(row.run_id),
      levelId: Number(row.level_id),
      levelCode: String(row.level_code),
      endless: Boolean(row.endless),
      won: Boolean(row.is_winner),
      score: Number(row.score),
      stars: Number(row.stars),
      killed: Number(row.killed),
      planted: Number(row.planted),
      sunCollected: Number(row.sun_collected),
      waves: Number(row.waves),
      durationMs: Number(row.duration_ms ?? 0),
      endedAt: Date.parse(String(row.ended_at)),
    })),
  };
}
