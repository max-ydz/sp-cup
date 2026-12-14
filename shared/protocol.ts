import type { RoomPhase, TeacherDrinkAction, TeacherState } from './constants.js';
import type { SkillId } from './skills.js';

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
    }
  | {
      type: 'creeper';
      phase: 'APPROACHING' | 'FUSE';
      x: number;
      y: number;
      z: number;
      yaw: number;
      fuseProgress: number; // 0..1
    };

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
  libido: number;
  maxLibido: number;
  isExhausted: boolean;
  level: number;
  offeredSkills: SkillId[];
  shieldLevel: number;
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
  players: PlayerPublicState[];
}

export type ClientMessage =
  | { type: 'create_room'; name: string }
  | { type: 'join_room'; code: string; name: string }
  | { type: 'start_game' }
  | { type: 'restart_game' }
  | { type: 'choose_skill'; skillId: SkillId }
  | {
      type: 'player_input';
      yaw: number;
      pitch: number;
      isFiring: boolean;
    };

export type ServerMessage =
  | {
      type: 'room_joined';
      playerId: string;
      seatIndex: number;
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
    }
  | {
      type: 'droplet_hit';
      playerId: string;
      cupFillRatio: number;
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
    }
  | {
      type: 'teacher_drink';
      kind: 'random_sip' | 'full_cup';
      roundNumber: number;
    }
  | {
      type: 'event_notice';
      eventType: 'pigeon' | 'director' | 'creeper';
      outcome: 'started' | 'scared' | 'pigeon_drank' | 'director_left' | 'creeper_boom';
      message: string;
      x?: number;
      y?: number;
      z?: number;
    }
  | {
      type: 'penalty';
      playerId: string;
      reason: 'caught_by_teacher';
      lockoutMs: number;
    }
  | {
      type: 'error';
      message: string;
    };
