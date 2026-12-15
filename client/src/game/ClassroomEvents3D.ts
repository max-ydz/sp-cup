import * as THREE from 'three';
import type { ActiveClassroomEvent, BonusTargetPos } from '@shared/protocol';
import type { AssetFactory, LoadedActorAsset } from '../assets/AssetFactory';

interface ExplosionCube {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  age: number;
  active: boolean;
}

export class ClassroomEvents3D {
  readonly group = new THREE.Group();
  private textureLoader = new THREE.TextureLoader();

  private memeMeshes: THREE.Mesh[] = [];
  private lastMemesKey = '';
  private doorPivot: THREE.Object3D | null = null;

  private pigeon: LoadedActorAsset | null = null;
  private director: LoadedActorAsset | null = null;
  private directorMixer: THREE.AnimationMixer | null = null;
  private creeper: LoadedActorAsset | null = null;
  private creeperMaterials: THREE.MeshStandardMaterial[] = [];

  private explosionCubes: ExplosionCube[] = [];
  private bonusTargetMeshes = new Map<string, THREE.Group>();
  private currentEvent: ActiveClassroomEvent | null = null;
  private doorOpenTimer = 0;
  private elapsed = 0;
  reducedEffects = false;

  constructor(private assets: AssetFactory) {
    this.buildMemePosters();
    this.buildExplosionPool();
  }

  private buildMemePosters(): void {
    const spots = [
      { x: -2.4, y: 2.55, rotZ: 0.03 },
      { x: 0.0, y: 3.12, rotZ: -0.02 },
      { x: 2.4, y: 2.55, rotZ: -0.035 },
    ];
    const tapeMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

    for (const s of spots) {
      const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 1.06), mat);
      mesh.position.set(s.x, s.y, -2.938);
      mesh.rotation.z = s.rotZ;
      mesh.visible = false;

