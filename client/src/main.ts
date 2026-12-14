import './styles.css';
import type { RoomSnapshot, ServerMessage } from '@shared/protocol';
import { SoundEffects } from './audio/SoundEffects';
import { GameScene } from './game/GameScene';
import { NetworkClient } from './network/NetworkClient';
import { HudManager } from './ui/HudManager';

const container = document.getElementById('game-container')!;
const gameScene = new GameScene(container);
const hud = new HudManager();
const sfx = new SoundEffects();

let localPlayerId: string | null = null;
let latestSnapshot: RoomSnapshot | null = null;
let isFiring = false;
let creeperFusePlayed = false;

const network = new NetworkClient(
  (msg: ServerMessage) => {
    if (msg.type === 'room_joined') {
      localPlayerId = msg.playerId;
      latestSnapshot = msg.snapshot;
      creeperFusePlayed = false;
      gameScene.setLocalPlayer(msg.playerId, msg.seatIndex);
      gameScene.applySnapshot(msg.snapshot);
      hud.renderSnapshot(msg.snapshot, msg.playerId, () => sfx.playWarning());
      return;
    }

    if (msg.type === 'snapshot') {
      latestSnapshot = msg.snapshot;
      gameScene.applySnapshot(msg.snapshot);
      if (msg.snapshot.activeEvent?.type === 'creeper' && msg.snapshot.activeEvent.phase === 'FUSE') {
        if (!creeperFusePlayed) {
          creeperFusePlayed = true;
          sfx.playCreeperFuse();
        }
      } else {
        creeperFusePlayed = false;
      }
      if (localPlayerId) {
        hud.renderSnapshot(msg.snapshot, localPlayerId, () => sfx.playWarning());
      }
      return;
    }

    if (msg.type === 'droplet_spawn') {
      const player = latestSnapshot?.players.find((p) => p.id === msg.playerId);
      if (player) {
        const isLocal = msg.playerId === localPlayerId;
        gameScene.spawnDropletForPlayer(
          player.seatIndex,
          msg.yaw,
          msg.pitch,
          msg.speedMultiplier,
          isLocal
        );
        if (isLocal) {
          sfx.playSquirt();
        }
      }
      return;
    }

    if (msg.type === 'droplet_hit') {
      gameScene.triggerCupHit();
      if (msg.playerId === localPlayerId) {
        hud.triggerHitmarker();
        sfx.playCupHit();
      }
      return;
    }

    if (msg.type === 'teacher_hit') {
      gameScene.triggerTeacherHit(msg.x, msg.y, msg.z);
      hud.flashTeacherHit(msg.playerName, msg.wokeUp);
      sfx.playTeacherHit(msg.wokeUp);
      return;
    }

    if (msg.type === 'player_hit') {
      gameScene.triggerPlayerHitSplash(msg.x, msg.y, msg.z);
      if (msg.victimId === localPlayerId) {
        const me = latestSnapshot?.players.find((p) => p.id === localPlayerId);
        const shieldLvl = me?.shieldLevel ?? 0;
        const duration = Math.max(1200, 3200 * Math.pow(0.5, shieldLvl));
        hud.showScreenSplat(duration);
        sfx.playScreenSplat();
      } else if (msg.attackerId === localPlayerId) {
        hud.triggerHitmarker();
        sfx.playCupHit();
      }
      return;
    }

    if (msg.type === 'teacher_drink') {
      sfx.playDrinkGulp();
      hud.flashEventNotice(
        msg.kind === 'full_cup'
          ? `VERRE PLEIN ! Manche ${msg.roundNumber} — Choisis une compétence !`
          : 'Le prof boit une gorgée ! (-18% points)',
        msg.kind === 'random_sip',
        2600
      );
      return;
    }

    if (msg.type === 'event_notice') {
      if (msg.eventType === 'director' && msg.outcome === 'started') {
        sfx.playDirectorIntro();
      } else if (msg.eventType === 'pigeon' && msg.outcome === 'started') {
        sfx.playPigeonCoo();
      } else if (msg.eventType === 'creeper' && msg.outcome === 'creeper_boom') {
        sfx.playMinecraftExplosion();
        gameScene.triggerCreeperExplosion(msg.x ?? 0, msg.y ?? 0.9, msg.z ?? 2.2);
      }
      hud.flashEventNotice(
        msg.message,
        msg.outcome === 'pigeon_drank' || msg.outcome === 'creeper_boom',
        3200
      );
      return;
    }

    if (msg.type === 'penalty') {
      if (msg.playerId === localPlayerId) {
        isFiring = false;
        hud.setFiringVisual(false);
        hud.flashPenalty();
        sfx.playPenalty();
      }
      return;
    }

    if (msg.type === 'error') {
      hud.showError(msg.message);
    }
  },
  () => {}
);

