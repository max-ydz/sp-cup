import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  BASE_MAX_LIBIDO,
  BONUS_TARGET_HIT_RADIUS,
  COMBO_TIERS,
  CREEPER_HIT_RADIUS,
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
  RECONNECT_GRACE_MS,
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
  BonusTargetPos,
  MatchAward,
  PlayerPublicState,
  RoomSnapshot,
  RoundObjectiveKind,
  RoundObjectiveState,
  ScoreFeedKind,
  ServerMessage,
} from '../shared/protocol.js';
import {
  DEFAULT_ROOM_RULES,
  resolveMajorityRules,
  sanitizePartialRules,
  type RoomRules,
} from '../shared/rules.js';
import { getSeatTransform } from '../shared/seats.js';
import {
  DEFAULT_COSMETICS,
  POWER_CATALOG,
  pickThreeRandomSkills,
  type ActivePowerId,
  type PlayerCosmetics,
  type SkillId,
} from '../shared/skills.js';
import {
  createProjectile,
  stepProjectile,
  type DynamicHitTarget,
  type ServerProjectile,
} from './ballistics.js';
import { pickRandomBoardMemes } from './MemeRegistry.js';

interface RoomPlayer {
  id: string;
  reconnectToken: string;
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
  isSpectator: boolean;
  disconnectedAt: number | null;
  libido: number;
  isExhausted: boolean;
  level: number;
  skills: Partial<Record<SkillId, number>>;
  offeredSkills: SkillId[];
  combo: number;
  bestCombo: number;
  consecutiveMisses: number;
  shotsFired: number;
  shotsHit: number;
  perfectShots: number;
  coopContribution: number;
  timesCaught: number;
  caughtThisRound: boolean;
  activePower: ActivePowerId;
  powerCooldownUntil: number;
  powerActiveUntil: number;
  cosmetics: PlayerCosmetics;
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
      jackpotHits: number;
      jackpotGoal: number;
      jackpotAwarded: boolean;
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
      defuseHits: number;
      defuseGoal: number;
    };

interface InternalBonusTarget extends BonusTargetPos {
  baseX: number;
  baseY: number;
  phaseOffset: number;
}

export class GameRoom {
  readonly code: string;
  private players = new Map<string, RoomPlayer>();
  private phase: RoomPhase = 'LOBBY';
  private timeRemainingMs = ROUND_DURATION_SEC * 1000;
  private cupDroplets = 0;
  private roundNumber = 1;
  private completedRounds = 0;

  private rules: RoomRules = { ...DEFAULT_ROOM_RULES };
  private ruleVotes = new Map<string, Partial<RoomRules>>();
  private rematchVoters = new Set<string>();
  private awards: MatchAward[] = [];

  private objectiveKind: RoundObjectiveKind = 'FILL_CUP';
  private objectiveProgress = 0;
  private objectiveGoal = CUP_MAX_CAPACITY;
  private objectiveTimerMs = 0;
  private bonusTargets: InternalBonusTarget[] = [];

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
  private cleanupTimeout: NodeJS.Timeout | null = null;
  private lastTickAt = Date.now();
  private onEmpty: (code: string) => void;

  constructor(code: string, onEmpty: (code: string) => void) {
    this.code = code;
    this.onEmpty = onEmpty;
  }

  get playerCount(): number {
    return this.players.size;
  }

  addPlayer(
    id: string,
    name: string,
    ws: WebSocket,
    options?: { reconnectToken?: string; cosmetics?: PlayerCosmetics }
  ): RoomPlayer | null {
    // 1. Check reconnection token for a reserved seat
    if (options?.reconnectToken) {
      for (const existing of this.players.values()) {
        if (existing.reconnectToken === options.reconnectToken) {
          existing.ws = ws;
          existing.disconnectedAt = null;
          if (name.trim()) existing.name = name.trim().slice(0, 18);
          if (options.cosmetics) existing.cosmetics = { ...DEFAULT_COSMETICS, ...options.cosmetics };
          this.cancelEmptyCleanup();
          this.send(ws, {
            type: 'room_joined',
            playerId: existing.id,
            seatIndex: existing.seatIndex,
            reconnectToken: existing.reconnectToken,
            snapshot: this.getSnapshot(),
          });
          this.broadcastSnapshot();
          return existing;
        }
      }
    }

    if (this.players.size >= MAX_PLAYERS) {
      return null;
    }

    const usedSeats = new Set(Array.from(this.players.values()).map((p) => p.seatIndex));
    let seatIndex = 0;
    while (usedSeats.has(seatIndex) && seatIndex < MAX_PLAYERS) {
      seatIndex++;
    }

    const seat = getSeatTransform(seatIndex);
    const isHost = !Array.from(this.players.values()).some((p) => p.isHost);
    const joinAsSpectator = this.phase === 'PLAYING';
    const reconnectToken = options?.reconnectToken || randomUUID();

    const player: RoomPlayer = {
      id,
      reconnectToken,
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
      isSpectator: joinAsSpectator,
      disconnectedAt: null,
      libido: BASE_MAX_LIBIDO,
      isExhausted: false,
      level: 0,
      skills: {},
      offeredSkills: [],
      combo: 0,
      bestCombo: 0,
      consecutiveMisses: 0,
      shotsFired: 0,
      shotsHit: 0,
      perfectShots: 0,
      coopContribution: 0,
      timesCaught: 0,
      caughtThisRound: false,
      activePower: 'focused_jet',
      powerCooldownUntil: 0,
      powerActiveUntil: 0,
      cosmetics: options?.cosmetics
        ? { ...DEFAULT_COSMETICS, ...options.cosmetics }
        : { ...DEFAULT_COSMETICS },
    };

    this.players.set(id, player);
    this.cancelEmptyCleanup();
    this.send(ws, {
      type: 'room_joined',
      playerId: id,
      seatIndex,
      reconnectToken,
      snapshot: this.getSnapshot(),
    });
    this.broadcastSnapshot();
    return player;
  }

