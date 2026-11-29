export type PlantId =
  | 'sunflower'
  | 'peashooter'
  | 'wallnut'
  | 'snowpea'
  | 'repeater'
  | 'cherrybomb'
  | 'jalapeno'
  | 'potatomine'
  | 'chomper';

export type ZombieId =
  | 'basic'
  | 'cone'
  | 'bucket'
  | 'pole'
  | 'newspaper'
  | 'screen'
  | 'football'
  | 'dancer'
  | 'gargantuar';

export type GamePhase = 'menu' | 'playing' | 'paused' | 'result';
export type ProjectileType = 'pea' | 'snow';

export interface PlantDef {
  id: PlantId;
  name: string;
  cost: number;
  cd: number;
  hp: number;
  tags: readonly string[];
  desc: string;
  produce?: number;
  damage?: number;
  rate?: number;
  shots?: number;
  projectile?: ProjectileType;
  blastRadius?: number;
  blastDamage?: number;
  burnDamage?: number;
  armTime?: number;
  chewTime?: number;
}

export interface ZombieDef {
  id: ZombieId;
  name: string;
  hp: number;
  speed: number;
  damage: number;
  attackRate: number;
  score: number;
  helmet?: boolean;
  canVault?: boolean;
  enrage?: number;
  summon?: boolean;
  smash?: boolean;
}

export interface WaveDef {
  at: number;
  types: string;
  big?: boolean;
}

export interface LevelDef {
  id: number;
  code: string;
  name: string;
  desc: string;
  plants: readonly PlantId[];
  sunStart: number;
  skySun: boolean;
  fog?: number;
  endless?: boolean;
  waves: readonly WaveDef[];
}

export interface PvzProgress {
  unlocked: number;
  best: number;
  stars: Record<number, number>;
}

export interface PvzRunRecord {
  id: string;
  levelId: number;
  levelCode: string;
  endless: boolean;
  won: boolean;
  score: number;
  stars: number;
  killed: number;
  planted: number;
  sunCollected: number;
  waves: number;
  durationMs: number;
  endedAt: number;
}

export interface PvzStats {
  games: number;
  wins: number;
  bestScore: number;
  bestEndlessWaves: number;
  unlocked: number;
  stars: Record<number, number>;
  recent: PvzRunRecord[];
}

export interface PvzAccountRecord {
  runId: string;
  userId: number;
  nickname: string;
  levelId: number;
  levelCode: string;
  endless: boolean;
  won: boolean;
  score: number;
  stars: number;
  killed: number;
  planted: number;
  sunCollected: number;
  waves: number;
  durationMs: number;
}

export interface PvzStatusResponse {
  loggedIn: boolean;
  stats: PvzStats | null;
}

export interface PvzSubmitResponse {
  recorded: boolean;
  stats: PvzStats | null;
}
