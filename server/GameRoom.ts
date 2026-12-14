import type { WebSocket } from 'ws';
import {
  CUP_MAX_CAPACITY,
  FIRE_RATE_HZ,
  MAX_PLAYERS,
  PENALTY_LOCKOUT_MS,
  PENALTY_POINTS,
  ROUND_DURATION_SEC,
  TEACHER_GRACE_MS,
  TICK_RATE_HZ,
  type RoomPhase,
  type TeacherState,
} from '../shared/constants.js';
import type { PlayerPublicState, RoomSnapshot, ServerMessage } from '../shared/protocol.js';
import { getSeatTransform } from '../shared/seats.js';
import { createProjectile, stepProjectile, type ServerProjectile } from './ballistics.js';

interface RoomPlayer {
  id: string;
  name: string;
  ws: WebSocket;
  seatIndex: number;
  score: number;
  yaw: number;
  pitch: number;
  isFiring: boolean;
  fireCooldown: number;
  lockedOutUntil: number;
  isHost: boolean;
}

export class GameRoom {
  readonly code: string;
  private players = new Map<string, RoomPlayer>();
  private phase: RoomPhase = 'LOBBY';
  private timeRemainingMs = ROUND_DURATION_SEC * 1000;
  private cupDroplets = 0;

  private teacherState: TeacherState = 'WRITING';
  private teacherStateTimerMs = 4500;
  private teacherLookingStartedAt = 0;

  private projectiles: ServerProjectile[] = [];
  private tickInterval: NodeJS.Timeout | null = null;
  private lastTickAt = Date.now();
  private onEmpty: (code: string) => void;

  constructor(code: string, onEmpty: (code: string) => void) {
    this.code = code;
    this.onEmpty = onEmpty;
  }

  get playerCount(): number {
    return this.players.size;
  }

  addPlayer(id: string, name: string, ws: WebSocket): RoomPlayer | null {
    if (this.players.size >= MAX_PLAYERS) {
      return null;
    }

    const usedSeats = new Set(Array.from(this.players.values()).map((p) => p.seatIndex));
    let seatIndex = 0;
    while (usedSeats.has(seatIndex) && seatIndex < MAX_PLAYERS) {
      seatIndex++;
    }

    const seat = getSeatTransform(seatIndex);
    const isHost = this.players.size === 0;
    const player: RoomPlayer = {
      id,
      name: name.trim().slice(0, 18) || `Élève ${seatIndex + 1}`,
      ws,
      seatIndex,
      score: 0,
      yaw: seat.baseYaw,
      pitch: 0.08,
      isFiring: false,
      fireCooldown: 0,
      lockedOutUntil: 0,
      isHost,
    };

    this.players.set(id, player);
    this.send(ws, {
      type: 'room_joined',
      playerId: id,
      seatIndex,
      snapshot: this.getSnapshot(),
    });
    this.broadcastSnapshot();
    return player;
  }

  removePlayer(id: string): void {
    const removed = this.players.delete(id);
    if (!removed) return;

    if (this.players.size === 0) {
      this.stopLoop();
      this.onEmpty(this.code);
      return;
    }

    // Reassign host if needed
    const hasHost = Array.from(this.players.values()).some((p) => p.isHost);
    if (!hasHost) {
      const next = this.players.values().next().value;
      if (next) next.isHost = true;
    }
    this.broadcastSnapshot();
  }

  startGame(requesterId: string): void {
    const player = this.players.get(requesterId);
    if (!player?.isHost) return;
    if (this.phase === 'PLAYING') return;

    this.resetRoundState();
    this.phase = 'PLAYING';
    this.startLoop();
    this.broadcastSnapshot();
  }

  restartGame(requesterId: string): void {
    const player = this.players.get(requesterId);
    if (!player?.isHost) return;

    this.resetRoundState();
    this.phase = 'PLAYING';
    this.startLoop();
    this.broadcastSnapshot();
  }

  handleInput(playerId: string, yaw: number, pitch: number, isFiring: boolean): void {
    const player = this.players.get(playerId);
    if (!player) return;

    const seat = getSeatTransform(player.seatIndex);
    // Clamp yaw around seat's baseYaw (+/- 75 deg) and pitch (-45..+65 deg)
    const maxYawOffset = (75 * Math.PI) / 180;
    const minYaw = seat.baseYaw - maxYawOffset;
    const maxYaw = seat.baseYaw + maxYawOffset;

    player.yaw = Math.max(minYaw, Math.min(maxYaw, yaw));
    player.pitch = Math.max(-0.78, Math.min(1.13, pitch));
    player.isFiring = this.phase === 'PLAYING' && isFiring;
  }

  private resetRoundState(): void {
    this.timeRemainingMs = ROUND_DURATION_SEC * 1000;
    this.cupDroplets = 0;
    this.projectiles = [];
    this.teacherState = 'WRITING';
    this.teacherStateTimerMs = this.randomRange(3500, 6200);
    this.teacherLookingStartedAt = 0;

    for (const p of this.players.values()) {
      const seat = getSeatTransform(p.seatIndex);
      p.score = 0;
      p.yaw = seat.baseYaw;
      p.pitch = 0.08;
      p.isFiring = false;
      p.fireCooldown = 0;
      p.lockedOutUntil = 0;
    }
  }

  private startLoop(): void {
    this.stopLoop();
    this.lastTickAt = Date.now();
    this.tickInterval = setInterval(() => this.tick(), 1000 / TICK_RATE_HZ);
  }

