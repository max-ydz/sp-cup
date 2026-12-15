import {
  CUP_HEIGHT,
  CUP_POS,
  CUP_RADIUS,
  GRAVITY,
  PERFECT_HIT_RADIUS_RATIO,
  TEACHER_HIT_MAX_Y,
  TEACHER_HIT_MIN_Y,
  TEACHER_HIT_RADIUS,
  TEACHER_POS,
} from '../shared/constants.js';
import { getInitialProjectileVelocity, getMuzzleWorldPosition, getSeatTransform } from '../shared/seats.js';

export interface ServerProjectile {
  playerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  wasPerfectHit?: boolean;
  homingCup?: boolean;
  focused?: boolean;
}

export interface DynamicHitTarget {
  kind: 'hit_player' | 'hit_pigeon' | 'hit_director' | 'hit_bonus_target' | 'hit_creeper';
  id: string;
  x: number;
  z: number;
  minY: number;
  maxY: number;
  radius: number;
}

export function createProjectile(
  playerId: string,
  seatIndex: number,
  yaw: number,
  pitch: number,
  speedMultiplier = 1.0,
  options?: { homingCup?: boolean; focused?: boolean }
): ServerProjectile {
  const seat = getSeatTransform(seatIndex);
  const pos = getMuzzleWorldPosition(seat, yaw, pitch);
  const vel = getInitialProjectileVelocity(yaw, pitch);

  return {
    playerId,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    vx: vel.x * speedMultiplier,
    vy: vel.y * speedMultiplier,
    vz: vel.z * speedMultiplier,
    age: 0,
    homingCup: options?.homingCup,
    focused: options?.focused,
  };
}

export type ProjectileStepResult =
  | 'flying'
  | 'hit_cup'
  | 'hit_teacher'
  | 'expired'
  | {
      kind: 'hit_player' | 'hit_pigeon' | 'hit_director' | 'hit_bonus_target' | 'hit_creeper';
      targetId: string;
    };

export function stepProjectile(
  p: ServerProjectile,
  dt: number,
  targets: DynamicHitTarget[] = []
): ProjectileStepResult {
  const prevX = p.x;
  const prevY = p.y;
  const prevZ = p.z;

  if (p.homingCup && p.y >= CUP_POS.y) {
    const dx = CUP_POS.x - p.x;
    const dz = CUP_POS.z - p.z;
    const horizDist = Math.hypot(dx, dz);
    if (horizDist < 1.35 && horizDist > 0.02) {
      const speed = Math.hypot(p.vx, p.vz) || 8;
      const pull = Math.min(1, dt * 10);
      p.vx += ((dx / horizDist) * speed - p.vx) * pull;
      p.vz += ((dz / horizDist) * speed - p.vz) * pull;
      const targetVy = (CUP_POS.y + CUP_HEIGHT * 0.85 - p.y) * 3.5;
      p.vy += (targetVy - p.vy) * Math.min(1, dt * 4);
    }
  }

  p.x += p.vx * dt;
  p.y += p.vy * dt - 0.5 * GRAVITY * dt * dt;
  p.z += p.vz * dt;
  p.vy -= GRAVITY * dt;
  p.age += dt;

  const cupTopY = CUP_POS.y + CUP_HEIGHT;
  const cupBottomY = CUP_POS.y;

  // Check if droplet crossed the cup's top opening plane downward
  if (prevY >= cupTopY && p.y <= cupTopY) {
    const t = (cupTopY - prevY) / (p.y - prevY || -1e-6);
    const hitX = prevX + (p.x - prevX) * t;
    const hitZ = prevZ + (p.z - prevZ) * t;
    const radialDist = Math.hypot(hitX - CUP_POS.x, hitZ - CUP_POS.z);
    if (radialDist <= CUP_RADIUS) {
      if (radialDist <= CUP_RADIUS * PERFECT_HIT_RADIUS_RATIO) {
        p.wasPerfectHit = true;
      }
      return 'hit_cup';
    }
  }

  // Also check if droplet is inside the cup cylinder
  if (p.y >= cupBottomY && p.y <= cupTopY) {
    const radialDist = Math.hypot(p.x - CUP_POS.x, p.z - CUP_POS.z);
    if (radialDist <= CUP_RADIUS) {
      if (radialDist <= CUP_RADIUS * PERFECT_HIT_RADIUS_RATIO) {
        p.wasPerfectHit = true;
      }
      return 'hit_cup';
    }
  }

  // Check dynamic targets (pigeon, director, creeper, bonus targets, other players)
  for (const tgt of targets) {
    if (tgt.kind === 'hit_player' && tgt.id === p.playerId) continue;
    if (p.y >= tgt.minY && p.y <= tgt.maxY) {
      if (Math.hypot(p.x - tgt.x, p.z - tgt.z) <= tgt.radius) {
        return { kind: tgt.kind, targetId: tgt.id };
      }
    }
  }

  // Check teacher collision
  if ((prevZ - TEACHER_POS.z) * (p.z - TEACHER_POS.z) <= 0 && Math.abs(p.z - prevZ) > 1e-6) {
    const t = (TEACHER_POS.z - prevZ) / (p.z - prevZ);
    const ix = prevX + (p.x - prevX) * t;
    const iy = prevY + (p.y - prevY) * t;
    const iz = TEACHER_POS.z;
    if (
      iy >= TEACHER_HIT_MIN_Y &&
      iy <= TEACHER_HIT_MAX_Y &&
      Math.hypot(ix - TEACHER_POS.x, iz - TEACHER_POS.z) <= TEACHER_HIT_RADIUS
    ) {
      p.x = ix;
      p.y = iy;
      p.z = iz;
      return 'hit_teacher';
    }
  }

  if (
    p.y >= TEACHER_HIT_MIN_Y &&
    p.y <= TEACHER_HIT_MAX_Y &&
    Math.hypot(p.x - TEACHER_POS.x, p.z - TEACHER_POS.z) <= TEACHER_HIT_RADIUS
  ) {
    return 'hit_teacher';
  }

  if (p.y < 0 || p.age > 3.0) {
    return 'expired';
  }

  return 'flying';
}
