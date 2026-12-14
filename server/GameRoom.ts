import type { WebSocket } from 'ws';
import {
  BASE_MAX_LIBIDO,
  CUP_MAX_CAPACITY,
  CUP_POS,
  DIRECTOR_HIT_RADIUS,
  DOOR_POS,
  FIRE_RATE_HZ,
  LIBIDO_DRAIN_PER_SEC,
  LIBIDO_REGEN_PER_SEC,
  LIBIDO_RESUME_THRESHOLD,
  MAX_PLAYERS,
  MAX_YAW_OFFSET_DEG,
  PENALTY_LOCKOUT_MS,
  PENALTY_POINTS,
  PIGEON_HIT_RADIUS,
  ROUND_DURATION_SEC,
  STUDENT_HIT_MAX_Y,
  STUDENT_HIT_MIN_Y,
  STUDENT_HIT_RADIUS,
  TEACHER_GRACE_MS,
  TICK_RATE_HZ,
  type RoomPhase,
  type TeacherDrinkAction,
  type TeacherState,
} from '../shared/constants.js';
import type {
  ActiveClassroomEvent,
  PlayerPublicState,
  RoomSnapshot,
  ServerMessage,
} from '../shared/protocol.js';
import { getSeatTransform } from '../shared/seats.js';
import { pickThreeRandomSkills, type SkillId } from '../shared/skills.js';
import {
  createProjectile,
  stepProjectile,
  type DynamicHitTarget,
  type ServerProjectile,
} from './ballistics.js';
import { pickRandomBoardMemes } from './MemeRegistry.js';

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
  libido: number;
  isExhausted: boolean;
  level: number;
  skills: Partial<Record<SkillId, number>>;
  offeredSkills: SkillId[];
}

type InternalEvent =
  | {
      type: 'pigeon';
      phase: 'FLYING' | 'DRINKING';
      elapsedMs: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      hp: number;
      maxHp: number;
      hitPlayerIds: Set<string>;
    }
  | {
      type: 'director';
      phase: 'INTRO' | 'RUNNING';
      elapsedMs: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      targetX: number;
      targetZ: number;
    }
  | {
      type: 'creeper';
      phase: 'APPROACHING' | 'FUSE';
      elapsedMs: number;
      x: number;
      y: number;
      z: number;
      yaw: number;
      fuseProgress: number;
    };

export class GameRoom {
  readonly code: string;
  private players = new Map<string, RoomPlayer>();
  private phase: RoomPhase = 'LOBBY';
  private timeRemainingMs = ROUND_DURATION_SEC * 1000;
  private cupDroplets = 0;
  private roundNumber = 1;

  private teacherState: TeacherState = 'WRITING';
  private teacherStateTimerMs = 4500;
  private teacherLookingStartedAt = 0;
  private teacherAction: TeacherDrinkAction = 'NONE';
  private teacherDrinkTimerMs = 0;

  private sipScheduleMs: number[] = [];
  private boardMemes: string[] = pickRandomBoardMemes(3);

  private activeEvent: InternalEvent | null = null;
  private nextPigeonAtMs = 15000;
  private directorScheduledAtMs: number | null = null;
  private creeperTriggered = false;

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
      libido: BASE_MAX_LIBIDO,
      isExhausted: false,
      level: 0,
      skills: {},
      offeredSkills: [],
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

  chooseSkill(playerId: string, skillId: SkillId): boolean {
    const player = this.players.get(playerId);
    if (!player || this.phase !== 'PLAYING') return false;
    if (!player.offeredSkills.includes(skillId)) return false;

    player.skills[skillId] = (player.skills[skillId] ?? 0) + 1;
    player.level += 1;
    player.offeredSkills = [];

    if (skillId === 'libido_max') {
      player.libido = Math.min(this.getMaxLibido(player), player.libido + 30);
    }

    this.broadcastSnapshot();
    return true;
  }