  private stopLoop(): void {
    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }
  }

  private tick(): void {
    if (this.phase !== 'PLAYING') return;

    const now = Date.now();
    const dtMs = Math.min(100, now - this.lastTickAt);
    const dt = dtMs / 1000;
    this.lastTickAt = now;

    // 1. Round timer
    this.timeRemainingMs = Math.max(0, this.timeRemainingMs - dtMs);
    if (this.timeRemainingMs <= 0 || this.cupDroplets >= CUP_MAX_CAPACITY) {
      this.phase = 'FINISHED';
      this.stopLoop();
      this.broadcastSnapshot();
      return;
    }

    // 2. Teacher state machine
    this.updateTeacher(dtMs, now);

    // 3. Player firing & teacher detection
    const fireInterval = 1 / FIRE_RATE_HZ;
    for (const p of this.players.values()) {
      p.fireCooldown = Math.max(0, p.fireCooldown - dt);
      const isLocked = now < p.lockedOutUntil;

      if (p.isFiring && !isLocked) {
        if (
          this.teacherState === 'LOOKING' &&
          now - this.teacherLookingStartedAt > TEACHER_GRACE_MS
        ) {
          p.lockedOutUntil = now + PENALTY_LOCKOUT_MS;
          p.score = Math.max(0, p.score - PENALTY_POINTS);
          p.isFiring = false;
          this.broadcast({
            type: 'penalty',
            playerId: p.id,
            reason: 'caught_by_teacher',
            lockoutMs: PENALTY_LOCKOUT_MS,
          });
          continue;
        }

        if (p.fireCooldown <= 0) {
          p.fireCooldown = fireInterval;
          const proj = createProjectile(p.id, p.seatIndex, p.yaw, p.pitch);
          this.projectiles.push(proj);
          this.broadcast({
            type: 'droplet_spawn',
            playerId: p.id,
            yaw: p.yaw,
            pitch: p.pitch,
          });
        }
      }
    }

    // 4. Step projectiles (sub-stepped for accurate cup collision)
    const subSteps = 3;
    const subDt = dt / subSteps;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      let done = false;
      for (let s = 0; s < subSteps; s++) {
        const res = stepProjectile(proj, subDt);
        if (res === 'hit_cup') {
          this.cupDroplets = Math.min(CUP_MAX_CAPACITY, this.cupDroplets + 1);
          const owner = this.players.get(proj.playerId);
          if (owner) {
            owner.score += 1;
          }
          this.broadcast({
            type: 'droplet_hit',
            playerId: proj.playerId,
            cupFillRatio: this.cupDroplets / CUP_MAX_CAPACITY,
          });
          done = true;
          break;
        }
        if (res === 'hit_teacher') {
          const owner = this.players.get(proj.playerId);
          const wokeUp = this.teacherState !== 'LOOKING';
          this.teacherState = 'LOOKING';
          if (wokeUp) {
            this.teacherLookingStartedAt = now;
          }
          this.teacherStateTimerMs = wokeUp
            ? this.randomRange(2500, 3600)
            : Math.max(this.teacherStateTimerMs, 2000);

          this.broadcast({
            type: 'teacher_hit',
            playerId: proj.playerId,
            playerName: owner?.name ?? 'Un élève',
            x: proj.x,
            y: proj.y,
            z: proj.z,
            wokeUp,
          });
          done = true;
          break;
        }
        if (res === 'expired') {
          done = true;
          break;
        }
      }
      if (done) {
        this.projectiles.splice(i, 1);
      }
    }

    this.broadcastSnapshot();
  }

  private updateTeacher(dtMs: number, now: number): void {
    this.teacherStateTimerMs -= dtMs;
    if (this.teacherStateTimerMs > 0) return;

    if (this.teacherState === 'WRITING') {
      this.teacherState = 'WARNING';
      this.teacherStateTimerMs = this.randomRange(850, 1250);
    } else if (this.teacherState === 'WARNING') {
      this.teacherState = 'LOOKING';
      this.teacherLookingStartedAt = now;
      this.teacherStateTimerMs = this.randomRange(2000, 3400);
    } else {
      this.teacherState = 'WRITING';
      this.teacherStateTimerMs = this.randomRange(3400, 6200);
    }
  }

  private randomRange(min: number, max: number): number {
    return min + Math.random() * (max - min);
  }

  getSnapshot(): RoomSnapshot {
    const now = Date.now();
    const players: PlayerPublicState[] = Array.from(this.players.values())
      .sort((a, b) => a.seatIndex - b.seatIndex)
      .map((p) => ({
        id: p.id,
        name: p.name,
        seatIndex: p.seatIndex,
        score: p.score,
        yaw: p.yaw,
        pitch: p.pitch,
        isFiring: p.isFiring,
        isLockedOut: now < p.lockedOutUntil,
        isHost: p.isHost,
      }));

    return {
      code: this.code,
      phase: this.phase,
      timeRemainingSec: Math.ceil(this.timeRemainingMs / 1000),
      cupFillRatio: this.cupDroplets / CUP_MAX_CAPACITY,
      cupDroplets: this.cupDroplets,
      teacherState: this.teacherState,
      players,
    };
  }

  private broadcastSnapshot(): void {
    this.broadcast({
      type: 'snapshot',
      snapshot: this.getSnapshot(),
    });
  }

  private broadcast(msg: ServerMessage): void {
    const raw = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (p.ws.readyState === p.ws.OPEN) {
        p.ws.send(raw);
      }
    }
  }

  private send(ws: WebSocket, msg: ServerMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }
}
