import * as THREE from 'three';
import { MAX_YAW_OFFSET_DEG } from '@shared/constants';
import { getSeatTransform } from '@shared/seats';

export class PlayerCamera {
  readonly camera: THREE.PerspectiveCamera;
  private seatIndex = 0;
  private baseYaw = 0;
  yaw = 0;
  pitch = 0.08;
  isFiring = false;
  isLocked = false;
  sensitivityMultiplier = 1.0;
  invertY = false;
  preferredFov = 65;
  reducedEffects = false;

  private cucumber: THREE.Group;
  private baseViewmodelX = 0.22;
  private baseFov = 65;
  private cucumberLengthScale = 1.0;
  private recoil = 0;
  private swayX = 0;
  private swayY = 0;
  private lockoutDip = 0;
  private isLockedOut = false;
  private isSpectating = false;
  private shakeTimer = 0;
  private shakeIntensity = 0;
  private directorZoomTarget: THREE.Vector3 | null = null;
  private elapsed = 0;
  private orbitTarget = new THREE.Vector3(0, 1.35, -0.8);

  constructor(aspect: number, cucumberViewmodel: THREE.Group) {
    this.camera = new THREE.PerspectiveCamera(65, aspect, 0.1, 60);
    this.camera.rotation.order = 'YXZ';

    this.cucumber = cucumberViewmodel;
    this.updateAspect(aspect);
    this.cucumber.position.set(this.baseViewmodelX, -0.18, -0.42);
    this.cucumber.visible = false;
    this.camera.add(this.cucumber);
  }

  setPreferredFov(fov: number): void {
    this.preferredFov = Math.max(55, Math.min(90, fov));
    this.updateAspect(this.camera.aspect);
  }

  updateAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.baseFov = aspect < 1 ? Math.min(88, this.preferredFov / Math.pow(aspect, 0.32)) : this.preferredFov;
    if (!this.directorZoomTarget) {
      this.camera.fov = this.baseFov;
    }
    this.baseViewmodelX = aspect < 1 ? Math.max(0.115, 0.22 * aspect * 1.15) : 0.22;
    this.camera.updateProjectionMatrix();
  }

  setSeat(seatIndex: number): void {
    this.seatIndex = seatIndex;
    const seat = getSeatTransform(seatIndex);
    this.baseYaw = seat.baseYaw;
    this.yaw = seat.baseYaw;
    this.pitch = 0.12;
    this.camera.position.set(seat.x, seat.y, seat.z);
    this.syncRotation();
  }

  setMenuMode(inMenu: boolean): void {
    this.cucumber.visible = !inMenu && !this.isSpectating;
    if (!inMenu && !this.isSpectating) {
      const seat = getSeatTransform(this.seatIndex);
      this.camera.position.set(seat.x, seat.y, seat.z);
      this.syncRotation();
    }
  }

  setSpectatorMode(spectator: boolean): void {
    if (this.isSpectating === spectator) return;
    this.isSpectating = spectator;
    if (!spectator) {
      const seat = getSeatTransform(this.seatIndex);
      this.camera.position.set(seat.x, seat.y, seat.z);
      this.yaw = seat.baseYaw;
      this.pitch = 0.12;
      this.syncRotation();
    }
  }

  setLockedOut(locked: boolean): void {
    this.isLockedOut = locked;
  }

  setCucumberLengthScale(lenScale: number): void {
    this.cucumberLengthScale = lenScale;
  }

  setDirectorZoom(target: THREE.Vector3 | null): void {
    this.directorZoomTarget = target ? target.clone() : null;
  }

  triggerShake(intensity = 0.055): void {
    if (this.reducedEffects) return;
    this.shakeTimer = 0.55;
    this.shakeIntensity = intensity;
  }

  onMouseMove(dx: number, dy: number): void {
    if (this.directorZoomTarget) return;
    const sensitivity = 0.0022 * this.sensitivityMultiplier;
    const maxOffset = (MAX_YAW_OFFSET_DEG * Math.PI) / 180;
    const ySign = this.invertY ? -1 : 1;

    this.yaw = Math.max(
      this.baseYaw - maxOffset,
      Math.min(this.baseYaw + maxOffset, this.yaw - dx * sensitivity)
    );
    this.pitch = Math.max(-0.78, Math.min(1.13, this.pitch - dy * sensitivity * ySign));

    this.swayX = Math.max(-0.035, Math.min(0.035, this.swayX - dx * 0.00018));
    this.swayY = Math.max(-0.035, Math.min(0.035, this.swayY + dy * 0.00018 * ySign));
    this.syncRotation();
  }

  triggerRecoil(): void {
    this.recoil = 1;
  }

  getVisualMuzzleWorldPosition(out = new THREE.Vector3()): THREE.Vector3 {
    this.camera.updateMatrixWorld(true);
    out.set(0, 0.01, -0.20 * this.cucumberLengthScale);
    return this.cucumber.localToWorld(out);
  }

  updateMenuOrbit(timeSec: number): void {
    this.cucumber.visible = false;
    const x = Math.sin(timeSec * 0.22) * 3.8;
    const y = 2.05 + Math.sin(timeSec * 0.4) * 0.12;
    const z = 6.2 + Math.cos(timeSec * 0.22) * 1.1;
    this.camera.position.set(x, y, z);
    this.camera.lookAt(this.orbitTarget);
  }

  update(dt: number, firingActive: boolean): void {
    this.elapsed += dt;
    this.recoil = Math.max(0, this.recoil - dt * 9);

    const targetFov = this.directorZoomTarget ? 30 : this.baseFov;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 7);
      this.camera.updateProjectionMatrix();
    }

    if (this.directorZoomTarget) {
      this.cucumber.visible = false;
      this.camera.lookAt(this.directorZoomTarget);
      return;
    }

    if (this.isSpectating) {
      this.cucumber.visible = false;
      const t = performance.now() / 1000;
      this.camera.position.set(Math.sin(t * 0.28) * 6.5, 3.2, 6.8 + Math.cos(t * 0.28) * 1.5);
      this.camera.lookAt(0, 1.25, -0.4);
      return;
    }

    this.cucumber.visible = true;
    this.syncRotation();

    if (this.shakeTimer > 0 && !this.reducedEffects) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const amp = this.shakeIntensity * (this.shakeTimer / 0.55);
      this.camera.rotation.y += (Math.random() - 0.5) * amp;
      this.camera.rotation.x += (Math.random() - 0.5) * amp;
    }

    const decay = Math.exp(-dt * 10);
    this.swayX *= decay;
    this.swayY *= decay;

    const targetDip = this.isLockedOut ? 1 : 0;
    this.lockoutDip += (targetDip - this.lockoutDip) * Math.min(1, dt * 10);

    const breathX = Math.sin(this.elapsed * 2.1) * 0.004;
    const breathY = Math.cos(this.elapsed * 1.05) * 0.003;
    const squeeze = firingActive && !this.isLockedOut ? Math.sin(this.elapsed * 32) * 0.009 : 0;

    this.cucumber.position.set(
      this.baseViewmodelX + breathX + this.swayX,
      -0.18 + breathY + squeeze + this.swayY - this.lockoutDip * 0.14,
      -0.42 + this.recoil * 0.045
    );
    this.cucumber.rotation.set(
      this.recoil * 0.09 - this.lockoutDip * 0.35,
      0,
      -this.swayX * 1.4
    );
    this.cucumber.scale.set(
      1 + this.recoil * 0.08,
      1 - this.recoil * 0.08,
      1 - this.recoil * 0.06
    );
  }

  getSeatIndex(): number {
    return this.seatIndex;
  }

  private syncRotation(): void {
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
  }
}