      const tape = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.08), tapeMat);
      tape.position.set(0, 0.52, 0.005);
      mesh.add(tape);

      this.memeMeshes.push(mesh);
      this.group.add(mesh);
    }
  }

  private buildExplosionPool(): void {
    const colors = [0xffffff, 0xe4e4e7, 0xa1a1aa, 0x52525b];
    const geo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
    for (let i = 0; i < 36; i++) {
      const mat = new THREE.MeshLambertMaterial({ color: colors[i % colors.length] });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.explosionCubes.push({
        mesh,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        age: 0,
        active: false,
      });
    }
  }

  bindClassroom(classroom: THREE.Group): void {
    this.doorPivot = classroom.getObjectByName('ClassroomDoorPivot') ?? null;

    this.pigeon = this.assets.createPigeonActor();
    this.pigeon.group.visible = false;
    this.group.add(this.pigeon.group);

    this.director = this.assets.createDirectorActor();
    this.director.group.visible = false;
    if (this.director.clips.length > 0) {
      this.directorMixer = new THREE.AnimationMixer(this.director.group);
      this.directorMixer.clipAction(this.director.clips[0]).play();
    }
    this.group.add(this.director.group);

    this.creeper = this.assets.createCreeperActor();
    this.creeper.group.visible = false;
    this.creeper.group.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        if (mesh.material) {
          const cloned = (mesh.material as THREE.Material).clone() as THREE.MeshStandardMaterial;
          mesh.material = cloned;
          this.creeperMaterials.push(cloned);
        }
      }
    });
    this.group.add(this.creeper.group);
  }

  setBoardMemes(memes: string[]): void {
    const key = memes.join('|');
    if (key === this.lastMemesKey) return;
    this.lastMemesKey = key;

    for (let i = 0; i < this.memeMeshes.length; i++) {
      const mesh = this.memeMeshes[i];
      const fname = memes[i];
      if (!fname) {
        mesh.visible = false;
        continue;
      }
      this.textureLoader.load(
        `/memes/${fname}`,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          const mat = mesh.material as THREE.MeshBasicMaterial;
          mat.map = tex;
          mat.needsUpdate = true;
          mesh.visible = true;
        },
        undefined,
        () => {
          mesh.visible = false;
        }
      );
    }
  }

  setActiveEvent(ev: ActiveClassroomEvent | null): void {
    const prevType = this.currentEvent?.type ?? null;
    this.currentEvent = ev;
    if (ev && prevType !== ev.type && (ev.type === 'director' || ev.type === 'creeper')) {
      this.doorOpenTimer = 2.4;
    }
  }

  setBonusTargets(targets: BonusTargetPos[]): void {
    const activeIds = new Set(targets.map((t) => t.id));
    for (const [id, grp] of this.bonusTargetMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.group.remove(grp);
        this.bonusTargetMeshes.delete(id);
      }
    }
    for (const t of targets) {
      let grp = this.bonusTargetMeshes.get(t.id);
      if (!grp) {
        grp = new THREE.Group();
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.32, 0.055, 8, 20),
          new THREE.MeshBasicMaterial({ color: 0xfacc15 })
        );
        const core = new THREE.Mesh(
          new THREE.SphereGeometry(0.16, 10, 10),
          new THREE.MeshBasicMaterial({ color: 0xef4444 })
        );
        grp.add(ring, core);
        this.bonusTargetMeshes.set(t.id, grp);
        this.group.add(grp);
      }
      grp.position.lerp(new THREE.Vector3(t.x, t.y, t.z), 0.35);
      grp.rotation.y = Math.sin(this.elapsed * 2) * 0.2;
    }
  }

  triggerMinecraftExplosion(x: number, y: number, z: number): void {
    for (const c of this.explosionCubes) {
      const theta = Math.random() * Math.PI * 2;
      const speed = 2.2 + Math.random() * 4.8;
      c.active = true;
      c.age = 0;
      c.vx = Math.cos(theta) * speed;
      c.vy = 2.5 + Math.random() * 5.2;
      c.vz = Math.sin(theta) * speed;
      c.rx = (Math.random() - 0.5) * 12;
      c.ry = (Math.random() - 0.5) * 12;
      c.mesh.position.set(x + (Math.random() - 0.5) * 0.4, y + Math.random() * 0.5, z + (Math.random() - 0.5) * 0.4);
      c.mesh.scale.setScalar(0.8 + Math.random() * 0.8);
      c.mesh.visible = true;
    }
  }

  getDirectorIntroTarget(): THREE.Vector3 | null {
    if (this.currentEvent?.type === 'director' && this.currentEvent.phase === 'INTRO') {
      return new THREE.Vector3(this.currentEvent.x, 1.45, this.currentEvent.z);
    }
    return null;
  }

  update(dt: number): void {
    this.elapsed += dt;

    // Door swing animation
    if (this.doorPivot) {
      if (this.doorOpenTimer > 0) {
        this.doorOpenTimer = Math.max(0, this.doorOpenTimer - dt);
      }
      const targetDoorRot = this.doorOpenTimer > 0 ? -1.35 : 0;
      this.doorPivot.rotation.y += (targetDoorRot - this.doorPivot.rotation.y) * Math.min(1, dt * 6);
    }

    // Pigeon
    if (this.pigeon) {
      if (this.currentEvent?.type === 'pigeon') {
        const ev = this.currentEvent;
        this.pigeon.group.visible = true;
        this.pigeon.group.position.lerp(new THREE.Vector3(ev.x, ev.y, ev.z), Math.min(1, dt * 12));
        this.pigeon.group.rotation.y = ev.yaw;
        const wingL = this.pigeon.group.getObjectByName('WingL');
        const wingR = this.pigeon.group.getObjectByName('WingR');
        const flap = ev.phase === 'FLYING' ? Math.sin(this.elapsed * 28) * 0.72 : 0.15;
        if (wingL) wingL.rotation.z = flap;
        if (wingR) wingR.rotation.z = -flap;
      } else {
        this.pigeon.group.visible = false;
      }
    }

    // Director Alex
    if (this.director) {
      if (this.currentEvent?.type === 'director') {
        const ev = this.currentEvent;
        this.director.group.visible = true;
        this.director.group.position.lerp(new THREE.Vector3(ev.x, ev.y, ev.z), Math.min(1, dt * 14));
        this.director.group.rotation.y = ev.yaw;
        if (this.directorMixer) {
          this.directorMixer.update(dt);
        } else {
          const swing = ev.phase === 'RUNNING' ? Math.sin(this.elapsed * 14) * 0.75 : 0;
          const armL = this.director.group.getObjectByName('AlexArmL');
          const armR = this.director.group.getObjectByName('AlexArmR');
          const legL = this.director.group.getObjectByName('AlexLegL');
          const legR = this.director.group.getObjectByName('AlexLegR');
          if (armL) armL.rotation.x = swing;
          if (armR) armR.rotation.x = -swing;
          if (legL) legL.rotation.x = -swing;
          if (legR) legR.rotation.x = swing;
        }
      } else {
        this.director.group.visible = false;
      }
    }

    // Creeper
    if (this.creeper) {
      if (this.currentEvent?.type === 'creeper') {
        const ev = this.currentEvent;
        this.creeper.group.visible = true;
        this.creeper.group.position.lerp(new THREE.Vector3(ev.x, ev.y, ev.z), Math.min(1, dt * 10));
        this.creeper.group.rotation.y = ev.yaw;

        if (ev.phase === 'APPROACHING') {
          this.creeper.group.scale.set(1, 1, 1);
          const waddle = Math.sin(this.elapsed * 10) * 0.45;
          for (const [name, sign] of [
            ['CreeperLegFL', 1],
            ['CreeperLegBR', 1],
            ['CreeperLegFR', -1],
            ['CreeperLegBL', -1],
          ] as const) {
            const leg = this.creeper.group.getObjectByName(name);
            if (leg) leg.rotation.x = waddle * sign;
          }
          for (const mat of this.creeperMaterials) {
            if (mat.emissive) mat.emissive.setHex(0x000000);
            mat.emissiveIntensity = 0;
          }
        } else {
          // Fuse swelling + white Minecraft flash (gentle when reducedEffects is enabled)
          const swell = 1 + ev.fuseProgress * 0.36;
          this.creeper.group.scale.set(swell, 1 + ev.fuseProgress * 0.25, swell);
          const flash = this.reducedEffects
            ? 0.45
            : Math.sin(this.elapsed * 26) > 0
              ? 1.0
              : 0.05;
          for (const mat of this.creeperMaterials) {
            if (mat.emissive) mat.emissive.setHex(0xffffff);
            mat.emissiveIntensity = flash;
          }
        }
      } else {
        this.creeper.group.visible = false;
      }
    }

    // Explosion cubes
    for (const c of this.explosionCubes) {
      if (!c.active) continue;
      c.age += dt;
      if (c.age >= 0.95) {
        c.active = false;
        c.mesh.visible = false;
        continue;
      }
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y += c.vy * dt;
      c.mesh.position.z += c.vz * dt;
      c.vy -= 9.8 * dt;
      if (c.mesh.position.y < 0.1) {
        c.mesh.position.y = 0.1;
        c.vy *= -0.35;
      }
      c.mesh.rotation.x += c.rx * dt;
      c.mesh.rotation.y += c.ry * dt;
      const s = Math.max(0.01, (1 - c.age / 0.95) * 1.1);
      c.mesh.scale.setScalar(s);
    }
  }
}
