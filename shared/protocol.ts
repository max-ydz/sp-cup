import type { RoomPhase, TeacherState } from './constants.js';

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
}

export interface RoomSnapshot {
  code: string;
  phase: RoomPhase;
  timeRemainingSec: number;
  cupFillRatio: number; // 0..1
  cupDroplets: number;
  teacherState: TeacherState;
  players: PlayerPublicState[];
}

export type ClientMessage =
  | { type: 'create_room'; name: string }
  | { type: 'join_room'; code: string; name: string }
  | { type: 'start_game' }
  | { type: 'restart_game' }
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
      type: 'penalty';
      playerId: string;
      reason: 'caught_by_teacher';
      lockoutMs: number;
    }
  | {
      type: 'error';
      message: string;
    };