// Menu & Settings DOM
const nameInput = document.getElementById('player-name') as HTMLInputElement;
const codeInput = document.getElementById('room-code-input') as HTMLInputElement;
const createBtn = document.getElementById('create-room-btn')!;
const joinBtn = document.getElementById('join-room-btn')!;
const startBtn = document.getElementById('start-game-btn')!;
const restartBtn = document.getElementById('restart-game-btn')!;
const copyCodeBtn = document.getElementById('copy-code-btn')!;
const copyCodeLabel = document.getElementById('copy-code-label')!;
const leaveLobbyBtn = document.getElementById('leave-lobby-btn')!;
const hudLeaveBtn = document.getElementById('hud-leave-btn')!;
const hudQuickLeaveBtn = document.getElementById('hud-quick-leave-btn')!;
const leaveResultsBtn = document.getElementById('leave-results-btn')!;
const mobileFireBtn = document.getElementById('mobile-fire-btn')!;
const sfxToggleBtn = document.getElementById('sfx-toggle-btn')!;
const sfxIconOn = document.getElementById('sfx-icon-on')!;
const sfxIconOff = document.getElementById('sfx-icon-off')!;
const sfxLabel = document.getElementById('sfx-label')!;
const sensSlider = document.getElementById('sensitivity-slider') as HTMLInputElement;
const sensValue = document.getElementById('sensitivity-value')!;

// Load saved preferences
const savedName = localStorage.getItem('spcup_name');
if (savedName) nameInput.value = savedName;

const savedSens = Number(localStorage.getItem('spcup_sens') || '1.0');
if (!Number.isNaN(savedSens) && savedSens >= 0.5 && savedSens <= 2.0) {
  sensSlider.value = String(savedSens);
  sensValue.textContent = `${savedSens.toFixed(1)}x`;
  gameScene.playerCam.sensitivityMultiplier = savedSens;
}

function syncSfxUi(): void {
  const on = sfx.isEnabled();
  sfxToggleBtn.setAttribute('aria-pressed', String(on));
  sfxIconOn.classList.toggle('hidden', !on);
  sfxIconOff.classList.toggle('hidden', on);
  sfxLabel.textContent = on ? 'Activés' : 'Coupés';
}
syncSfxUi();

sfxToggleBtn.addEventListener('click', () => {
  sfx.setEnabled(!sfx.isEnabled());
  syncSfxUi();
  sfx.playClick();
});

sensSlider.addEventListener('input', () => {
  const val = Number(sensSlider.value);
  gameScene.playerCam.sensitivityMultiplier = val;
  sensValue.textContent = `${val.toFixed(1)}x`;
  localStorage.setItem('spcup_sens', String(val));
});

async function handleCreateRoom(): Promise<void> {
  sfx.playClick();
  hud.clearError();
  const playerName = nameInput.value.trim() || 'Élève';
  localStorage.setItem('spcup_name', playerName);
  try {
    await network.connect();
    network.send({ type: 'create_room', name: playerName });
  } catch {
    hud.showError('Impossible de joindre le serveur.');
  }
}

async function handleJoinRoom(): Promise<void> {
  sfx.playClick();
  hud.clearError();
  const code = codeInput.value.trim().toUpperCase();
  if (!code) {
    hud.showError('Entre un code de salle.');
    return;
  }
  const playerName = nameInput.value.trim() || 'Élève';
  localStorage.setItem('spcup_name', playerName);
  try {
    await network.connect();
    network.send({ type: 'join_room', code, name: playerName });
  } catch {
    hud.showError('Impossible de joindre le serveur.');
  }
}

function leaveToMenu(): void {
  sfx.playClick();
  isFiring = false;
  hud.setMobileFirePressed(false);
  network.disconnect();
  localPlayerId = null;
  latestSnapshot = null;
  gameScene.setMenuOrbit(true);
  hud.showMainMenu();
}

createBtn.addEventListener('click', () => void handleCreateRoom());
joinBtn.addEventListener('click', () => void handleJoinRoom());

nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void handleCreateRoom();
});
codeInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') void handleJoinRoom();
});

copyCodeBtn.addEventListener('click', async () => {
  sfx.playClick();
  if (!latestSnapshot?.code) return;
  try {
    await navigator.clipboard.writeText(latestSnapshot.code);
    copyCodeLabel.textContent = 'Copié !';
    window.setTimeout(() => {
      copyCodeLabel.textContent = 'Copier';
    }, 1500);
  } catch {
    copyCodeLabel.textContent = latestSnapshot.code;
  }
});

startBtn.addEventListener('click', () => {
  sfx.playClick();
  network.send({ type: 'start_game' });
});

restartBtn.addEventListener('click', () => {
  sfx.playClick();
  network.send({ type: 'restart_game' });
});

leaveLobbyBtn.addEventListener('click', leaveToMenu);
hudLeaveBtn.addEventListener('click', leaveToMenu);
hudQuickLeaveBtn.addEventListener('click', leaveToMenu);
leaveResultsBtn.addEventListener('click', leaveToMenu);

// Touch & FPS controls
const canvas = gameScene.renderer.domElement;
let isTouchMode =
  window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
hud.setTouchMode(isTouchMode);

let lookTouchId: number | null = null;
let lastTouchX = 0;
let lastTouchY = 0;

