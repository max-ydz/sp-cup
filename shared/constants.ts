export const GAME_TITLE = 'Sp..Cup';
export const MAX_PLAYERS = 12;

export const SEAT_RADIUS = 8.5;
export const SEAT_MIN_ANGLE_DEG = -72;
export const SEAT_MAX_ANGLE_DEG = 72;
export const MAX_YAW_OFFSET_DEG = 110;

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
export const CUP_MAX_CAPACITY = 100;

export const TEACHER_POS = {
  x: 0,
  y: 0,
  z: -1.65,
} as const;

export const TEACHER_HIT_RADIUS = 0.36;
export const TEACHER_HIT_MIN_Y = 0.15;
export const TEACHER_HIT_MAX_Y = 2.12;

export const STUDENT_HIT_RADIUS = 0.38;
export const STUDENT_HIT_MIN_Y = 0.45;
export const STUDENT_HIT_MAX_Y = 1.62;

export const PIGEON_HIT_RADIUS = 0.38;
export const DIRECTOR_HIT_RADIUS = 0.46;
export const DOOR_POS = {
  x: 5.4,
  y: 0,
  z: -2.9,
} as const;

export const BASE_MAX_LIBIDO = 100;
export const LIBIDO_DRAIN_PER_SEC = 28;
export const LIBIDO_REGEN_PER_SEC = 22;
export const LIBIDO_RESUME_THRESHOLD = 18;

export const GRAVITY = 9.8;
export const PROJECTILE_SPEED = 11.4;
export const FIRE_RATE_HZ = 14;

export const ROUND_DURATION_SEC = 90;
export const PENALTY_LOCKOUT_MS = 2500;
export const PENALTY_POINTS = 8;
export const TEACHER_GRACE_MS = 160;
export const TICK_RATE_HZ = 20;
export const RECONNECT_GRACE_MS = 45_000;
export const PERFECT_HIT_RADIUS_RATIO = 0.45;

export const COMBO_TIERS = [
  { hits: 35, mult: 3.0 },
  { hits: 22, mult: 2.5 },
  { hits: 12, mult: 2.0 },
  { hits: 5, mult: 1.5 },
] as const;

export const BONUS_TARGET_HIT_RADIUS = 0.42;
export const CREEPER_HIT_RADIUS = 0.48;

export type TeacherState = 'WRITING' | 'WARNING' | 'LOOKING';
export type TeacherDrinkAction = 'NONE' | 'DRINK_SIP' | 'DRINK_FULL';
export type RoomPhase = 'LOBBY' | 'PLAYING' | 'FINISHED';
