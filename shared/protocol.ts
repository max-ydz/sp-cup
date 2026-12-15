import type { RoomPhase, TeacherDrinkAction, TeacherState } from './constants.js';
import type { RoomRules } from './rules.js';
import type { ActivePowerId, PlayerCosmetics, SkillId } from './skills.js';

export type RoundObjectiveKind =
  | 'FILL_CUP'
  | 'BONUS_TARGETS'
  | 'DEFEND_CUP'
  | 'SURVIVE_TEACHER';

export interface BonusTargetPos {
  id: string;
  x: number;
  y: number;
  z: number;
}

export interface RoundObjectiveState {
  kind: RoundObjectiveKind;
  title: string;
  subtitle: string;
  progress: number;
  goal: number;
  timeLeftSec?: number;
  bonusTargets: BonusTargetPos[];
}

export type ActiveClassroomEvent =
  | {
      type: 'pigeon';
      phase: 'FLYING' | 'DRINKING';
      x: number;
      y: number;
      z: number;
      yaw: number;
      hp: number;
      maxHp: number;
      hitPlayerIds: string[];
    }
  | {
      type: 'director';
      phase: 'INTRO' | 'RUNNING';
      x: number;
      y: number;
      z: number;
      yaw: number;
      remainingMs: number;
      jackpotHits: number;
      jackpotGoal: number;
    }
  | {
      type: 'creeper';
      phase: 'APPROACHING' | 'FUSE';
      x: number;
      y: number;
      z: number;
      yaw: number;
      fuseProgress: number; // 0..1
      defuseHits: number;
      defuseGoal: number;
    };

export interface MatchAward {
  category: 'precision' | 'combo' | 'coop' | 'stealth';
  title: string;
  playerName: string;
  valueLabel: string;
}

export interface PlayerPublicState {
  id: string;
  name: string;
  seatIndex: number;
  score: number;
  yaw: number;
  pitch: number;
  isFiring: boolean;
  isLockedOut: boolean;
  isHost: boolean;
  isSpectator: boolean;
  isConnected: boolean;
  libido: number;
  maxLibido: number;
  isExhausted: boolean;
  level: number;
  offeredSkills: SkillId[];
  shieldLevel: number;
  combo: number;
  multiplier: number;
  accuracyPct: number;
  activePower: ActivePowerId;
  powerCooldownMs: number;
  powerActiveMs: number;
  cosmetics: PlayerCosmetics;
}

export interface RoomSnapshot {
  code: string;
  phase: RoomPhase;
  timeRemainingSec: number;
  cupFillRatio: number; // 0..1
  cupDroplets: number;
  roundNumber: number;
  teacherState: TeacherState;
  teacherAction: TeacherDrinkAction;
  boardMemes: string[];
  activeEvent: ActiveClassroomEvent | null;
  rules: RoomRules;
  objective: RoundObjectiveState;
  rematchVoterIds: string[];
  rematchRequired: number;
  awards: MatchAward[];
  players: PlayerPublicState[];
}

export type ClientMessage =
  | { type: 'create_room'; name: string; reconnectToken?: string; cosmetics?: PlayerCosmetics }
  | { type: 'join_room'; code: string; name: string; reconnectToken?: string; cosmetics?: PlayerCosmetics }
  | { type: 'start_game' }
  | { type: 'restart_game' }
  | { type: 'leave_room' }
  | { type: 'choose_skill'; skillId: SkillId }
  | { type: 'vote_rules'; rules: Partial<RoomRules> }
  | { type: 'select_power'; powerId: ActivePowerId }
  | { type: 'activate_power' }
  | { type: 'toggle_spectator' }
  | { type: 'vote_rematch' }
  | { type: 'ping'; clientTs: number }
  | {
      type: 'player_input';
      yaw: number;
      pitch: number;
      isFiring: boolean;
    };

export type ScoreFeedKind =
  | 'cup'
  | 'perfect'
  | 'combo'
  | 'pvp'
  | 'teacher'
  | 'coop'
  | 'penalty';

export type ServerMessage =
  | {
      type: 'room_joined';
      playerId: string;
      seatIndex: number;
      reconnectToken: string;
      snapshot: RoomSnapshot;
    }
  | {
      type: 'snapshot';
      snapshot: RoomSnapshot;
    }
  | {
      type: 'droplet_spawn';
      playerId: string;
      yaw: number;
      pitch: number;
      speedMultiplier: number;
      homing?: boolean;
      focused?: boolean;
    }
  | {
      type: 'droplet_hit';
      playerId: string;
      cupFillRatio: number;
      perfect?: boolean;
      points?: number;
      multiplier?: number;
    }
  | {
      type: 'teacher_hit';
      playerId: string;
      playerName: string;
      x: number;
      y: number;
      z: number;
      wokeUp: boolean;
    }
  | {
      type: 'player_hit';
      attackerId: string;
      attackerName: string;
      victimId: string;
      x: number;
      y: number;
      z: number;
      blocked?: boolean;
    }
  | {
      type: 'teacher_drink';
      kind: 'random_sip' | 'full_cup';
      roundNumber: number;
    }
  | {
      type: 'event_notice';
      eventType: 'pigeon' | 'director' | 'creeper';
      outcome: 'started' | 'scared' | 'pigeon_drank' | 'director_left' | 'director_jackpot' | 'creeper_boom';
      message: string;
      x?: number;
      y?: number;
      z?: number;
    }
  | {
      type: 'score_feed';
      playerId: string;
      delta: number;
      label: string;
      kind: ScoreFeedKind;
    }
  | {
      type: 'power_activated';
      playerId: string;
      powerId: ActivePowerId;
    }
  | {
      type: 'penalty';
      playerId: string;
      reason: 'caught_by_teacher';
      lockoutMs: number;
    }
  | {
      type: 'pong';
      clientTs: number;
    }
  | {
      type: 'error';
      message: string;
    };