  /** Marks player disconnected during PLAYING (45s seat reservation) or removes immediately if force=true or LOBBY. */
  removePlayer(id: string, force = false): void {
    const player = this.players.get(id);
    if (!player) return;

    if (!force && this.phase === 'PLAYING') {
      player.disconnectedAt = Date.now();
      player.isFiring = false;
      this.reassignHostIfNeeded();
      this.broadcastSnapshot();
      this.scheduleEmptyCleanupIfAllGone();
      return;
    }

    this.players.delete(id);
    this.ruleVotes.delete(id);
    this.rematchVoters.delete(id);
    this.recomputeRules();

    if (this.players.size === 0) {
      this.stopLoop();
      this.cancelEmptyCleanup();
      this.onEmpty(this.code);
      return;
    }

    this.reassignHostIfNeeded();
    this.broadcastSnapshot();
  }

  private reassignHostIfNeeded(): void {
    const connected = Array.from(this.players.values()).filter((p) => p.disconnectedAt === null);
    if (connected.length === 0) return;
    const hasConnectedHost = connected.some((p) => p.isHost);
    if (!hasConnectedHost) {
      for (const p of this.players.values()) p.isHost = false;
      connected[0].isHost = true;
    }
  }

  private scheduleEmptyCleanupIfAllGone(): void {
    const anyConnected = Array.from(this.players.values()).some((p) => p.disconnectedAt === null);
    if (anyConnected) return;
    this.cancelEmptyCleanup();
    this.cleanupTimeout = setTimeout(() => {
      const stillAny = Array.from(this.players.values()).some((p) => p.disconnectedAt === null);
      if (!stillAny) {
        this.stopLoop();
        this.players.clear();
        this.onEmpty(this.code);
      }
    }, RECONNECT_GRACE_MS + 1000);
  }

  private cancelEmptyCleanup(): void {
    if (this.cleanupTimeout) {
      clearTimeout(this.cleanupTimeout);
      this.cleanupTimeout = null;
    }
  }

  private rotateHost(): void {
    const connected = Array.from(this.players.values())
      .filter((p) => p.disconnectedAt === null)
      .sort((a, b) => a.seatIndex - b.seatIndex);
    if (connected.length <= 1) return;
    const currentIdx = connected.findIndex((p) => p.isHost);
    for (const p of this.players.values()) p.isHost = false;
    const nextIdx = currentIdx >= 0 ? (currentIdx + 1) % connected.length : 0;
    connected[nextIdx].isHost = true;
  }

  voteRules(playerId: string, partial: Partial<RoomRules>): void {
    if (!this.players.has(playerId) || this.phase !== 'LOBBY') return;
    const prev = this.ruleVotes.get(playerId) ?? {};
    const merged = { ...prev, ...sanitizePartialRules(partial) };
    this.ruleVotes.set(playerId, merged);
    this.recomputeRules();
    this.broadcastSnapshot();
  }

  private recomputeRules(): void {
    const host = Array.from(this.players.values()).find((p) => p.isHost) ?? null;
    this.rules = resolveMajorityRules(this.ruleVotes, host?.id ?? null);
    if (this.phase === 'LOBBY') {
      this.timeRemainingMs = this.rules.durationSec * 1000;
    }
  }

  selectPower(playerId: string, powerId: ActivePowerId): void {
    const p = this.players.get(playerId);
    if (!p || !(powerId in POWER_CATALOG)) return;
    if (this.phase === 'PLAYING') return;
    p.activePower = powerId;
    this.broadcastSnapshot();
  }

  toggleSpectator(playerId: string): void {
    const p = this.players.get(playerId);
    if (!p || this.phase !== 'LOBBY') return;
    p.isSpectator = !p.isSpectator;
    this.broadcastSnapshot();
  }

  activatePower(playerId: string, now = Date.now()): boolean {
    const p = this.players.get(playerId);
    if (!p || this.phase !== 'PLAYING' || p.isSpectator) return false;
    if (now < p.powerCooldownUntil) return false;

    const def = POWER_CATALOG[p.activePower];
    p.powerActiveUntil = now + def.durationMs;
    p.powerCooldownUntil = now + def.cooldownMs;

    this.broadcast({
      type: 'power_activated',
      playerId: p.id,
      powerId: p.activePower,
    });
    this.broadcastSnapshot();
    return true;
  }

  voteRematch(playerId: string): void {
    if (this.phase !== 'FINISHED') return;
    const p = this.players.get(playerId);
    if (!p) return;

    this.rematchVoters.add(playerId);
    const required = this.getRematchRequiredCount();
    if (this.rematchVoters.size >= required) {
      this.rotateHost();
      this.rematchVoters.clear();
      this.resetRoundState();
      this.phase = 'PLAYING';
      this.startLoop();
    }
    this.broadcastSnapshot();
  }

