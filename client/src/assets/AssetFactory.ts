import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CUP_HEIGHT, CUP_POS, CUP_RADIUS } from '@shared/constants';
import type { CucumberSkinId } from '@shared/skills';

export interface CupRig {
  group: THREE.Group;
  liquidMesh: THREE.Mesh;
  setFillRatio: (ratio: number) => void;
  triggerHitPulse: () => void;
  update: (dt: number) => void;
}

export interface TeacherRig {
  group: THREE.Group;
  head: THREE.Object3D;
  alertHalo: THREE.Object3D;
}

export interface LoadedActorAsset {
  group: THREE.Group;
  clips: THREE.AnimationClip[];
}

interface CachedModel {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
}

const MODEL_NAMES = [
  'classroom',
  'teacher_desk',
  'student_desk',
  'cup',
  'teacher',
  'cucumber',
  'student',
  'pigeon',
  'director_alex',
  'creeper',
] as const;

export class AssetFactory {
  private gltfLoader = new GLTFLoader();
  private cache = new Map<string, CachedModel>();

  /**
   * Charge un modèle .glb depuis /models/<name>.glb si présent (export Blender),
   * sinon retourne null pour utiliser le placeholder procédural léger.
   */
  async tryLoadGLB(modelName: string): Promise<THREE.Group | null> {
    const existing = this.cache.get(modelName);
    if (existing) return existing.scene;

    try {
      const gltf = await this.gltfLoader.loadAsync(`/models/${modelName}.glb`);
      this.cache.set(modelName, { scene: gltf.scene, animations: gltf.animations ?? [] });
      return gltf.scene;
    } catch {
      return null;
    }
  }

  async preloadModels(): Promise<void> {
    await Promise.all(MODEL_NAMES.map((name) => this.tryLoadGLB(name)));
  }

  private cloneCached(modelName: string): THREE.Group | null {
    const cached = this.cache.get(modelName);
    return cached ? cached.scene.clone(true) : null;
  }

  async createClassroom(): Promise<THREE.Group> {
    const custom = this.cloneCached('classroom') ?? (await this.tryLoadGLB('classroom'))?.clone(true);
    if (custom) return custom;

    const group = new THREE.Group();

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(24, 20),
      new THREE.MeshLambertMaterial({ color: 0xd8c3a5 })
    );
    floor.rotation.x = -Math.PI / 2;
    group.add(floor);

