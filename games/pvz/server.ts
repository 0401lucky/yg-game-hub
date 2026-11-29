import type { GameContext, GameModule } from '../../backend/gameModule.ts';
import { mountPvzRoutes } from './server/service.ts';
import type { PvzService } from './server/service.ts';

export function createGameModule(context: GameContext): GameModule {
  let service: PvzService;
  return {
    id: 'pvz',
    websocketPaths: [],
    registerHttp(app) {
      service = mountPvzRoutes(app, { auth: context.auth, stats: context.stats });
    },
    getOverview() {
      const active = service.activeCount();
      return {
        rooms: [],
        onlineUsers: [],
        savedSessions: active,
        activeGames: active,
        pendingCleanup: 0,
      };
    },
    cleanup() {
      return { sessions: service.prune(), rooms: 0, connections: 0 };
    },
  };
}
