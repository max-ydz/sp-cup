export const GAME_TITLE = 'Sp..Cup';
export const MAX_PLAYERS = 12;

export const SEAT_RADIUS = 8.5;
export const SEAT_MIN_ANGLE_DEG = -72;
export const SEAT_MAX_ANGLE_DEG = 72;

export const PLAYER_EYE_HEIGHT = 1.35;

export const CUCUMBER_MUZZLE_OFFSET = {
  forward: 0.48,
  right: 0.22,
  down: 0.16,
} as const;

export const CUP_POS = {
  x: 0,
  y: 1.02,
  z: 0,
} as const;

export const CUP_RADIUS = 0.24;
export const CUP_HEIGHT = 0.44;
export const CUP_MAX_CAPACITY = 180;

export const TEACHER_POS = {
  x: 0,
  y: 0,
  z: -1.65,
} as const;

export const TEACHER_HIT_RADIUS = 0.36;
export const TEACHER_HIT_MIN_Y = 0.15;
export const TEACHER_HIT_MAX_Y = 2.12;

export const GRAVITY = 9.8;
export const PROJECTILE_SPEED = 11.4;
export const FIRE_RATE_HZ = 14;

export const ROUND_DURATION_SEC = 90;
export const PENALTY_LOCKOUT_MS = 2500;
export const PENALTY_POINTS = 8;
export const TEACHER_GRACE_MS = 160;
export const TICK_RATE_HZ = 20;

export type TeacherState = 'WRITING' | 'WARNING' | 'LOOKING';
export type RoomPhase = 'LOBBY' | 'PLAYING' | 'FINISHED';