    const wallMat = new THREE.MeshLambertMaterial({ color: 0xf1ece1 });
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(24, 6, 0.3), wallMat);
    frontWall.position.set(0, 3, -3.2);
    group.add(frontWall);

    const backWall = new THREE.Mesh(new THREE.BoxGeometry(24, 6, 0.3), wallMat);
    backWall.position.set(0, 3, 13.5);
    group.add(backWall);

    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6, 17), wallMat);
    leftWall.position.set(-12, 3, 5.15);
    group.add(leftWall);

    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6, 17), wallMat);
    rightWall.position.set(12, 3, 5.15);
    group.add(rightWall);

    const boardFrame = new THREE.Mesh(
      new THREE.BoxGeometry(7.4, 2.6, 0.12),
      new THREE.MeshLambertMaterial({ color: 0x6f4e37 })
    );
    boardFrame.position.set(0, 2.7, -3.02);
    group.add(boardFrame);

    const board = new THREE.Mesh(
      new THREE.BoxGeometry(7.0, 2.25, 0.14),
      new THREE.MeshLambertMaterial({ color: 0x1e4d2b })
    );
    board.position.set(0, 2.7, -3.0);
    group.add(board);

    return group;
  }

  createTeacherDesk(): THREE.Group {
    const custom = this.cloneCached('teacher_desk');
    if (custom) return custom;

    const group = new THREE.Group();

    const top = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.1, 1.1),
      new THREE.MeshLambertMaterial({ color: 0x8b5a2b })
    );
    top.position.set(0, CUP_POS.y - 0.05, -0.15);
    group.add(top);

    const frontPanel = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, CUP_POS.y - 0.1, 0.08),
      new THREE.MeshLambertMaterial({ color: 0x704620 })
    );
    frontPanel.position.set(0, (CUP_POS.y - 0.1) / 2, 0.32);
    group.add(frontPanel);

    return group;
  }

  createStudentDesk(): THREE.Group {
    const custom = this.cloneCached('student_desk');
    if (custom) return custom;

    const group = new THREE.Group();
    const woodMat = new THREE.MeshLambertMaterial({ color: 0xb8864b });
    const metalMat = new THREE.MeshLambertMaterial({ color: 0x4b5563 });

    const top = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.06, 0.65), woodMat);
    top.position.set(0, 0.78, -0.45);
    group.add(top);

    const legGeo = new THREE.BoxGeometry(0.05, 0.76, 0.05);
    for (const lx of [-0.46, 0.46]) {
      for (const lz of [-0.72, -0.18]) {
        const leg = new THREE.Mesh(legGeo, metalMat);
        leg.position.set(lx, 0.38, lz);
        group.add(leg);
      }
    }

    return group;
  }

  createTeacherCup(): CupRig {
    const group = new THREE.Group();
    group.position.set(CUP_POS.x, CUP_POS.y, CUP_POS.z);

    const custom = this.cloneCached('cup');
    if (custom) {
      custom.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          if (!mesh.name.includes('Rim') && mesh.material) {
            const mat = (mesh.material as THREE.Material).clone();
            mat.transparent = true;
            mat.opacity = 0.36;
            mat.depthWrite = false;
            mesh.material = mat;
          }
        }
      });
      group.add(custom);
    } else {
      const glassGeo = new THREE.CylinderGeometry(
        CUP_RADIUS,
        CUP_RADIUS * 0.86,
        CUP_HEIGHT,
        20,
        1,
        true
      );
      const glassMat = new THREE.MeshPhongMaterial({
        color: 0xdbeafe,
        transparent: true,
        opacity: 0.42,
        shininess: 90,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const glass = new THREE.Mesh(glassGeo, glassMat);
      glass.position.y = CUP_HEIGHT / 2;
      group.add(glass);

      const base = new THREE.Mesh(
        new THREE.CircleGeometry(CUP_RADIUS * 0.86, 20),
        glassMat
      );
      base.rotation.x = -Math.PI / 2;
      base.position.y = 0.005;
      group.add(base);

      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(CUP_RADIUS, 0.015, 8, 24),
        new THREE.MeshBasicMaterial({ color: 0xffffff })
      );
      rim.rotation.x = Math.PI / 2;
      rim.position.y = CUP_HEIGHT;
      group.add(rim);
    }

    // Dynamic white liquid inside
    const liquidGeo = new THREE.CylinderGeometry(
      CUP_RADIUS * 0.9,
      CUP_RADIUS * 0.8,
      CUP_HEIGHT * 0.94,
      18
    );
    const liquidMat = new THREE.MeshLambertMaterial({
      color: 0xfafafa,
      emissive: 0x222222,
    });
    const liquidMesh = new THREE.Mesh(liquidGeo, liquidMat);
    liquidMesh.visible = false;
    group.add(liquidMesh);

    let targetRatio = 0;
    let displayRatio = 0;
    let hitPulse = 0;

    const setFillRatio = (ratio: number) => {
      targetRatio = Math.max(0, Math.min(1, ratio));
    };

    const triggerHitPulse = () => {
      hitPulse = 1;
    };

    const update = (dt: number) => {
      displayRatio += (targetRatio - displayRatio) * Math.min(1, dt * 10);
      if (displayRatio <= 0.001) {
        liquidMesh.visible = false;
      } else {
        liquidMesh.visible = true;
        liquidMesh.scale.y = displayRatio;
        liquidMesh.position.y = (CUP_HEIGHT * 0.94 * displayRatio) / 2 + 0.01;
      }

      if (hitPulse > 0.001) {
        hitPulse = Math.max(0, hitPulse - dt * 5.5);
        const s = Math.sin(hitPulse * Math.PI) * 0.07;
        group.scale.set(1 + s, 1 - s * 0.6, 1 + s);
      } else {
        group.scale.set(1, 1, 1);
      }
    };

    return { group, liquidMesh, setFillRatio, triggerHitPulse, update };
  }

  createTeacher(): TeacherRig {
    const group = new THREE.Group();
    group.position.set(0, 0, -1.65);

    const custom = this.cloneCached('teacher');
    if (custom) {
      group.add(custom);
      const head = custom.getObjectByName('TeacherHead') ?? new THREE.Group();
      let alertHalo = custom.getObjectByName('AlertHalo');
      if (!alertHalo) {
        alertHalo = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.14, 0),
          new THREE.MeshBasicMaterial({ color: 0xf59e0b })
        );
        alertHalo.position.set(0, 2.35, 0);
        group.add(alertHalo);
      }
      alertHalo.visible = false;
      return { group, head, alertHalo };
    }

    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.62, 0.85, 0.36),
      new THREE.MeshLambertMaterial({ color: 0x374151 })
    );
    torso.position.y = 1.15;
    group.add(torso);

    const legs = new THREE.Mesh(
      new THREE.BoxGeometry(0.52, 0.72, 0.32),
      new THREE.MeshLambertMaterial({ color: 0x1f2937 })
    );
    legs.position.y = 0.36;
    group.add(legs);

    const head = new THREE.Group();
    head.position.set(0, 1.82, 0);

    const skull = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, 0.44, 0.42),
      new THREE.MeshLambertMaterial({ color: 0xf3c6a5 })
    );
    head.add(skull);

    const hair = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.36, 0.22),
      new THREE.MeshLambertMaterial({ color: 0x4a3728 })
    );
    hair.position.set(0, 0.06, -0.14);
    head.add(hair);

    const eyeGeo = new THREE.BoxGeometry(0.08, 0.06, 0.04);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
    const leftEye = new THREE.Mesh(eyeGeo, eyeMat);
    leftEye.position.set(-0.1, 0.04, 0.21);
    const rightEye = new THREE.Mesh(eyeGeo, eyeMat);
    rightEye.position.set(0.1, 0.04, 0.21);
    head.add(leftEye, rightEye);

    group.add(head);

    const alertHalo = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.14, 0),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b })
    );
    alertHalo.position.set(0, 2.35, 0);
    alertHalo.visible = false;
    group.add(alertHalo);

    return { group, head, alertHalo };
  }

  createCucumberViewmodel(): THREE.Group {
    const group = new THREE.Group();

    const custom = this.cloneCached('cucumber');
    if (custom) {
      group.add(custom);
      return group;
    }

    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.055, 0.26, 6, 12),
      new THREE.MeshLambertMaterial({ color: 0x2f855a })
    );
    body.name = 'CucumberBody';
    body.rotation.x = Math.PI / 2;
    group.add(body);

    const tip = new THREE.Mesh(
      new THREE.SphereGeometry(0.03, 8, 8),
      new THREE.MeshLambertMaterial({ color: 0x48bb78 })
    );
    tip.name = 'CucumberTip';
    tip.position.z = -0.18;
    group.add(tip);

    // Fallback hand + sleeve
    const hand = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.08, 0.11),
      new THREE.MeshLambertMaterial({ color: 0xe8b496 })
    );
    hand.position.set(0.02, -0.02, 0.02);
    group.add(hand);

    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.058, 0.24, 10),
      new THREE.MeshStandardMaterial({ color: 0xf2f2f2 })
    );
    sleeve.name = 'ViewmodelSleeve';
    sleeve.rotation.x = Math.PI * 0.68;
    sleeve.rotation.z = -0.35;
    sleeve.position.set(0.14, -0.14, 0.24);
    group.add(sleeve);

    return group;
  }

  upgradeCucumberViewmodel(targetGroup: THREE.Group): void {
    const custom = this.cloneCached('cucumber');
    if (!custom) return;
    targetGroup.clear();
    targetGroup.add(custom);
  }

  scaleCucumberByLibido(targetGroup: THREE.Group, libidoNorm: number): number {
    const clamped = Math.max(0.15, Math.min(2.2, libidoNorm));
    const lenScale = 0.48 + 0.72 * clamped;
    const girthScale = 0.58 + 0.52 * clamped;

    targetGroup.traverse((obj) => {
      if (obj.name.startsWith('Cucumber')) {
        if (!obj.userData.baseScale) {
          obj.userData.baseScale = obj.scale.clone();
          obj.userData.basePos = obj.position.clone();
        }
        const bs = obj.userData.baseScale as THREE.Vector3;
        const bp = obj.userData.basePos as THREE.Vector3;
        // Fallback CapsuleGeometry is rotated PI/2 around X, so local Y is length
        if (Math.abs(obj.rotation.x - Math.PI / 2) < 0.01) {
          obj.scale.set(bs.x * girthScale, bs.y * lenScale, bs.z * girthScale);
        } else {
          obj.scale.set(bs.x * girthScale, bs.y * girthScale, bs.z * lenScale);
        }
        obj.position.set(bp.x * girthScale, bp.y * girthScale, bp.z * lenScale);
      }
    });

    return lenScale;
  }

  applyCucumberSkin(targetGroup: THREE.Group, skin: CucumberSkinId): void {
    targetGroup.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh || !obj.name.startsWith('Cucumber')) return;
      const mesh = obj as THREE.Mesh;
      if (!mesh.material) return;
      if (!mesh.userData.baseColor) {
        const orig = mesh.material as THREE.MeshStandardMaterial;
        mesh.userData.baseColor = orig.color ? orig.color.getHex() : 0x2f855a;
      }
      const mat = (mesh.material as THREE.Material).clone() as THREE.MeshStandardMaterial;
      if (skin === 'classic') {
        mat.color?.setHex(mesh.userData.baseColor as number);
        mat.metalness = 0.05;
        mat.roughness = 0.45;
        mat.emissive?.setHex(0x000000);
        mat.emissiveIntensity = 0;
        mat.transparent = false;
        mat.opacity = 1;
      } else if (skin === 'golden') {
        mat.color?.setHex(0xfacc15);
        mat.metalness = 0.85;
        mat.roughness = 0.2;
        mat.emissive?.setHex(0x854d0e);
        mat.emissiveIntensity = 0.18;
      } else if (skin === 'neon') {
        mat.color?.setHex(0x06b6d4);
        mat.metalness = 0.2;
        mat.roughness = 0.25;
        mat.emissive?.setHex(0x22d3ee);
        mat.emissiveIntensity = 0.65;
      } else if (skin === 'magma') {
        mat.color?.setHex(0xea580c);
        mat.metalness = 0.15;
        mat.roughness = 0.55;
        mat.emissive?.setHex(0xf97316);
        mat.emissiveIntensity = 0.7;
      } else if (skin === 'diamond') {
        mat.color?.setHex(0xbae6fd);
        mat.metalness = 0.35;
        mat.roughness = 0.08;
        mat.emissive?.setHex(0x38bdf8);
        mat.emissiveIntensity = 0.35;
      }
      mesh.material = mat;
    });
  }

  createPigeonActor(): LoadedActorAsset {
    const cached = this.cache.get('pigeon');
    if (cached) {
      return { group: cached.scene.clone(true), clips: cached.animations };
    }
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 8),
      new THREE.MeshLambertMaterial({ color: 0x94a3b8 })
    );
    g.add(body);
    return { group: g, clips: [] };
  }

  createDirectorActor(): LoadedActorAsset {
    const cached = this.cache.get('director_alex');
    if (cached) {
      const group = cached.scene.clone(true);
      this.normalizeGroundedHeight(group, 1.85);
      return { group, clips: cached.animations };
    }
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 1.75, 0.3),
      new THREE.MeshLambertMaterial({ color: 0x65a30d })
    );
    body.position.y = 0.875;
    g.add(body);
    return { group: g, clips: [] };
  }

  createCreeperActor(): LoadedActorAsset {
    const cached = this.cache.get('creeper');
    if (cached) {
      const group = cached.scene.clone(true);
      this.normalizeGroundedHeight(group, 1.65);
      return { group, clips: cached.animations };
    }
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 1.6, 0.3),
      new THREE.MeshLambertMaterial({ color: 0x4cc240 })
    );
    body.position.y = 0.8;
    g.add(body);
    return { group: g, clips: [] };
  }

  private normalizeGroundedHeight(group: THREE.Group, targetHeight: number): void {
    const box = new THREE.Box3().setFromObject(group);
    const size = new THREE.Vector3();
    box.getSize(size);
    if (size.y > 0.01 && Math.abs(size.y - targetHeight) > 0.25) {
      const s = targetHeight / size.y;
      group.scale.multiplyScalar(s);
    }
    const after = new THREE.Box3().setFromObject(group);
    group.position.y -= after.min.y;
  }

  tintViewmodelSleeve(targetGroup: THREE.Group, colorHex: number): void {
    targetGroup.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && obj.name.includes('Sleeve')) {
        const mesh = obj as THREE.Mesh;
        if (mesh.material) {
          const mat = (mesh.material as THREE.Material).clone() as THREE.MeshStandardMaterial;
          if (mat.color) {
            mat.color.setHex(colorHex);
          }
          mesh.material = mat;
        }
      }
    });
  }

  createRemoteStudent(colorHex: number): THREE.Group {
    const custom = this.cloneCached('student');
    if (custom) {
      custom.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh && obj.name.includes('Shirt')) {
          const mesh = obj as THREE.Mesh;
          if (mesh.material) {
            const mat = (mesh.material as THREE.Material).clone() as THREE.MeshStandardMaterial;
            if (mat.color) {
              mat.color.setHex(colorHex);
            }
            mesh.material = mat;
          }
        }
      });
      return custom;
    }

    const group = new THREE.Group();

    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.52, 0.28),
      new THREE.MeshLambertMaterial({ color: colorHex })
    );
    torso.position.y = 0.85;
    group.add(torso);

    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 10),
      new THREE.MeshLambertMaterial({ color: 0xf3c6a5 })
    );
    head.position.y = 1.32;
    group.add(head);

    return group;
  }
}