  handleInput(playerId: string, yaw: number, pitch: number, isFiring: boolean): void {
    const player = this.players.get(playerId);
    if (!player) return;

    const seat = getSeatTransform(player.seatIndex);
    const maxYawOffset = (MAX_YAW_OFFSET_DEG * Math.PI) / 180;
    const minYaw = seat.baseYaw - maxYawOffset;
    const maxYaw = seat.baseYaw + maxYawOffset;

    player.yaw = Math.max(minYaw, Math.min(maxYaw, yaw));
    player.pitch = Math.max(-0.78, Math.min(1.13, pitch));
    player.isFiring = this.phase === 'PLAYING' && isFiring;
  }

  /** Test & simulation helper: initializes match state without starting setInterval. */
  startForTest(): void {
    this.resetRoundState();
    this.phase = 'PLAYING';
  }

  /** Test & simulation helper: advances game simulation by dtMs without real-time timer. */
  stepSimulationForTest(dtMs: number, now = Date.now()): void {
    this.phase = 'PLAYING';
    this.runTick(dtMs, now);
  }

  /** Test helper: sets cup droplets directly. */
  setCupDropletsForTest(count: number): void {
    this.cupDroplets = count;
  }

  /** Test helper: sets round number directly. */
  setRoundForTest(round: number): void {
    this.roundNumber = round;
  }

  private getMaxLibido(p: RoomPlayer): number {
    return BASE_MAX_LIBIDO + (p.skills.libido_max ?? 0) * 30;
  }