  private getRematchRequiredCount(): number {
    const connected = Array.from(this.players.values()).filter((p) => p.disconnectedAt === null);
    if (connected.length <= 1) return 1;
    return Math.floor(connected.length / 2) + 1;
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

    this.rotateHost();
    this.rematchVoters.clear();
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
    if (player.isSpectator) {
      player.isFiring = false;
      return;
    }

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
    if (this.objectiveKind === 'FILL_CUP') {
      this.objectiveProgress = count;
    }
  }

  /** Test helper: sets round number directly. */
  setRoundForTest(round: number): void {
    this.roundNumber = round;
  }

  /** Test helper: forces round objective directly. */
  setObjectiveForTest(kind: RoundObjectiveKind): void {
    this.setupObjective(kind);
  }

  /** Test helper: stops any active intervals or cleanup timeouts. */
  disposeForTest(): void {
    this.stopLoop();
    this.cancelEmptyCleanup();
  }

  /** Test helper: read player internal socket token. */
  getPlayerReconnectTokenForTest(playerId: string): string | undefined {
    return this.players.get(playerId)?.reconnectToken;
  }

  private getMaxLibido(p: RoomPlayer): number {
    return BASE_MAX_LIBIDO + (p.skills.libido_max ?? 0) * 30;
  }

  private getComboMultiplier(combo: number): number {
    for (const tier of COMBO_TIERS) {
      if (combo >= tier.hits) return tier.mult;
    }
    return 1.0;
  }

  private isPowerActive(p: RoomPlayer, powerId: ActivePowerId, now: number): boolean {
    return p.activePower === powerId && now < p.powerActiveUntil;
  }

