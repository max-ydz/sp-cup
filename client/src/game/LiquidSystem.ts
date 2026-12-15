import * as THREE from 'three';
import {
  CUP_HEIGHT,
  CUP_POS,
  CUP_RADIUS,
  GRAVITY,
  TEACHER_HIT_MAX_Y,
  TEACHER_HIT_MIN_Y,
  TEACHER_HIT_RADIUS,
  TEACHER_POS,
} from '@shared/constants';
import { getInitialProjectileVelocity, getMuzzleWorldPosition, getSeatTransform } from '@shared/seats';

type DropletKind = 'stream' | 'splash' | 'puddle';

interface PooledDroplet {
  active: boolean;
  kind: DropletKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ox: number;
  oy: number;
  oz: number;
  age: number;
  maxAge: number;
  scale: number;
  homing: boolean;
  focused: boolean;
}

const POOL_SIZE = 720;
const UP_VEC = new THREE.Vector3(0, 1, 0);

/**
 * Pool léger (InstancedMesh) produisant un jet liquide blanc continu,
 * étiré selon la vitesse, avec brume de sortie, éclaboussures et flaques éphémères.
 */
export class LiquidSystem {
  readonly mesh: THREE.InstancedMesh;
  private droplets: PooledDroplet[] = [];
  private nextIdx = 0;
  private dummy = new THREE.Object3D();
  private velDir = new THREE.Vector3();