  private resetRoundState(): void {
    this.timeRemainingMs = ROUND_DURATION_SEC * 1000;
    this.cupDroplets = 0;
    this.roundNumber = 1;
    this.projectiles = [];
    this.teacherState = 'WRITING';
    this.teacherStateTimerMs = this.randomRange(3500, 6200);
    this.teacherLookingStartedAt = 0;
    this.teacherAction = 'NONE';
    this.teacherDrinkTimerMs = 0;
    this.boardMemes = pickRandomBoardMemes(3);

    // Pre-schedule 2 to 4 random teacher sips across 15s..78s elapsed
    const sipCount = 2 + Math.floor(Math.random() * 3);
    this.sipScheduleMs = [];
    const span = 63000 / sipCount;
    for (let i = 0; i < sipCount; i++) {
      const t = 15000 + i * span + this.randomRange(0.15 * span, 0.85 * span);
      this.sipScheduleMs.push(t);
    }

    this.activeEvent = null;
    this.nextPigeonAtMs = this.randomRange(11000, 19000);
    // Rare Director Alex event (~45% chance per match)
    this.directorScheduledAtMs = Math.random() < 0.45 ? this.randomRange(30000, 62000) : null;
    this.creeperTriggered = false;

    for (const p of this.players.values()) {
      const seat = getSeatTransform(p.seatIndex);
      p.score = 0;
      p.yaw = seat.baseYaw;
      p.pitch = 0.08;
      p.isFiring = false;
      p.fireCooldown = 0;
      p.lockedOutUntil = 0;
      p.libido = BASE_MAX_LIBIDO;
      p.isExhausted = false;
      p.level = 0;
      p.skills = {};
      p.offeredSkills = [];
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
    this.lastTickAt = now;
    this.runTick(dtMs, now);
    this.broadcastSnapshot();
  }

  private runTick(dtMs: number, now: number): void {
    if (this.phase !== 'PLAYING') return;
    const dt = dtMs / 1000;

    // 1. Round timer — ONLY 90s ends the match
    this.timeRemainingMs = Math.max(0, this.timeRemainingMs - dtMs);
    if (this.timeRemainingMs <= 0) {
      this.phase = 'FINISHED';
      this.stopLoop();
      return;
    }

    const elapsedMs = ROUND_DURATION_SEC * 1000 - this.timeRemainingMs;

    // 2. Teacher drink timers & random sips
    if (this.teacherAction !== 'NONE') {
      this.teacherDrinkTimerMs -= dtMs;
      if (this.teacherDrinkTimerMs <= 0) {
        this.teacherAction = 'NONE';
        this.teacherDrinkTimerMs = 0;
      }
    } else if (this.sipScheduleMs.length > 0 && elapsedMs >= this.sipScheduleMs[0]) {
      this.sipScheduleMs.shift();
      this.triggerRandomSip();
    }

    // 3. Teacher state machine (paused while drinking)
    if (this.teacherAction === 'NONE') {
      this.updateTeacher(dtMs, now);
    }

    // 4. Classroom events (Creeper from Round 3+, Director rare, Pigeon)
    this.updateEvents(dtMs, elapsedMs);

    // 5. Player Libido & Firing
    for (const p of this.players.values()) {
      p.fireCooldown = Math.max(0, p.fireCooldown - dt);
      const isLocked = now < p.lockedOutUntil;
      const maxLib = this.getMaxLibido(p);

      const wantsToFire = p.isFiring && !isLocked && !p.isExhausted;

      if (wantsToFire) {
        if (
          this.teacherAction === 'NONE' &&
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

        // Drain libido while actively firing
        p.libido = Math.max(0, p.libido - LIBIDO_DRAIN_PER_SEC * dt);
        if (p.libido <= 0) {
          p.libido = 0;
          p.isExhausted = true;
          p.isFiring = false;
        }

        const fireRate = FIRE_RATE_HZ * (1 + 0.22 * (p.skills.fire_rate ?? 0));
        if (p.fireCooldown <= 0 && !p.isExhausted) {
          p.fireCooldown = 1 / fireRate;
          const speedMult =
            (0.82 + 0.18 * Math.min(1.5, p.libido / BASE_MAX_LIBIDO)) *
            (1 + 0.1 * (p.skills.pressure ?? 0));

          this.spawnShot(p, p.yaw, p.pitch, speedMult);
          if ((p.skills.double_shot ?? 0) > 0) {
            this.spawnShot(p, p.yaw + 0.022, p.pitch + 0.015, speedMult);
          }
        }
      } else {
        // Regenerate libido when not firing
        const regenRate = LIBIDO_REGEN_PER_SEC * (1 + 0.45 * (p.skills.libido_regen ?? 0));
        p.libido = Math.min(maxLib, p.libido + regenRate * dt);
        if (p.isExhausted && p.libido >= LIBIDO_RESUME_THRESHOLD) {
          p.isExhausted = false;
        }
      }
    }

    // 6. Build dynamic hit targets (other students + pigeon + director)
    const targets: DynamicHitTarget[] = [];
    for (const p of this.players.values()) {
      const seat = getSeatTransform(p.seatIndex);
      targets.push({
        kind: 'hit_player',
        id: p.id,
        x: seat.x,
        z: seat.z,
        minY: STUDENT_HIT_MIN_Y,
        maxY: STUDENT_HIT_MAX_Y,
        radius: STUDENT_HIT_RADIUS,
      });
    }
    if (this.activeEvent?.type === 'pigeon') {
      targets.push({
        kind: 'hit_pigeon',
        id: 'pigeon',
        x: this.activeEvent.x,
        z: this.activeEvent.z,
        minY: this.activeEvent.y - 0.32,
        maxY: this.activeEvent.y + 0.32,
        radius: PIGEON_HIT_RADIUS,
      });
    } else if (this.activeEvent?.type === 'director' && this.activeEvent.phase === 'RUNNING') {
      targets.push({
        kind: 'hit_director',
        id: 'director',
        x: this.activeEvent.x,
        z: this.activeEvent.z,
        minY: 0.1,
        maxY: 1.95,
        radius: DIRECTOR_HIT_RADIUS,
      });
    }

    // 7. Step projectiles (sub-stepped for accurate cup/target collision)
    const subSteps = 3;
    const subDt = dt / subSteps;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      let done = false;
      for (let s = 0; s < subSteps; s++) {
        const res = stepProjectile(proj, subDt, targets);

        if (res === 'hit_cup') {
          this.cupDroplets += 1;
          const owner = this.players.get(proj.playerId);
          if (owner) {
            owner.score += 1;
          }
          this.broadcast({
            type: 'droplet_hit',
            playerId: proj.playerId,
            cupFillRatio: Math.min(1, this.cupDroplets / CUP_MAX_CAPACITY),
          });
          if (this.cupDroplets >= CUP_MAX_CAPACITY) {
            this.handleFullCupDrink();
          }
          done = true;
          break;
        }

        if (res === 'hit_teacher') {
          const owner = this.players.get(proj.playerId);
          const wokeUp = this.teacherState !== 'LOOKING';
          this.teacherState = 'LOOKING';
          this.teacherAction = 'NONE';
          this.teacherDrinkTimerMs = 0;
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

        if (typeof res === 'object') {
          if (res.kind === 'hit_player') {
            const attacker = this.players.get(proj.playerId);
            this.broadcast({
              type: 'player_hit',
              attackerId: proj.playerId,
              attackerName: attacker?.name ?? 'Un élève',
              victimId: res.targetId,
              x: proj.x,
              y: proj.y,
              z: proj.z,
            });
          } else if (res.kind === 'hit_pigeon' && this.activeEvent?.type === 'pigeon') {
            const owner = this.players.get(proj.playerId);
            if (owner) owner.score += 3;
            this.activeEvent.hitPlayerIds.add(proj.playerId);
            this.activeEvent.hp -= 1;
            if (this.activeEvent.hp <= 0) {
              this.activeEvent = null;
              this.nextPigeonAtMs = elapsedMs + this.randomRange(20000, 30000);
              this.broadcast({
                type: 'event_notice',
                eventType: 'pigeon',
                outcome: 'scared',
                message: `${owner?.name ?? 'Un élève'} a chassé le pigeon !`,
              });
            }
          } else if (res.kind === 'hit_director' && this.activeEvent?.type === 'director') {
            const owner = this.players.get(proj.playerId);
            if (owner) owner.score += 4;
          }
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
  }

  private spawnShot(p: RoomPlayer, yaw: number, pitch: number, speedMultiplier: number): void {
    const proj = createProjectile(p.id, p.seatIndex, yaw, pitch, speedMultClamp(speedMultiplier));
    this.projectiles.push(proj);
    this.broadcast({
      type: 'droplet_spawn',
      playerId: p.id,
      yaw,
      pitch,
      speedMultiplier,
    });
  }

  private triggerRandomSip(): void {
    this.teacherAction = 'DRINK_SIP';
    this.teacherDrinkTimerMs = 2000;
    this.teacherState = 'WRITING';
    this.cupDroplets = Math.floor(this.cupDroplets * 0.65);

    for (const p of this.players.values()) {
      if (p.score > 0) {
        const shieldMult = Math.max(0.35, 1 - (p.skills.sniper_shield ?? 0) * 0.35);
        const loss = Math.max(3, Math.round(p.score * 0.18 * shieldMult));
        p.score = Math.max(0, p.score - loss);
      }
    }

    this.broadcast({
      type: 'teacher_drink',
      kind: 'random_sip',
      roundNumber: this.roundNumber,
    });
  }

  private handleFullCupDrink(): void {
    this.teacherAction = 'DRINK_FULL';
    this.teacherDrinkTimerMs = 2200;
    this.teacherState = 'WRITING';
    this.cupDroplets = 0;
    this.roundNumber += 1;

    for (const p of this.players.values()) {
      if (p.offeredSkills.length === 0) {
        p.offeredSkills = pickThreeRandomSkills();
      }
    }

    this.broadcast({
      type: 'teacher_drink',
      kind: 'full_cup',
      roundNumber: this.roundNumber,
    });
  }

  private updateEvents(dtMs: number, elapsedMs: number): void {
    const dt = dtMs / 1000;

    if (!this.activeEvent) {
      // Priority 1: Creeper once per match, ONLY starting from round 3+
      if (this.roundNumber >= 3 && !this.creeperTriggered) {
        this.creeperTriggered = true;
        this.activeEvent = {
          type: 'creeper',
          phase: 'APPROACHING',
          elapsedMs: 0,
          x: DOOR_POS.x,
          y: 0,
          z: DOOR_POS.z,
          yaw: Math.atan2(-DOOR_POS.x, 2.2 - DOOR_POS.z),
          fuseProgress: 0,
        };
        this.broadcast({
          type: 'event_notice',
          eventType: 'creeper',
          outcome: 'started',
          message: 'Un Creeper entre dans la classe !',
        });
        return;
      }

      // Priority 2: Rare Director Alex event
      if (this.directorScheduledAtMs !== null && elapsedMs >= this.directorScheduledAtMs) {
        this.directorScheduledAtMs = null;
        this.activeEvent = {
          type: 'director',
          phase: 'INTRO',
          elapsedMs: 0,
          x: DOOR_POS.x,
          y: 0,
          z: DOOR_POS.z,
          yaw: 0,
          targetX: -4.0,
          targetZ: 1.5,
        };
        this.broadcast({
          type: 'event_notice',
          eventType: 'director',
          outcome: 'started',
          message: 'LA DIRECTRICE DÉBARQUE ! (+4 pts par tir)',
        });
        return;
      }

      // Priority 3: Pigeon event
      if (elapsedMs >= this.nextPigeonAtMs) {
        this.activeEvent = {
          type: 'pigeon',
          phase: 'FLYING',
          elapsedMs: 0,
          x: -9.5,
          y: 3.1,
          z: -1.0,
          yaw: Math.PI / 2,
          hp: Math.max(4, Math.min(10, this.players.size * 3 + 2)),
          maxHp: Math.max(4, Math.min(10, this.players.size * 3 + 2)),
          hitPlayerIds: new Set<string>(),
        };
        this.broadcast({
          type: 'event_notice',
          eventType: 'pigeon',
          outcome: 'started',
          message: 'Un pigeon vole vers le verre ! Tirez-lui dessus !',
        });
      }
      return;
    }

    // Update active event
    this.activeEvent.elapsedMs += dtMs;

    if (this.activeEvent.type === 'pigeon') {
      const ev = this.activeEvent;
      if (ev.phase === 'FLYING') {
        const t = ev.elapsedMs / 1000;
        const prevX = ev.x;
        const prevZ = ev.z;
        ev.x = Math.sin(t * 1.5) * 4.6;
        ev.y = 2.55 + Math.sin(t * 3.1) * 0.42;
        ev.z = -0.3 + Math.cos(t * 1.15) * 2.1;
        ev.yaw = Math.atan2(ev.x - prevX, ev.z - prevZ);
        if (ev.elapsedMs >= 5500) {
          ev.phase = 'DRINKING';
          ev.elapsedMs = 0;
          ev.x = 0.14;
          ev.y = CUP_POS.y + 0.46;
          ev.z = -0.06;
          ev.yaw = -0.5;
        }
      } else if (ev.elapsedMs >= 3500) {
        // Pigeon drank from the cup! Penalize players who didn't shoot it
        this.cupDroplets = Math.floor(this.cupDroplets * 0.75);
        for (const p of this.players.values()) {
          if (!ev.hitPlayerIds.has(p.id)) {
            const shieldMult = Math.max(0.35, 1 - (p.skills.sniper_shield ?? 0) * 0.35);
            p.score = Math.max(0, p.score - Math.round(12 * shieldMult));
          }
        }
        this.activeEvent = null;
        this.nextPigeonAtMs = elapsedMs + this.randomRange(20000, 30000);
        this.broadcast({
          type: 'event_notice',
          eventType: 'pigeon',
          outcome: 'pigeon_drank',
          message: 'Le pigeon a bu dans le verre ! (-12 pts aux retardataires)',
        });
      }
      return;
    }

    if (this.activeEvent.type === 'director') {
      const ev = this.activeEvent;
      if (ev.phase === 'INTRO') {
        if (ev.elapsedMs >= 2200) {
          ev.phase = 'RUNNING';
          ev.elapsedMs = 0;
        }
        return;
      }

      // Fast zig-zag sprint across classroom
      const dx = ev.targetX - ev.x;
      const dz = ev.targetZ - ev.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.45) {
        ev.targetX = this.randomRange(-5.2, 5.2);
        ev.targetZ = this.randomRange(-2.0, 2.5);
      } else {
        const speed = 4.8;
        ev.x += (dx / dist) * speed * dt;
        ev.z += (dz / dist) * speed * dt;
        ev.yaw = Math.atan2(dx, dz);
      }

      if (ev.elapsedMs >= 8500) {
        this.activeEvent = null;
        this.broadcast({
          type: 'event_notice',
          eventType: 'director',
          outcome: 'director_left',
          message: 'La directrice a quitté la salle !',
        });
      }
      return;
    }

    if (this.activeEvent.type === 'creeper') {
      const ev = this.activeEvent;
      if (ev.phase === 'APPROACHING') {
        const progress = Math.min(1, ev.elapsedMs / 3500);
        ev.x = DOOR_POS.x + (0 - DOOR_POS.x) * progress;
        ev.z = DOOR_POS.z + (2.2 - DOOR_POS.z) * progress;
        ev.yaw = Math.atan2(-DOOR_POS.x, 2.2 - DOOR_POS.z);
        if (progress >= 1) {
          ev.phase = 'FUSE';
          ev.elapsedMs = 0;
          ev.yaw = 0;
        }
      } else {
        ev.fuseProgress = Math.min(1, ev.elapsedMs / 1600);
        if (ev.fuseProgress >= 1) {
          const bx = ev.x;
          const bz = ev.z;
          this.activeEvent = null;
          // Explosion resets every player's level & skills to 0!
          for (const p of this.players.values()) {
            p.level = 0;
            p.skills = {};
            p.offeredSkills = [];
            p.libido = Math.min(p.libido, BASE_MAX_LIBIDO);
          }
          this.broadcast({
            type: 'event_notice',
            eventType: 'creeper',
            outcome: 'creeper_boom',
            message: 'BOOM ! Le Creeper remet tous les niveaux à 0 !',
            x: bx,
            y: 0.9,
            z: bz,
          });
        }
      }
    }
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

  private serializeEvent(): ActiveClassroomEvent | null {
    if (!this.activeEvent) return null;
    if (this.activeEvent.type === 'pigeon') {
      return {
        type: 'pigeon',
        phase: this.activeEvent.phase,
        x: this.activeEvent.x,
        y: this.activeEvent.y,
        z: this.activeEvent.z,
        yaw: this.activeEvent.yaw,
        hp: this.activeEvent.hp,
        maxHp: this.activeEvent.maxHp,
        hitPlayerIds: Array.from(this.activeEvent.hitPlayerIds),
      };
    }
    if (this.activeEvent.type === 'director') {
      return {
        type: 'director',
        phase: this.activeEvent.phase,
        x: this.activeEvent.x,
        y: this.activeEvent.y,
        z: this.activeEvent.z,
        yaw: this.activeEvent.yaw,
        remainingMs: Math.max(0, 8500 - this.activeEvent.elapsedMs),
      };
    }
    return {
      type: 'creeper',
      phase: this.activeEvent.phase,
      x: this.activeEvent.x,
      y: this.activeEvent.y,
      z: this.activeEvent.z,
      yaw: this.activeEvent.yaw,
      fuseProgress: this.activeEvent.fuseProgress,
    };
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
        libido: Math.round(p.libido),
        maxLibido: this.getMaxLibido(p),
        isExhausted: p.isExhausted,
        level: p.level,
        offeredSkills: p.offeredSkills,
        shieldLevel: p.skills.sniper_shield ?? 0,
      }));

    return {
      code: this.code,
      phase: this.phase,
      timeRemainingSec: Math.ceil(this.timeRemainingMs / 1000),
      cupFillRatio: Math.min(1, this.cupDroplets / CUP_MAX_CAPACITY),
      cupDroplets: this.cupDroplets,
      roundNumber: this.roundNumber,
      teacherState: this.teacherState,
      teacherAction: this.teacherAction,
      boardMemes: this.boardMemes,
      activeEvent: this.serializeEvent(),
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

function speedMultClamp(val: number): number {
  return Math.max(0.6, Math.min(1.6, val));
}