  private resetRoundState(): void {
    const durationMs = this.rules.durationSec * 1000;
    this.timeRemainingMs = durationMs;
    this.cupDroplets = 0;
    this.roundNumber = 1;
    this.completedRounds = 0;
    this.awards = [];
    this.rematchVoters.clear();
    this.projectiles = [];
    this.teacherState = 'WRITING';
    this.teacherStateTimerMs = this.randomRange(3500, 6200);
    this.teacherLookingStartedAt = 0;
    this.teacherAction = 'NONE';
    this.teacherDrinkTimerMs = 0;
    this.boardMemes = pickRandomBoardMemes(3);

    this.setupObjective('FILL_CUP');

    // Pre-schedule 2 to 4 random teacher sips across 16%..86% of match duration
    const sipCount = 2 + Math.floor(Math.random() * 3);
    this.sipScheduleMs = [];
    const startSip = durationMs * 0.16;
    const span = (durationMs * 0.70) / sipCount;
    for (let i = 0; i < sipCount; i++) {
      this.sipScheduleMs.push(startSip + i * span + this.randomRange(0.15 * span, 0.85 * span));
    }

    this.activeEvent = null;
    const freqScale =
      this.rules.eventFrequency === 'chaos'
        ? 0.52
        : this.rules.eventFrequency === 'calm'
          ? 1.7
          : 1.0;
    this.nextPigeonAtMs = this.randomRange(10000, 17000) * freqScale;
    const directorChance =
      this.rules.eventFrequency === 'chaos'
        ? 0.78
        : this.rules.eventFrequency === 'calm'
          ? 0.2
          : 0.45;
    this.directorScheduledAtMs =
      Math.random() < directorChance ? this.randomRange(22000, durationMs * 0.7) : null;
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
      p.combo = 0;
      p.bestCombo = 0;
      p.consecutiveMisses = 0;
      p.shotsFired = 0;
      p.shotsHit = 0;
      p.perfectShots = 0;
      p.coopContribution = 0;
      p.timesCaught = 0;
      p.caughtThisRound = false;
      p.powerCooldownUntil = 0;
      p.powerActiveUntil = 0;
    }
  }

  private setupObjective(kind: RoundObjectiveKind): void {
    this.objectiveKind = kind;
    this.bonusTargets = [];
    this.objectiveTimerMs = 0;

    if (kind === 'FILL_CUP') {
      this.objectiveProgress = this.cupDroplets;
      this.objectiveGoal = CUP_MAX_CAPACITY;
    } else if (kind === 'BONUS_TARGETS') {
      this.objectiveProgress = 0;
      this.objectiveGoal = 10;
      this.bonusTargets = [
        { id: 'bt_0', baseX: -3.6, baseY: 2.15, x: -3.6, y: 2.15, z: -1.9, phaseOffset: 0 },
        { id: 'bt_1', baseX: 0.0, baseY: 2.55, x: 0.0, y: 2.55, z: -2.05, phaseOffset: 2.1 },
        { id: 'bt_2', baseX: 3.6, baseY: 2.15, x: 3.6, y: 2.15, z: -1.9, phaseOffset: 4.2 },
      ];
    } else if (kind === 'DEFEND_CUP') {
      this.cupDroplets = Math.max(this.cupDroplets, Math.round(CUP_MAX_CAPACITY * 0.6));
      this.objectiveTimerMs = 16_000;
      this.objectiveProgress = 16;
      this.objectiveGoal = 16;
      if (!this.activeEvent) {
        this.spawnPigeon(0);
      }
    } else if (kind === 'SURVIVE_TEACHER') {
      this.objectiveTimerMs = 16_000;
      this.objectiveProgress = 16;
      this.objectiveGoal = 16;
      for (const p of this.players.values()) {
        p.caughtThisRound = false;
      }
    }
  }

  private pickNextObjective(round: number): RoundObjectiveKind {
    const cycle: RoundObjectiveKind[] = [
      'FILL_CUP',
      'BONUS_TARGETS',
      'DEFEND_CUP',
      'SURVIVE_TEACHER',
    ];
    return cycle[(round - 1) % cycle.length];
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

  private finishMatch(): void {
    this.phase = 'FINISHED';
    this.stopLoop();
    this.awards = this.computeMatchAwards();
  }

  private runTick(dtMs: number, now: number): void {
    if (this.phase !== 'PLAYING') return;
    const dt = dtMs / 1000;

    // Purge seats disconnected past 45s grace window
    for (const [id, p] of this.players.entries()) {
      if (p.disconnectedAt !== null && now - p.disconnectedAt > RECONNECT_GRACE_MS) {
        this.players.delete(id);
        this.ruleVotes.delete(id);
      }
    }

    // 1. Round timer
    this.timeRemainingMs = Math.max(0, this.timeRemainingMs - dtMs);
    if (this.timeRemainingMs <= 0) {
      this.finishMatch();
      return;
    }

    const totalMatchMs = this.rules.durationSec * 1000;
    const elapsedMs = totalMatchMs - this.timeRemainingMs;
    const anySlowMo = Array.from(this.players.values()).some((p) =>
      this.isPowerActive(p, 'slow_mo', now)
    );

    // 2. Teacher drink timers & random sips
    if (this.teacherAction !== 'NONE') {
      this.teacherDrinkTimerMs -= dtMs;
      if (this.teacherDrinkTimerMs <= 0) {
        this.teacherAction = 'NONE';
        this.teacherDrinkTimerMs = 0;
      }
    } else if (this.sipScheduleMs.length > 0 && elapsedMs >= this.sipScheduleMs[0]) {
      this.sipScheduleMs.shift();
      this.triggerRandomSip(now);
    }

    // 3. Teacher state machine (paused while drinking)
    if (this.teacherAction === 'NONE') {
      this.updateTeacher(dtMs, now);
    }

    // 4. Round objective updates (oscillating targets or timed rounds)
    this.updateObjective(dtMs, elapsedMs);

    // 5. Classroom events (Creeper from Round 3+, Director rare, Pigeon)
    this.updateEvents(dtMs, elapsedMs, now, anySlowMo);

    // 6. Player Libido & Firing
    for (const p of this.players.values()) {
      if (p.isSpectator || p.disconnectedAt !== null) continue;
      p.fireCooldown = Math.max(0, p.fireCooldown - dt);
      const isLocked = now < p.lockedOutUntil;
      const maxLib = this.getMaxLibido(p);
      const hasFocused = this.isPowerActive(p, 'focused_jet', now);
      const hasCamo = this.isPowerActive(p, 'camo', now);
      const hasMagnet = this.isPowerActive(p, 'magnet', now);
      const graceMs = anySlowMo ? TEACHER_GRACE_MS + 500 : TEACHER_GRACE_MS;

      const wantsToFire = p.isFiring && !isLocked && !p.isExhausted;

      if (wantsToFire) {
        if (
          !hasCamo &&
          this.teacherAction === 'NONE' &&
          this.teacherState === 'LOOKING' &&
          now - this.teacherLookingStartedAt > graceMs
        ) {
          p.lockedOutUntil = now + PENALTY_LOCKOUT_MS;
          p.score = Math.max(0, p.score - PENALTY_POINTS);
          p.combo = 0;
          p.consecutiveMisses = 0;
          p.timesCaught += 1;
          p.caughtThisRound = true;
          p.isFiring = false;
          this.sendScoreFeed(p.id, -PENALTY_POINTS, 'Surpris par le prof !', 'penalty');
          this.broadcast({
            type: 'penalty',
            playerId: p.id,
            reason: 'caught_by_teacher',
            lockoutMs: PENALTY_LOCKOUT_MS,
          });
          continue;
        }

        if (!hasFocused) {
          p.libido = Math.max(0, p.libido - LIBIDO_DRAIN_PER_SEC * dt);
          if (p.libido <= 0) {
            p.libido = 0;
            p.isExhausted = true;
            p.isFiring = false;
          }
        }

        const fireRate = FIRE_RATE_HZ * (1 + 0.22 * (p.skills.fire_rate ?? 0));
        if (p.fireCooldown <= 0 && !p.isExhausted) {
          p.fireCooldown = 1 / fireRate;
          const speedMult =
            (1 + 0.1 * (p.skills.pressure ?? 0)) * (hasFocused ? 1.3 : 1.0);

          this.spawnShot(p, p.yaw, p.pitch, speedMult, hasMagnet, hasFocused);
          if ((p.skills.double_shot ?? 0) > 0) {
            this.spawnShot(p, p.yaw + 0.022, p.pitch + 0.015, speedMult, hasMagnet, hasFocused);
          }
        }
      } else {
        const regenRate = LIBIDO_REGEN_PER_SEC * (1 + 0.45 * (p.skills.libido_regen ?? 0));
        p.libido = Math.min(maxLib, p.libido + regenRate * dt);
        if (p.isExhausted && p.libido >= LIBIDO_RESUME_THRESHOLD) {
          p.isExhausted = false;
        }
      }
    }

    // 7. Build dynamic hit targets
    const targets: DynamicHitTarget[] = [];
    if (this.rules.pvpEnabled) {
      for (const p of this.players.values()) {
        if (p.isSpectator || p.disconnectedAt !== null) continue;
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
    }
    for (const bt of this.bonusTargets) {
      targets.push({
        kind: 'hit_bonus_target',
        id: bt.id,
        x: bt.x,
        z: bt.z,
        minY: bt.y - BONUS_TARGET_HIT_RADIUS,
        maxY: bt.y + BONUS_TARGET_HIT_RADIUS,
        radius: BONUS_TARGET_HIT_RADIUS,
      });
    }
    if (this.activeEvent?.type === 'pigeon') {
      targets.push({
        kind: 'hit_pigeon',
        id: 'pigeon',
        x: this.activeEvent.x,
        z: this.activeEvent.z,
        minY: this.activeEvent.y - 0.34,
        maxY: this.activeEvent.y + 0.34,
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
    } else if (this.activeEvent?.type === 'creeper') {
      targets.push({
        kind: 'hit_creeper',
        id: 'creeper',
        x: this.activeEvent.x,
        z: this.activeEvent.z,
        minY: 0.1,
        maxY: 1.75,
        radius: CREEPER_HIT_RADIUS,
      });
    }

    // 8. Step projectiles
    const subSteps = 3;
    const subDt = dt / subSteps;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      let done = false;
      for (let s = 0; s < subSteps; s++) {
        const res = stepProjectile(proj, subDt, targets);

        if (res === 'hit_cup') {
          const owner = this.players.get(proj.playerId);
          const cupFillAmount = proj.focused ? 2 : 1;
          this.cupDroplets += cupFillAmount;
          if (this.objectiveKind === 'FILL_CUP') {
            this.objectiveProgress = Math.min(this.objectiveGoal, this.cupDroplets);
          }

          let points = cupFillAmount;
          let mult = 1.0;
          if (owner) {
            owner.shotsHit += 1;
            owner.combo += 1;
            owner.consecutiveMisses = 0;
            if (owner.combo > owner.bestCombo) owner.bestCombo = owner.combo;
            mult = this.getComboMultiplier(owner.combo);

            const basePts = proj.focused ? 2 : 1;
            const perfectBonus = proj.wasPerfectHit ? 1 : 0;
            if (proj.wasPerfectHit) owner.perfectShots += 1;
            const clutchBonus = this.teacherState === 'WARNING' ? 1 : 0;
            const surviveMult = this.objectiveKind === 'SURVIVE_TEACHER' ? 2 : 1;
            points = Math.round((basePts + perfectBonus + clutchBonus) * mult * surviveMult);
            owner.score += points;

            if (proj.wasPerfectHit) {
              this.sendScoreFeed(owner.id, points, `Tir Parfait ! x${mult.toFixed(1)}`, 'perfect');
            } else if (owner.combo === 5 || owner.combo === 12 || owner.combo === 22 || owner.combo === 35) {
              this.sendScoreFeed(owner.id, points, `Combo ${owner.combo} (x${mult.toFixed(1)}) !`, 'combo');
            }
          }

          this.broadcast({
            type: 'droplet_hit',
            playerId: proj.playerId,
            cupFillRatio: Math.min(1, this.cupDroplets / CUP_MAX_CAPACITY),
            perfect: Boolean(proj.wasPerfectHit),
            points,
            multiplier: mult,
          });

          if (this.cupDroplets >= CUP_MAX_CAPACITY) {
            this.handleRoundComplete('full_cup');
          }
          done = true;
          break;
        }

        if (res === 'hit_teacher') {
          const owner = this.players.get(proj.playerId);
          if (owner) {
            owner.shotsHit += 1;
            owner.consecutiveMisses = 0;
          }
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
          const owner = this.players.get(proj.playerId);
          if (owner) {
            owner.shotsHit += 1;
            owner.consecutiveMisses = 0;
          }

          if (res.kind === 'hit_player') {
            const victim = this.players.get(res.targetId);
            const blocked = victim ? this.isPowerActive(victim, 'shield', now) : false;
            if (owner && !blocked) {
              owner.score += 1;
              this.sendScoreFeed(owner.id, 1, `Touche ${victim?.name ?? 'élève'}`, 'pvp');
            }
            this.broadcast({
              type: 'player_hit',
              attackerId: proj.playerId,
              attackerName: owner?.name ?? 'Un élève',
              victimId: res.targetId,
              x: proj.x,
              y: proj.y,
              z: proj.z,
              blocked,
            });
          } else if (res.kind === 'hit_bonus_target' && this.objectiveKind === 'BONUS_TARGETS') {
            this.objectiveProgress += 1;
            if (owner) {
              owner.combo += 1;
              if (owner.combo > owner.bestCombo) owner.bestCombo = owner.combo;
              const pts = Math.round(3 * this.getComboMultiplier(owner.combo));
              owner.score += pts;
              this.sendScoreFeed(owner.id, pts, 'Cible bonus !', 'cup');
            }
            if (this.objectiveProgress >= this.objectiveGoal) {
              this.handleRoundComplete('objective');
            }
          } else if (res.kind === 'hit_pigeon' && this.activeEvent?.type === 'pigeon') {
            const ev = this.activeEvent;
            if (owner) {
              owner.score += 3;
              owner.coopContribution += 1;
              this.sendScoreFeed(owner.id, 3, 'Pigeon touché', 'coop');
            }
            ev.hitPlayerIds.add(proj.playerId);
            ev.hp -= 1;
            if (ev.hp <= 0) {
              for (const cid of ev.hitPlayerIds) {
                const cp = this.players.get(cid);
                if (cp) {
                  cp.score += 10;
                  cp.libido = Math.min(this.getMaxLibido(cp), cp.libido + 30);
                  this.sendScoreFeed(cp.id, 10, 'Coop Pigeon chassé !', 'coop');
                }
              }
              this.activeEvent = null;
              this.nextPigeonAtMs = elapsedMs + this.getEventCooldownMs(20000, 30000);
              this.broadcast({
                type: 'event_notice',
                eventType: 'pigeon',
                outcome: 'scared',
                message: `Pigeon chassé ! (+10 pts & +30 Libido aux tireurs)`,
              });
            }
          } else if (res.kind === 'hit_director' && this.activeEvent?.type === 'director') {
            const ev = this.activeEvent;
            if (owner) {
              owner.score += 4;
              owner.coopContribution += 1;
            }
            ev.jackpotHits += 1;
            if (!ev.jackpotAwarded && ev.jackpotHits >= ev.jackpotGoal) {
              ev.jackpotAwarded = true;
              for (const p of this.players.values()) {
                if (!p.isSpectator && p.disconnectedAt === null) {
                  p.score += 15;
                  p.powerCooldownUntil = 0;
                  this.sendScoreFeed(p.id, 15, 'Jackpot Directrice !', 'coop');
                }
              }
              this.broadcast({
                type: 'event_notice',
                eventType: 'director',
                outcome: 'director_jackpot',
                message: 'OBJECTIF COOP ! +15 pts & pouvoirs rechargés !',
              });
            }
          } else if (res.kind === 'hit_creeper' && this.activeEvent?.type === 'creeper') {
            const ev = this.activeEvent;
            if (owner) {
              owner.score += 2;
              owner.coopContribution += 1;
            }
            ev.defuseHits += 1;
            if (ev.defuseHits >= ev.defuseGoal) {
              this.activeEvent = null;
              for (const p of this.players.values()) {
                if (!p.isSpectator && p.disconnectedAt === null) {
                  p.score += 15;
                  if (p.offeredSkills.length === 0) {
                    p.offeredSkills = pickThreeRandomSkills();
                  }
                  this.sendScoreFeed(p.id, 15, 'Creeper désamorcé !', 'coop');
                }
              }
              this.broadcast({
                type: 'event_notice',
                eventType: 'creeper',
                outcome: 'scared',
                message: 'COOP RÉUSSIE ! Creeper désamorcé (+15 pts & compétence) !',
              });
            }
          }

          done = true;
          break;
        }

        if (res === 'expired') {
          const owner = this.players.get(proj.playerId);
          if (owner) {
            owner.consecutiveMisses += 1;
            if (owner.consecutiveMisses >= 5) {
              owner.combo = 0;
            }
          }
          done = true;
          break;
        }
      }
      if (done) {
        this.projectiles.splice(i, 1);
      }
    }
  }

  private updateObjective(dtMs: number, elapsedMs: number): void {
    if (this.objectiveKind === 'BONUS_TARGETS') {
      const t = elapsedMs / 1000;
      for (const bt of this.bonusTargets) {
        bt.x = bt.baseX + Math.sin(t * 1.4 + bt.phaseOffset) * 0.75;
        bt.y = bt.baseY + Math.cos(t * 2.1 + bt.phaseOffset) * 0.35;
      }
      return;
    }

    if (this.objectiveKind === 'DEFEND_CUP' || this.objectiveKind === 'SURVIVE_TEACHER') {
      this.objectiveTimerMs = Math.max(0, this.objectiveTimerMs - dtMs);
      this.objectiveProgress = Math.ceil(this.objectiveTimerMs / 1000);
      if (this.objectiveTimerMs <= 0) {
        if (this.objectiveKind === 'DEFEND_CUP' && this.cupDroplets > 0) {
          for (const p of this.players.values()) {
            if (!p.isSpectator && p.disconnectedAt === null) {
              p.score += 10;
              this.sendScoreFeed(p.id, 10, 'Verre défendu !', 'coop');
            }
          }
        } else if (this.objectiveKind === 'SURVIVE_TEACHER') {
          for (const p of this.players.values()) {
            if (!p.isSpectator && p.disconnectedAt === null && !p.caughtThisRound) {
              p.score += 12;
              this.sendScoreFeed(p.id, 12, 'Discrétion parfaite !', 'coop');
            }
          }
        }
        this.handleRoundComplete('objective');
      }
    }
  }

  private spawnShot(
    p: RoomPlayer,
    yaw: number,
    pitch: number,
    speedMultiplier: number,
    homingCup: boolean,
    focused: boolean
  ): void {
    p.shotsFired += 1;
    const proj = createProjectile(p.id, p.seatIndex, yaw, pitch, speedMultClamp(speedMultiplier), {
      homingCup,
      focused,
    });
    this.projectiles.push(proj);
    this.broadcast({
      type: 'droplet_spawn',
      playerId: p.id,
      yaw,
      pitch,
      speedMultiplier,
      homing: homingCup,
      focused,
    });
  }

  private triggerRandomSip(now: number): void {
    this.teacherAction = 'DRINK_SIP';
    this.teacherDrinkTimerMs = 2000;
    this.teacherState = 'WRITING';
    this.cupDroplets = Math.floor(this.cupDroplets * 0.65);

    for (const p of this.players.values()) {
      if (p.isSpectator || p.score <= 0) continue;
      if (this.isPowerActive(p, 'shield', now)) {
        this.sendScoreFeed(p.id, 0, 'Bouclier : gorgée bloquée !', 'coop');
        continue;
      }
      const shieldMult = Math.max(0.35, 1 - (p.skills.sniper_shield ?? 0) * 0.35);
      const loss = Math.max(3, Math.round(p.score * 0.18 * shieldMult));
      p.score = Math.max(0, p.score - loss);
      this.sendScoreFeed(p.id, -loss, 'Gorgée du prof', 'penalty');
    }

    this.broadcast({
      type: 'teacher_drink',
      kind: 'random_sip',
      roundNumber: this.roundNumber,
    });
  }

  private handleRoundComplete(reason: 'full_cup' | 'objective'): void {
    this.teacherAction = 'DRINK_FULL';
    this.teacherDrinkTimerMs = 2200;
    this.teacherState = 'WRITING';
    this.cupDroplets = 0;
    this.completedRounds += 1;

    if (this.rules.targetRounds > 0 && this.completedRounds >= this.rules.targetRounds) {
      this.finishMatch();
      return;
    }

    this.roundNumber += 1;
    this.setupObjective(this.pickNextObjective(this.roundNumber));

    for (const p of this.players.values()) {
      // Admit waiting spectators into active play at round transition!
      if (p.isSpectator) {
        p.isSpectator = false;
        p.libido = this.getMaxLibido(p);
      } else if (p.offeredSkills.length === 0) {
        p.offeredSkills = pickThreeRandomSkills();
      }
    }

    if (reason === 'full_cup') {
      this.broadcast({
        type: 'teacher_drink',
        kind: 'full_cup',
        roundNumber: this.roundNumber,
      });
    }
  }

  private getEventCooldownMs(min: number, max: number): number {
    const scale =
      this.rules.eventFrequency === 'chaos'
        ? 0.52
        : this.rules.eventFrequency === 'calm'
          ? 1.7
          : 1.0;
    return this.randomRange(min, max) * scale;
  }

  private spawnPigeon(_now: number): void {
    const activeCount = Math.max(1, Array.from(this.players.values()).filter((p) => !p.isSpectator).length);
    const maxHp = Math.max(4, Math.min(12, activeCount * 3 + 2));
    this.activeEvent = {
      type: 'pigeon',
      phase: 'FLYING',
      elapsedMs: 0,
      x: -9.5,
      y: 3.1,
      z: -1.0,
      yaw: Math.PI / 2,
      hp: maxHp,
      maxHp,
      hitPlayerIds: new Set<string>(),
    };
    this.broadcast({
      type: 'event_notice',
      eventType: 'pigeon',
      outcome: 'started',
      message: 'Un pigeon vole vers le verre ! Tirez-lui dessus !',
    });
  }

  private updateEvents(dtMs: number, elapsedMs: number, now: number, slowMo: boolean): void {
    const effectiveDtMs = slowMo ? dtMs * 0.45 : dtMs;
    const dt = effectiveDtMs / 1000;

    if (!this.activeEvent) {
      if (this.roundNumber >= 3 && !this.creeperTriggered) {
        this.creeperTriggered = true;
        const activeCount = Math.max(1, Array.from(this.players.values()).filter((p) => !p.isSpectator).length);
        this.activeEvent = {
          type: 'creeper',
          phase: 'APPROACHING',
          elapsedMs: 0,
          x: DOOR_POS.x,
          y: 0,
          z: DOOR_POS.z,
          yaw: Math.atan2(-DOOR_POS.x, 2.2 - DOOR_POS.z),
          fuseProgress: 0,
          defuseHits: 0,
          defuseGoal: Math.max(5, activeCount * 4),
        };
        this.broadcast({
          type: 'event_notice',
          eventType: 'creeper',
          outcome: 'started',
          message: 'Un Creeper entre ! Tirez ensemble pour le désamorcer !',
        });
        return;
      }

      if (this.directorScheduledAtMs !== null && elapsedMs >= this.directorScheduledAtMs) {
        this.directorScheduledAtMs = null;
        const activeCount = Math.max(1, Array.from(this.players.values()).filter((p) => !p.isSpectator).length);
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
          jackpotHits: 0,
          jackpotGoal: Math.max(8, activeCount * 4),
          jackpotAwarded: false,
        };
        this.broadcast({
          type: 'event_notice',
          eventType: 'director',
          outcome: 'started',
          message: 'LA DIRECTRICE DÉBARQUE ! (+4 pts par tir)',
        });
        return;
      }

      if (elapsedMs >= this.nextPigeonAtMs) {
        this.spawnPigeon(now);
      }
      return;
    }

    this.activeEvent.elapsedMs += effectiveDtMs;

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
        this.cupDroplets = Math.floor(this.cupDroplets * 0.75);
        for (const p of this.players.values()) {
          if (p.isSpectator || ev.hitPlayerIds.has(p.id)) continue;
          if (this.isPowerActive(p, 'shield', now)) continue;
          const shieldMult = Math.max(0.35, 1 - (p.skills.sniper_shield ?? 0) * 0.35);
          const loss = Math.round(12 * shieldMult);
          p.score = Math.max(0, p.score - loss);
          this.sendScoreFeed(p.id, -loss, 'Pigeon a bu !', 'penalty');
        }
        this.activeEvent = null;
        this.nextPigeonAtMs = elapsedMs + this.getEventCooldownMs(20000, 30000);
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
    const speedFactor = this.objectiveKind === 'SURVIVE_TEACHER' ? 1.45 : 1.0;
    this.teacherStateTimerMs -= dtMs * speedFactor;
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

  private computeMatchAwards(): MatchAward[] {
    const active = Array.from(this.players.values()).filter((p) => p.shotsFired > 0 || p.score > 0);
    if (active.length === 0) return [];

    const awards: MatchAward[] = [];

    const byAcc = [...active]
      .filter((p) => p.shotsFired >= 5)
      .sort((a, b) => b.shotsHit / b.shotsFired - a.shotsHit / a.shotsFired);
    const accWinner = byAcc[0] ?? active[0];
    const accPct =
      accWinner.shotsFired > 0
        ? Math.round((accWinner.shotsHit / accWinner.shotsFired) * 100)
        : 0;
    awards.push({
      category: 'precision',
      title: 'MVP Précision',
      playerName: accWinner.name,
      valueLabel: `${accPct}% (${accWinner.perfectShots} parfaits)`,
    });

    const comboWinner = [...active].sort((a, b) => b.bestCombo - a.bestCombo)[0];
    awards.push({
      category: 'combo',
      title: 'Meilleur Combo',
      playerName: comboWinner.name,
      valueLabel: `${comboWinner.bestCombo} d’affilée`,
    });

    const coopWinner = [...active].sort((a, b) => b.coopContribution - a.coopContribution)[0];
    awards.push({
      category: 'coop',
      title: 'Héros Coop',
      playerName: coopWinner.name,
      valueLabel: `${coopWinner.coopContribution} tirs sauvetage`,
    });

    const stealthWinner = [...active].sort(
      (a, b) => a.timesCaught - b.timesCaught || b.score - a.score
    )[0];
    awards.push({
      category: 'stealth',
      title: 'Élève Fantôme',
      playerName: stealthWinner.name,
      valueLabel: `${stealthWinner.timesCaught} fois surpris`,
    });

    return awards;
  }

  private randomRange(min: number, max: number): number {
    return min + Math.random() * (max - min);
  }

  private serializeObjective(): RoundObjectiveState {
    const map: Record<RoundObjectiveKind, { title: string; subtitle: string }> = {
      FILL_CUP: {
        title: 'Remplir le verre',
        subtitle: `Atteins ${CUP_MAX_CAPACITY} gouttes pour passer la manche`,
      },
      BONUS_TARGETS: {
        title: 'Cibles Bonus',
        subtitle: 'Touche 10 cibles flottantes (+3 pts chacune)',
      },
      DEFEND_CUP: {
        title: 'Défendre le verre',
        subtitle: 'Protège le verre pendant 16s (+10 pts bonus)',
      },
      SURVIVE_TEACHER: {
        title: 'Survivre au Prof',
        subtitle: 'Score x2 en écrivant · +12 pts sans te faire griller',
      },
    };
    const meta = map[this.objectiveKind];
    return {
      kind: this.objectiveKind,
      title: meta.title,
      subtitle: meta.subtitle,
      progress: this.objectiveProgress,
      goal: this.objectiveGoal,
      timeLeftSec:
        this.objectiveKind === 'DEFEND_CUP' || this.objectiveKind === 'SURVIVE_TEACHER'
          ? Math.ceil(this.objectiveTimerMs / 1000)
          : undefined,
      bonusTargets: this.bonusTargets.map((b) => ({ id: b.id, x: b.x, y: b.y, z: b.z })),
    };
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
        jackpotHits: this.activeEvent.jackpotHits,
        jackpotGoal: this.activeEvent.jackpotGoal,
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
      defuseHits: this.activeEvent.defuseHits,
      defuseGoal: this.activeEvent.defuseGoal,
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
        isSpectator: p.isSpectator,
        isConnected: p.disconnectedAt === null,
        libido: Math.round(p.libido),
        maxLibido: this.getMaxLibido(p),
        isExhausted: p.isExhausted,
        level: p.level,
        offeredSkills: p.offeredSkills,
        shieldLevel: p.skills.sniper_shield ?? 0,
        combo: p.combo,
        multiplier: this.getComboMultiplier(p.combo),
        accuracyPct:
          p.shotsFired > 0 ? Math.min(100, Math.round((p.shotsHit / p.shotsFired) * 100)) : 0,
        activePower: p.activePower,
        powerCooldownMs: Math.max(0, p.powerCooldownUntil - now),
        powerActiveMs: Math.max(0, p.powerActiveUntil - now),
        cosmetics: p.cosmetics,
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
      rules: this.rules,
      objective: this.serializeObjective(),
      rematchVoterIds: Array.from(this.rematchVoters),
      rematchRequired: this.getRematchRequiredCount(),
      awards: this.awards,
      players,
    };
  }

  private sendScoreFeed(playerId: string, delta: number, label: string, kind: ScoreFeedKind): void {
    const p = this.players.get(playerId);
    if (!p) return;
    this.send(p.ws, {
      type: 'score_feed',
      playerId,
      delta,
      label,
      kind,
    });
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
      if (p.disconnectedAt === null && p.ws.readyState === p.ws.OPEN) {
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
  return Math.max(0.6, Math.min(1.85, val));
}
