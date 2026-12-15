import * as THREE from 'three';
import {
  BASE_MAX_LIBIDO,
  CUP_HEIGHT,
  CUP_POS,
  CUP_RADIUS,
  GRAVITY,
  type TeacherDrinkAction,
} from '@shared/constants';
import {
  getAllSeats,
  getInitialProjectileVelocity,
  getMuzzleWorldPosition,
  getSeatTransform,
} from '@shared/seats';
import type { RoomSnapshot } from '@shared/protocol';
import { DEFAULT_COSMETICS, type PlayerCosmetics } from '@shared/skills';
import { AssetFactory, type CupRig } from '../assets/AssetFactory';
import { ClassroomEvents3D } from './ClassroomEvents3D';
import { LiquidSystem } from './LiquidSystem';
import { PlayerCamera } from './PlayerCamera';
import { TeacherController } from './TeacherController';

export const STUDENT_COLORS = [
  0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b,
  0x8b5cf6, 0xec4899, 0x14b8a6, 0xf97316,
  0x6366f1, 0x84cc16, 0x06b6d4, 0xe11d48,
];

const TRAJ_DOTS = 14;

export class GameScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly playerCam: PlayerCamera;
  readonly liquid: LiquidSystem;

  private assets = new AssetFactory();
  private events3D: ClassroomEvents3D;
  private cucumberGroup: THREE.Group;
  private cupRig!: CupRig;
  private teacherCtrl!: TeacherController;

  private remoteAvatars = new Map<string, { group: THREE.Group; targetYaw: number; colorHex: number }>();
  private trajDots: THREE.Mesh[] = [];
  private trajMatNormal = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.45,
  });
  private trajMatHit = new THREE.MeshBasicMaterial({
    color: 0x4ade80,
    transparent: true,
    opacity: 0.78,
  });

  private localPlayerId: string | null = null;
  private localSeatIndex = 0;
  private localCosmetics: PlayerCosmetics = { ...DEFAULT_COSMETICS };
  private inMenuOrbit = true;
  private isSpectating = false;
  private teacherDrinkAction: TeacherDrinkAction = 'NONE';
  private lastLibidoNorm = 1.0;
  private showTrajectory = true;
  private predictedSpeedMult = 1.0;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xcbd5e1);

    const ambient = new THREE.AmbientLight(0xffffff, 0.72);
    this.scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xffffff, 0xb4a088, 0.65);
    this.scene.add(hemi);

    const dirLight = new THREE.DirectionalLight(0xfffbeb, 0.85);
    dirLight.position.set(4, 9, 5);
    this.scene.add(dirLight);

    this.cucumberGroup = this.assets.createCucumberViewmodel();
    this.playerCam = new PlayerCamera(window.innerWidth / window.innerHeight, this.cucumberGroup);
    this.scene.add(this.playerCam.camera);

    this.liquid = new LiquidSystem();
    this.scene.add(this.liquid.mesh);

    this.events3D = new ClassroomEvents3D(this.assets);
    this.scene.add(this.events3D.group);

    this.buildTrajectoryGuide();
    this.buildEnvironment();

    window.addEventListener('resize', this.onResize);
  }

  private buildTrajectoryGuide(): void {
    const geo = new THREE.SphereGeometry(0.032, 6, 6);
    for (let i = 0; i < TRAJ_DOTS; i++) {
      const dot = new THREE.Mesh(geo, this.trajMatNormal);
      dot.visible = false;
      this.trajDots.push(dot);
      this.scene.add(dot);
    }
  }

  private async buildEnvironment(): Promise<void> {
    await this.assets.preloadModels();
    this.assets.upgradeCucumberViewmodel(this.cucumberGroup);
    this.applyLocalCosmeticsToViewmodel();
    const lenScale = this.assets.scaleCucumberByLibido(this.cucumberGroup, this.lastLibidoNorm);
    this.playerCam.setCucumberLengthScale(lenScale);

    const classroom = await this.assets.createClassroom();
    this.scene.add(classroom);
    this.events3D.bindClassroom(classroom);

    const teacherDesk = this.assets.createTeacherDesk();
    this.scene.add(teacherDesk);

    this.cupRig = this.assets.createTeacherCup();
    this.scene.add(this.cupRig.group);

    const teacherRig = this.assets.createTeacher();
    this.scene.add(teacherRig.group);
    this.teacherCtrl = new TeacherController(teacherRig);

    for (const seat of getAllSeats()) {
      const desk = this.assets.createStudentDesk();
      desk.position.set(seat.x, 0, seat.z);
      desk.rotation.y = seat.baseYaw;
      this.scene.add(desk);
    }
  }

  setAccessibilityOptions(opts: {
    sensitivity: number;
    invertY: boolean;
    fov: number;
    showTrajectory: boolean;
    reducedEffects: boolean;
  }): void {
    this.playerCam.sensitivityMultiplier = opts.sensitivity;
    this.playerCam.invertY = opts.invertY;
    this.playerCam.setPreferredFov(opts.fov);
    this.playerCam.reducedEffects = opts.reducedEffects;
    this.events3D.reducedEffects = opts.reducedEffects;
    this.showTrajectory = opts.showTrajectory;
  }

  setLocalCosmetics(cosmetics: PlayerCosmetics): void {
    this.localCosmetics = { ...cosmetics };
    this.applyLocalCosmeticsToViewmodel();
  }

  private applyLocalCosmeticsToViewmodel(): void {
    const colorHex =
      this.localCosmetics.sleeveColor ??
      STUDENT_COLORS[this.localSeatIndex % STUDENT_COLORS.length];
    this.assets.tintViewmodelSleeve(this.cucumberGroup, colorHex);
    this.assets.applyCucumberSkin(this.cucumberGroup, this.localCosmetics.skin);
  }

  setMenuOrbit(active: boolean): void {
    if (this.inMenuOrbit === active) return;
    this.inMenuOrbit = active;
    this.playerCam.setMenuMode(active);
    if (active) {
      this.playerCam.setDirectorZoom(null);
      this.events3D.setActiveEvent(null);
      this.events3D.setBonusTargets([]);
    }
  }

  setLocalPlayer(playerId: string, seatIndex: number): void {
    this.localPlayerId = playerId;
    this.localSeatIndex = seatIndex;
    this.playerCam.setSeat(seatIndex);
    this.applyLocalCosmeticsToViewmodel();
  }

  triggerCupHit(): void {
    this.cupRig?.triggerHitPulse();
    this.liquid.spawnSplash(6);
  }

  triggerTeacherHit(x: number, y: number, z: number): void {
    this.teacherCtrl?.triggerHitFlinch();
    this.liquid.spawnSplashAt(x, y, z, 10);
  }

  triggerPlayerHitSplash(x: number, y: number, z: number): void {
    this.liquid.spawnSplashAt(x, y, z, 9);
  }

  triggerCreeperExplosion(x: number, y: number, z: number): void {
    this.events3D.triggerMinecraftExplosion(x, y, z);
    this.playerCam.triggerShake(0.085);
  }

  setLocalLockedOut(locked: boolean): void {
    this.playerCam.setLockedOut(locked);
  }

  applySnapshot(snapshot: RoomSnapshot): void {
    this.setMenuOrbit(snapshot.phase !== 'PLAYING');
    this.teacherDrinkAction = snapshot.teacherAction;

    if (this.cupRig) {
      this.cupRig.setFillRatio(snapshot.cupFillRatio);
    }
    if (this.teacherCtrl) {
      this.teacherCtrl.setState(snapshot.teacherState);
      this.teacherCtrl.setDrinkAction(snapshot.teacherAction);
    }

    this.events3D.setBoardMemes(snapshot.boardMemes);
    this.events3D.setActiveEvent(snapshot.activeEvent);
    this.events3D.setBonusTargets(snapshot.phase === 'PLAYING' ? snapshot.objective.bonusTargets : []);
    this.playerCam.setDirectorZoom(this.events3D.getDirectorIntroTarget());

    const activeIds = new Set<string>();
    const seats = getAllSeats();

    for (const p of snapshot.players) {
      if (p.id === this.localPlayerId) {
        this.isSpectating = p.isSpectator;
        this.playerCam.setSpectatorMode(p.isSpectator);
        this.playerCam.setLockedOut(p.isLockedOut || p.isExhausted);
        this.lastLibidoNorm = p.libido / BASE_MAX_LIBIDO;
        this.predictedSpeedMult =
          p.activePower === 'focused_jet' && p.powerActiveMs > 0 ? 1.3 : 1.0;
        const lenScale = this.assets.scaleCucumberByLibido(this.cucumberGroup, this.lastLibidoNorm);
        this.playerCam.setCucumberLengthScale(lenScale);
        continue;
      }

      if (p.isSpectator || !p.isConnected) continue;
      activeIds.add(p.id);

      const desiredColor = p.cosmetics.sleeveColor ?? STUDENT_COLORS[p.seatIndex % STUDENT_COLORS.length];
      let entry = this.remoteAvatars.get(p.id);
      if (!entry) {
        const avatar = this.assets.createRemoteStudent(desiredColor);
        entry = { group: avatar, targetYaw: p.yaw, colorHex: desiredColor };
        this.remoteAvatars.set(p.id, entry);
        this.scene.add(avatar);
      }

      const seat = seats[p.seatIndex];
      entry.group.position.set(seat.x, 0, seat.z);
      entry.targetYaw = p.yaw;
    }

    for (const [id, entry] of this.remoteAvatars.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.group);
        this.remoteAvatars.delete(id);
      }
    }
  }

  spawnDropletForPlayer(
    seatIndex: number,
    yaw: number,
    pitch: number,
    speedMultiplier: number,
    isLocal: boolean,
    homing = false,
    focused = false
  ): void {
    let visOffset: THREE.Vector3 | undefined;
    if (isLocal && !this.inMenuOrbit) {
      const authPos = getMuzzleWorldPosition(getSeatTransform(seatIndex), yaw, pitch);
      const visPos = this.playerCam.getVisualMuzzleWorldPosition();
      visOffset = new THREE.Vector3(
        visPos.x - authPos.x,
        visPos.y - authPos.y,
        visPos.z - authPos.z
      );
    }
    this.liquid.spawnDroplet(seatIndex, yaw, pitch, speedMultiplier, visOffset, homing, focused);
    if (isLocal) {
      this.playerCam.triggerRecoil();
    }
  }

  private updateTrajectoryGuide(): void {
    const visible = this.showTrajectory && !this.inMenuOrbit && !this.isSpectating;
    if (!visible) {
      for (const dot of this.trajDots) dot.visible = false;
      return;
    }

    const seat = getSeatTransform(this.localSeatIndex);
    const start = getMuzzleWorldPosition(seat, this.playerCam.yaw, this.playerCam.pitch);
    const baseVel = getInitialProjectileVelocity(this.playerCam.yaw, this.playerCam.pitch);
    const vx = baseVel.x * this.predictedSpeedMult;
    const vy = baseVel.y * this.predictedSpeedMult;
    const vz = baseVel.z * this.predictedSpeedMult;

    let willHitCup = false;
    const cupTopY = CUP_POS.y + CUP_HEIGHT;
    for (let i = 1; i <= 40; i++) {
      const t = i * 0.035;
      const py = start.y + vy * t - 0.5 * GRAVITY * t * t;
      const prevPy = start.y + vy * (t - 0.035) - 0.5 * GRAVITY * (t - 0.035) * (t - 0.035);
      if (prevPy >= cupTopY && py <= cupTopY) {
        const px = start.x + vx * t;
        const pz = start.z + vz * t;
        if (Math.hypot(px - CUP_POS.x, pz - CUP_POS.z) <= CUP_RADIUS) {
          willHitCup = true;
          break;
        }
      }
      if (py < 0) break;
    }

    const mat = willHitCup ? this.trajMatHit : this.trajMatNormal;
    for (let i = 0; i < TRAJ_DOTS; i++) {
      const t = (i + 1) * 0.065;
      const x = start.x + vx * t;
      const y = start.y + vy * t - 0.5 * GRAVITY * t * t;
      const z = start.z + vz * t;
      const dot = this.trajDots[i];
      if (y < 0.05) {
        dot.visible = false;
        continue;
      }
      dot.visible = true;
      dot.material = mat;
      dot.position.set(x, y, z);
      const s = 1.0 - (i / TRAJ_DOTS) * 0.45;
      dot.scale.setScalar(s);
    }
  }

  update(dt: number, isFiring: boolean): void {
    if (this.inMenuOrbit) {
      this.playerCam.updateMenuOrbit(performance.now() / 1000);
    } else {
      this.playerCam.update(dt, isFiring);
    }
    this.updateTrajectoryGuide();
    this.liquid.update(dt);
    this.events3D.update(dt);

    // Smooth remote avatar yaw interpolation
    for (const entry of this.remoteAvatars.values()) {
      const diff = Math.atan2(
        Math.sin(entry.targetYaw - entry.group.rotation.y),
        Math.cos(entry.targetYaw - entry.group.rotation.y)
      );
      entry.group.rotation.y += diff * Math.min(1, dt * 14);
    }

    if (this.cupRig) {
      this.cupRig.update(dt);
      const drinking = this.teacherDrinkAction !== 'NONE';
      const targetPos = drinking
        ? new THREE.Vector3(0.06, 1.66, -1.24)
        : new THREE.Vector3(CUP_POS.x, CUP_POS.y, CUP_POS.z);
      const targetRotX = drinking ? 0.85 : 0;
      this.cupRig.group.position.lerp(targetPos, Math.min(1, dt * 10));
      this.cupRig.group.rotation.x +=
        (targetRotX - this.cupRig.group.rotation.x) * Math.min(1, dt * 10);
    }

    if (this.teacherCtrl) {
      this.teacherCtrl.update(dt);
    }
    this.renderer.render(this.scene, this.playerCam.camera);
  }

  private onResize = (): void => {
    this.playerCam.updateAspect(window.innerWidth / window.innerHeight);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };
}
