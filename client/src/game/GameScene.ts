import * as THREE from 'three';
import { getAllSeats, getMuzzleWorldPosition, getSeatTransform } from '@shared/seats';
import type { RoomSnapshot } from '@shared/protocol';
import { AssetFactory, type CupRig } from '../assets/AssetFactory';
import { LiquidSystem } from './LiquidSystem';
import { PlayerCamera } from './PlayerCamera';
import { TeacherController } from './TeacherController';

export const STUDENT_COLORS = [
  0xef4444, 0x3b82f6, 0x10b981, 0xf59e0b,
  0x8b5cf6, 0xec4899, 0x14b8a6, 0xf97316,
  0x6366f1, 0x84cc16, 0x06b6d4, 0xe11d48,
];

export class GameScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly playerCam: PlayerCamera;
  readonly liquid: LiquidSystem;

  private assets = new AssetFactory();
  private cucumberGroup: THREE.Group;
  private cupRig!: CupRig;
  private teacherCtrl!: TeacherController;
  private remoteAvatars = new Map<string, THREE.Group>();
  private localPlayerId: string | null = null;
  private localSeatIndex = 0;
  private inMenuOrbit = true;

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

    this.buildEnvironment();

    window.addEventListener('resize', this.onResize);
  }

  private async buildEnvironment(): Promise<void> {
    await this.assets.preloadModels();
    this.assets.upgradeCucumberViewmodel(this.cucumberGroup);
    this.assets.tintViewmodelSleeve(
      this.cucumberGroup,
      STUDENT_COLORS[this.localSeatIndex % STUDENT_COLORS.length]
    );

    const classroom = await this.assets.createClassroom();
    this.scene.add(classroom);

    const teacherDesk = this.assets.createTeacherDesk();
    this.scene.add(teacherDesk);

    this.cupRig = this.assets.createTeacherCup();
    this.scene.add(this.cupRig.group);

    const teacherRig = this.assets.createTeacher();
    this.scene.add(teacherRig.group);
    this.teacherCtrl = new TeacherController(teacherRig);

    // 12 equidistant student desks
    for (const seat of getAllSeats()) {
      const desk = this.assets.createStudentDesk();
      desk.position.set(seat.x, 0, seat.z);
      desk.rotation.y = seat.baseYaw;
      this.scene.add(desk);
    }
  }

  setMenuOrbit(active: boolean): void {
    if (this.inMenuOrbit === active) return;
    this.inMenuOrbit = active;
    this.playerCam.setMenuMode(active);
  }

  setLocalPlayer(playerId: string, seatIndex: number): void {
    this.localPlayerId = playerId;
    this.localSeatIndex = seatIndex;
    this.playerCam.setSeat(seatIndex);
    this.assets.tintViewmodelSleeve(
      this.cucumberGroup,
      STUDENT_COLORS[seatIndex % STUDENT_COLORS.length]
    );
  }

  triggerCupHit(): void {
    this.cupRig?.triggerHitPulse();
    this.liquid.spawnSplash(6);
  }

  triggerTeacherHit(x: number, y: number, z: number): void {
    this.teacherCtrl?.triggerHitFlinch();
    this.liquid.spawnSplashAt(x, y, z, 10);
  }

  setLocalLockedOut(locked: boolean): void {
    this.playerCam.setLockedOut(locked);
  }

  applySnapshot(snapshot: RoomSnapshot): void {
    this.setMenuOrbit(snapshot.phase !== 'PLAYING');

    if (this.cupRig) {
      this.cupRig.setFillRatio(snapshot.cupFillRatio);
    }
    if (this.teacherCtrl) {
      this.teacherCtrl.setState(snapshot.teacherState);
    }

    const activeIds = new Set<string>();
    const seats = getAllSeats();

    for (const p of snapshot.players) {
      if (p.id === this.localPlayerId) {
        this.playerCam.setLockedOut(p.isLockedOut);
        continue;
      }
      activeIds.add(p.id);

      let avatar = this.remoteAvatars.get(p.id);
      if (!avatar) {
        avatar = this.assets.createRemoteStudent(STUDENT_COLORS[p.seatIndex % STUDENT_COLORS.length]);
        this.remoteAvatars.set(p.id, avatar);
        this.scene.add(avatar);
      }

      const seat = seats[p.seatIndex];
      avatar.position.set(seat.x, 0, seat.z);
      avatar.rotation.y = p.yaw;
    }

    for (const [id, avatar] of this.remoteAvatars.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(avatar);
        this.remoteAvatars.delete(id);
      }
    }
  }

  spawnDropletForPlayer(seatIndex: number, yaw: number, pitch: number, isLocal: boolean): void {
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
    this.liquid.spawnDroplet(seatIndex, yaw, pitch, visOffset);
    if (isLocal) {
      this.playerCam.triggerRecoil();
    }
  }

  update(dt: number, isFiring: boolean): void {
    if (this.inMenuOrbit) {
      this.playerCam.updateMenuOrbit(performance.now() / 1000);
    } else {
      this.playerCam.update(dt, isFiring);
    }
    this.liquid.update(dt);
    this.cupRig?.update(dt);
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