  constructor() {
    const geo = new THREE.SphereGeometry(0.036, 8, 8);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.16,
      metalness: 0.04,
      emissive: 0xdbeafe,
      emissiveIntensity: 0.25,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, POOL_SIZE);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < POOL_SIZE; i++) {
      this.droplets.push({
        active: false,
        kind: 'stream',
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        ox: 0,
        oy: 0,
        oz: 0,
        age: 0,
        maxAge: 2.6,
        scale: 1,
        homing: false,
        focused: false,
      });
      this.dummy.position.set(0, -100, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
  }

  private allocSlot(): PooledDroplet {
    for (let i = 0; i < POOL_SIZE; i++) {
      const idx = (this.nextIdx + i) % POOL_SIZE;
      if (!this.droplets[idx].active) {
        this.nextIdx = (idx + 1) % POOL_SIZE;
        return this.droplets[idx];
      }
    }
    const slot = this.droplets[this.nextIdx];
    this.nextIdx = (this.nextIdx + 1) % POOL_SIZE;
    return slot;
  }

  spawnDroplet(
    seatIndex: number,
    yaw: number,
    pitch: number,
    speedMultiplier = 1.0,
    visualOffset?: THREE.Vector3,
    homing = false,
    focused = false
  ): void {
    const seat = getSeatTransform(seatIndex);
    const pos = getMuzzleWorldPosition(seat, yaw, pitch);
    const baseVel = getInitialProjectileVelocity(yaw, pitch);
    const vel = {
      x: baseVel.x * speedMultiplier,
      y: baseVel.y * speedMultiplier,
      z: baseVel.z * speedMultiplier,
    };
    const ox = visualOffset ? visualOffset.x : 0;
    const oy = visualOffset ? visualOffset.y : 0;
    const oz = visualOffset ? visualOffset.z : 0;

    // 4 sub-stepped stream filaments so 14 Hz shots fuse into a continuous liquid arc
    for (let k = 0; k < 4; k++) {
      const subT = k * 0.017;
      const slot = this.allocSlot();
      const jx = (Math.random() - 0.5) * (focused ? 0.14 : 0.32);
      const jy = (Math.random() - 0.5) * (focused ? 0.10 : 0.24);
      const jz = (Math.random() - 0.5) * (focused ? 0.14 : 0.32);

      slot.active = true;
      slot.kind = 'stream';
      slot.x = pos.x + vel.x * subT;
      slot.y = pos.y + vel.y * subT - 0.5 * GRAVITY * subT * subT;
      slot.z = pos.z + vel.z * subT;
      slot.vx = vel.x + jx;
      slot.vy = vel.y - GRAVITY * subT + jy;
      slot.vz = vel.z + jz;
      slot.ox = ox;
      slot.oy = oy;
      slot.oz = oz;
      slot.age = subT;
      slot.maxAge = 2.6;
      slot.scale = (focused ? 1.25 : 0.85) + Math.random() * 0.35;
      slot.homing = homing;
      slot.focused = focused;
    }

    // 1 fine nozzle mist micro-droplet
    const mist = this.allocSlot();
    mist.active = true;
    mist.kind = 'splash';
    mist.x = pos.x;
    mist.y = pos.y;
    mist.z = pos.z;
    mist.vx = vel.x * 0.92 + (Math.random() - 0.5) * 0.9;
    mist.vy = vel.y * 0.92 + (Math.random() - 0.5) * 0.7;
    mist.vz = vel.z * 0.92 + (Math.random() - 0.5) * 0.9;
    mist.ox = ox;
    mist.oy = oy;
    mist.oz = oz;
    mist.age = 0;
    mist.maxAge = 0.55;
    mist.scale = 0.45;
    mist.homing = false;
    mist.focused = focused;
  }

  spawnSplashAt(x: number, y: number, z: number, count = 8): void {
    for (let i = 0; i < count; i++) {
      const slot = this.allocSlot();
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.5 + Math.random() * 1.0;
      slot.active = true;
      slot.kind = 'splash';
      slot.x = x + (Math.random() - 0.5) * 0.14;
      slot.y = y;
      slot.z = z + (Math.random() - 0.5) * 0.14;
      slot.vx = Math.cos(angle) * speed;
      slot.vy = 1.4 + Math.random() * 1.5;
      slot.vz = Math.sin(angle) * speed;
      slot.ox = 0;
      slot.oy = 0;
      slot.oz = 0;
      slot.age = 0;
      slot.maxAge = 1.1;
      slot.scale = 0.48 + Math.random() * 0.37;
    }
  }

  spawnSplash(count = 6): void {
    this.spawnSplashAt(CUP_POS.x, CUP_POS.y + CUP_HEIGHT - 0.02, CUP_POS.z, count);
  }

  private deactivate(index: number, d: PooledDroplet): void {
    d.active = false;
    this.dummy.position.set(0, -100, 0);
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    this.mesh.setMatrixAt(index, this.dummy.matrix);
  }

  update(dt: number): void {
    const offsetDecay = Math.exp(-dt * 14);

    for (let i = 0; i < POOL_SIZE; i++) {
      const d = this.droplets[i];
      if (!d.active) continue;

      if (d.kind === 'puddle') {
        d.age += dt;
        if (d.age >= d.maxAge) {
          this.deactivate(i, d);
          continue;
        }
        const life = 1 - d.age / d.maxAge;
        const s = d.scale * life;
        this.dummy.position.set(d.x, d.y, d.z);
        this.dummy.quaternion.identity();
        this.dummy.scale.set(s * 1.7, 0.14, s * 1.7);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }

      const prevY = d.y;
      if (d.homing && d.y >= CUP_POS.y) {
        const dx = CUP_POS.x - d.x;
        const dz = CUP_POS.z - d.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 1.35 && dist > 0.02) {
          const speed = Math.hypot(d.vx, d.vz) || 8;
          const pull = Math.min(1, dt * 10);
          d.vx += ((dx / dist) * speed - d.vx) * pull;
          d.vz += ((dz / dist) * speed - d.vz) * pull;
          const targetVy = (CUP_POS.y + CUP_HEIGHT * 0.85 - d.y) * 3.5;
          d.vy += (targetVy - d.vy) * Math.min(1, dt * 4);
        }
      }
      d.x += d.vx * dt;
      d.y += d.vy * dt - 0.5 * GRAVITY * dt * dt;
      d.z += d.vz * dt;
      d.vy -= GRAVITY * dt;
      d.age += dt;

      d.ox *= offsetDecay;
      d.oy *= offsetDecay;
      d.oz *= offsetDecay;

      const hitMainCup =
        d.kind === 'stream' &&
        d.y <= CUP_POS.y + CUP_HEIGHT &&
        d.y >= CUP_POS.y &&
        Math.hypot(d.x - CUP_POS.x, d.z - CUP_POS.z) < CUP_RADIUS;

      const hitTeacher =
        d.kind === 'stream' &&
        d.y >= TEACHER_HIT_MIN_Y &&
        d.y <= TEACHER_HIT_MAX_Y &&
        Math.hypot(d.x - TEACHER_POS.x, d.z - TEACHER_POS.z) < TEACHER_HIT_RADIUS;

      if (hitMainCup || hitTeacher || d.age > d.maxAge) {
        this.deactivate(i, d);
        continue;
      }

      // Check desk surface or floor impact -> convert half of droplets into brief puddles
      const hitDesk =
        prevY >= CUP_POS.y &&
        d.y <= CUP_POS.y &&
        Math.abs(d.x) < 1.18 &&
        d.z > -0.7 &&
        d.z < 0.38;

      if (hitDesk || d.y <= 0.025) {
        if (Math.random() < 0.5) {
          d.kind = 'puddle';
          d.y = (hitDesk ? CUP_POS.y : 0.01) + 0.01;
          d.age = 0;
          d.maxAge = 0.45;
          d.ox = 0;
          d.oy = 0;
          d.oz = 0;
          this.dummy.position.set(d.x, d.y, d.z);
          this.dummy.quaternion.identity();
          this.dummy.scale.set(d.scale * 1.7, 0.14, d.scale * 1.7);
          this.dummy.updateMatrix();
          this.mesh.setMatrixAt(i, this.dummy.matrix);
        } else {
          this.deactivate(i, d);
        }
        continue;
      }

      const speed = Math.hypot(d.vx, d.vy, d.vz);
      if (speed > 0.001) {
        this.velDir.set(d.vx / speed, d.vy / speed, d.vz / speed);
        this.dummy.quaternion.setFromUnitVectors(UP_VEC, this.velDir);
      } else {
        this.dummy.quaternion.identity();
      }

      const stretch =
        d.kind === 'stream'
          ? d.scale * (2.5 + speed * 0.22)
          : d.scale * (1.3 + speed * 0.12);
      const thick = d.scale * 0.76;

      this.dummy.position.set(d.x + d.ox, d.y + d.oy, d.z + d.oz);
      this.dummy.scale.set(thick, stretch, thick);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }

    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
