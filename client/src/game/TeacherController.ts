import type { TeacherDrinkAction, TeacherState } from '@shared/constants';
import type { TeacherRig } from '../assets/AssetFactory';

export class TeacherController {
  private rig: TeacherRig;
  private state: TeacherState = 'WRITING';
  private drinkAction: TeacherDrinkAction = 'NONE';
  private currentYaw = Math.PI;
  private currentHeadYaw = 0;
  private currentHeadPitch = 0;
  private haloScale = 0;
  private flinchTimer = 0;
  private elapsed = 0;

  constructor(rig: TeacherRig) {
    this.rig = rig;
    this.rig.group.rotation.y = Math.PI;
  }

  setState(state: TeacherState): void {
    if (this.state !== state && state === 'WARNING') {
      this.haloScale = 0.05;
    }
    this.state = state;
  }

  setDrinkAction(action: TeacherDrinkAction): void {
    this.drinkAction = action;
  }

  triggerHitFlinch(): void {
    this.flinchTimer = 0.36;
    this.haloScale = 1.35;
  }

  update(dt: number): void {
    this.elapsed += dt;

    let targetYaw = Math.PI;
    let targetHeadYaw = 0;
    let targetHeadPitch = 0;
    let targetY = 0;
    let targetRoll = 0;
    let turnSpeed = 6;

    if (this.drinkAction !== 'NONE') {
      // Teacher turns forward, tilts head back and gulps
      targetYaw = 0.08;
      targetHeadYaw = 0;
      targetHeadPitch = 0.42 + Math.sin(this.elapsed * 14) * 0.11;
      targetY = Math.abs(Math.sin(this.elapsed * 8)) * 0.03;
      turnSpeed = 12;
      this.rig.alertHalo.visible = false;
    } else if (this.state === 'WRITING') {
      targetYaw = Math.PI;
      targetHeadYaw = 0;
      targetY = Math.abs(Math.sin(this.elapsed * 6.5)) * 0.022;
      targetRoll = Math.sin(this.elapsed * 4.2) * 0.045;
      turnSpeed = 6;
      this.rig.alertHalo.visible = false;
      this.haloScale = 0;
    } else if (this.state === 'WARNING') {
      targetYaw = Math.PI * 0.82;
      targetHeadYaw = -0.65;
      turnSpeed = 9;
      this.rig.alertHalo.visible = true;
      this.rig.alertHalo.rotation.y += dt * 8;
      this.haloScale = Math.min(1.12, this.haloScale + dt * 6);
      const pulse = 1 + Math.sin(this.elapsed * 14) * 0.1;
      this.rig.alertHalo.scale.setScalar(Math.min(1, this.haloScale) * pulse);
    } else {
      targetYaw = 0;
      targetHeadYaw = Math.sin(this.elapsed * 2.8) * 0.35;
      turnSpeed = 16;
      this.rig.alertHalo.visible = true;
      this.rig.alertHalo.rotation.y += dt * 13;
      const pulse = 1 + Math.sin(this.elapsed * 18) * 0.12;
      this.rig.alertHalo.scale.setScalar(pulse);
    }

    if (this.flinchTimer > 0) {
      this.flinchTimer = Math.max(0, this.flinchTimer - dt);
      const flinchRatio = this.flinchTimer / 0.36;
      targetY += Math.sin(flinchRatio * Math.PI) * 0.18;
      targetHeadYaw += Math.sin(this.elapsed * 45) * 0.25;
      turnSpeed = 26;
    }

    const bodyLerp = Math.min(1, dt * turnSpeed);
    const headLerp = Math.min(1, dt * 14);
    this.currentYaw += (targetYaw - this.currentYaw) * bodyLerp;
    this.currentHeadYaw += (targetHeadYaw - this.currentHeadYaw) * headLerp;
    this.currentHeadPitch += (targetHeadPitch - this.currentHeadPitch) * headLerp;

    this.rig.group.rotation.y = this.currentYaw;
    this.rig.group.position.y += (targetY - this.rig.group.position.y) * Math.min(1, dt * 16);
    this.rig.group.rotation.z += (targetRoll - this.rig.group.rotation.z) * Math.min(1, dt * 10);
    this.rig.head.rotation.y = this.currentHeadYaw;
    this.rig.head.rotation.x = this.currentHeadPitch;
  }
}