window.addEventListener(
  'touchstart',
  () => {
    if (!isTouchMode) {
      isTouchMode = true;
      hud.setTouchMode(true);
    }
  },
  { once: true, passive: true }
);

canvas.addEventListener(
  'touchstart',
  (e) => {
    if (latestSnapshot?.phase !== 'PLAYING') return;
    e.preventDefault();
    if (lookTouchId === null) {
      const t = e.changedTouches[0];
      if (t) {
        lookTouchId = t.identifier;
        lastTouchX = t.clientX;
        lastTouchY = t.clientY;
      }
    }
  },
  { passive: false }
);

canvas.addEventListener(
  'touchmove',
  (e) => {
    if (latestSnapshot?.phase !== 'PLAYING' || lookTouchId === null) return;
    e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === lookTouchId) {
        const dx = t.clientX - lastTouchX;
        const dy = t.clientY - lastTouchY;
        lastTouchX = t.clientX;
        lastTouchY = t.clientY;
        gameScene.playerCam.onMouseMove(dx * 2.2, dy * 2.2);
        break;
      }
    }
  },
  { passive: false }
);

const clearLookTouch = (e: TouchEvent) => {
  if (lookTouchId === null) return;
  for (let i = 0; i < e.changedTouches.length; i++) {
    if (e.changedTouches[i].identifier === lookTouchId) {
      lookTouchId = null;
      break;
    }
  }
};
canvas.addEventListener('touchend', clearLookTouch, { passive: true });
canvas.addEventListener('touchcancel', clearLookTouch, { passive: true });

mobileFireBtn.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (latestSnapshot?.phase === 'PLAYING') {
      isFiring = true;
      hud.setMobileFirePressed(true);
    }
  },
  { passive: false }
);

const stopMobileFire = (e: TouchEvent) => {
  e.preventDefault();
  e.stopPropagation();
  isFiring = false;
  hud.setMobileFirePressed(false);
};
mobileFireBtn.addEventListener('touchend', stopMobileFire, { passive: false });
mobileFireBtn.addEventListener('touchcancel', stopMobileFire, { passive: false });

canvas.addEventListener('click', () => {
  if (
    !isTouchMode &&
    latestSnapshot?.phase === 'PLAYING' &&
    typeof canvas.requestPointerLock === 'function' &&
    document.pointerLockElement !== canvas
  ) {
    canvas.requestPointerLock();
  }
});

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  gameScene.playerCam.isLocked = locked;
  hud.setPointerLocked(locked);
  if (!locked) {
    isFiring = false;
    hud.setFiringVisual(false);
  }
});

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === canvas) {
    gameScene.playerCam.onMouseMove(e.movementX, e.movementY);
  }
});

document.addEventListener('mousedown', (e) => {
  if (e.button === 0 && document.pointerLockElement === canvas && latestSnapshot?.phase === 'PLAYING') {
    isFiring = true;
    hud.setFiringVisual(true);
  }
});

document.addEventListener('mouseup', (e) => {
  if (e.button === 0) {
    isFiring = false;
    hud.setFiringVisual(false);
  }
});

// Skill picker wiring (click/tap OR keys 1/2/3 even while pointer-locked!)
hud.setSkillHandler((skillId) => {
  sfx.playSkillPick();
  network.send({ type: 'choose_skill', skillId });
});

document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && latestSnapshot?.phase === 'PLAYING') {
    e.preventDefault();
    isFiring = true;
    hud.setFiringVisual(true);
    return;
  }

  if (latestSnapshot?.phase === 'PLAYING' && localPlayerId) {
    const idx =
      e.key === '1' || e.code === 'Digit1'
        ? 0
        : e.key === '2' || e.code === 'Digit2'
          ? 1
          : e.key === '3' || e.code === 'Digit3'
            ? 2
            : -1;
    if (idx >= 0) {
      const me = latestSnapshot.players.find((p) => p.id === localPlayerId);
      const chosen = me?.offeredSkills[idx];
      if (chosen) {
        sfx.playSkillPick();
        network.send({ type: 'choose_skill', skillId: chosen });
      }
    }
  }
});

document.addEventListener('keyup', (e) => {
  if (e.code === 'Space') {
    isFiring = false;
    hud.setFiringVisual(false);
  }
});

// Drive loop with renderer.setAnimationLoop and pause when tab is hidden
let lastFrame = performance.now();
let inputTimer = 0;

function animate(now: number): void {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
  lastFrame = now;

  inputTimer += dt;
  if (inputTimer >= 0.05 && latestSnapshot?.phase === 'PLAYING') {
    inputTimer = 0;
    network.send({
      type: 'player_input',
      yaw: gameScene.playerCam.yaw,
      pitch: gameScene.playerCam.pitch,
      isFiring,
    });
  }

  gameScene.update(dt, isFiring);
}

gameScene.renderer.setAnimationLoop(animate);

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    gameScene.renderer.setAnimationLoop(null);
    isFiring = false;
    hud.setFiringVisual(false);
  } else {
    lastFrame = performance.now();
    gameScene.renderer.setAnimationLoop(animate);
  }
});
