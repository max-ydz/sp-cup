import {
  CUCUMBER_MUZZLE_OFFSET,
  CUP_POS,
  MAX_PLAYERS,
  PLAYER_EYE_HEIGHT,
  PROJECTILE_SPEED,
  SEAT_MAX_ANGLE_DEG,
  SEAT_MIN_ANGLE_DEG,
  SEAT_RADIUS,
} from './constants.js';

export interface SeatTransform {
  index: number;
  x: number;
  y: number;
  z: number;
  baseYaw: number;
  thetaRad: number;
  distanceToCup: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function getSeatTransform(index: number): SeatTransform {
  const clamped = Math.max(0, Math.min(MAX_PLAYERS - 1, index));
  const t = MAX_PLAYERS > 1 ? clamped / (MAX_PLAYERS - 1) : 0.5;
  const angleDeg = SEAT_MIN_ANGLE_DEG + t * (SEAT_MAX_ANGLE_DEG - SEAT_MIN_ANGLE_DEG);
  const thetaRad = (angleDeg * Math.PI) / 180;

  const x = SEAT_RADIUS * Math.sin(thetaRad);
  const z = SEAT_RADIUS * Math.cos(thetaRad);
  const y = PLAYER_EYE_HEIGHT;

  // Looking from (x, z) toward (0, 0) in Three.js YXZ (-Z forward)
  const baseYaw = thetaRad;

  const dx = x - CUP_POS.x;
  const dz = z - CUP_POS.z;
  const distanceToCup = Math.hypot(dx, dz);

  return {
    index: clamped,
    x,
    y,
    z,
    baseYaw,
    thetaRad,
    distanceToCup,
  };
}

export function getAllSeats(): SeatTransform[] {
  return Array.from({ length: MAX_PLAYERS }, (_, i) => getSeatTransform(i));
}

export function computeAimDirection(yaw: number, pitch: number): Vec3 {
  const cosPitch = Math.cos(pitch);
  return {
    x: -Math.sin(yaw) * cosPitch,
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * cosPitch,
  };
}

export function getMuzzleWorldPosition(seat: SeatTransform, yaw: number, pitch: number): Vec3 {
  const fwd = computeAimDirection(yaw, pitch);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);

  const upX = Math.sin(yaw) * Math.sin(pitch);
  const upY = Math.cos(pitch);
  const upZ = Math.cos(yaw) * Math.sin(pitch);

  return {
    x:
      seat.x +
      fwd.x * CUCUMBER_MUZZLE_OFFSET.forward +
      rightX * CUCUMBER_MUZZLE_OFFSET.right -
      upX * CUCUMBER_MUZZLE_OFFSET.down,
    y:
      seat.y +
      fwd.y * CUCUMBER_MUZZLE_OFFSET.forward -
      upY * CUCUMBER_MUZZLE_OFFSET.down,
    z:
      seat.z +
      fwd.z * CUCUMBER_MUZZLE_OFFSET.forward +
      rightZ * CUCUMBER_MUZZLE_OFFSET.right -
      upZ * CUCUMBER_MUZZLE_OFFSET.down,
  };
}

export function getInitialProjectileVelocity(yaw: number, pitch: number): Vec3 {
  const dir = computeAimDirection(yaw, pitch);
  return {
    x: dir.x * PROJECTILE_SPEED,
    y: dir.y * PROJECTILE_SPEED,
    z: dir.z * PROJECTILE_SPEED,
  };
}
