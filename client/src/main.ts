import './styles.css';
import type { RoomSnapshot, ServerMessage } from '@shared/protocol';
import {
  CUCUMBER_SKINS,
  PLAYER_TITLES,
  type CucumberSkinId,
  type PlayerTitleId,
} from '@shared/skills';
import { SoundEffects } from './audio/SoundEffects';
import { GameScene, STUDENT_COLORS } from './game/GameScene';
import { NetworkClient } from './network/NetworkClient';
import { ProfileStore } from './progression/ProfileStore';
import { formatKeyCode, SettingsStore } from './settings/SettingsStore';
import { HudManager } from './ui/HudManager';

const container = document.getElementById('game-container')!;
const gameScene = new GameScene(container);
const hud = new HudManager();
const sfx = new SoundEffects();
const settings = new SettingsStore();
const profile = new ProfileStore();

let localPlayerId: string | null = null;
let latestSnapshot: RoomSnapshot | null = null;
let isFiring = false;
let creeperFusePlayed = false;
let matchRecorded = false;
let rebindTarget: 'fireKey' | 'powerKey' | null = null;

function applySettingsToSystems(): void {
  const s = settings.get();
  gameScene.setAccessibilityOptions({
    sensitivity: s.sensitivity,
    invertY: s.invertY,
    fov: s.fov,
    showTrajectory: s.showTrajectory,
    reducedEffects: s.reducedEffects,
  });
  sfx.setVolumes(s.sfxVolume, s.musicVolume);
  hud.setKeyLabels(formatKeyCode(s.fireKey), formatKeyCode(s.powerKey));
}

applySettingsToSystems();
gameScene.setLocalCosmetics(profile.getCosmetics());
settings.onChange(applySettingsToSystems);

const network = new NetworkClient(
  (msg: ServerMessage) => {
    if (msg.type === 'room_joined') {
      localPlayerId = msg.playerId;
      latestSnapshot = msg.snapshot;
      creeperFusePlayed = false;
      matchRecorded = false;
      gameScene.setLocalPlayer(msg.playerId, msg.seatIndex);
      gameScene.setLocalCosmetics(profile.getCosmetics());
      gameScene.applySnapshot(msg.snapshot);
      hud.renderSnapshot(msg.snapshot, msg.playerId, () => sfx.playWarning());
      return;
    }

    if (msg.type === 'snapshot') {
      latestSnapshot = msg.snapshot;
      gameScene.applySnapshot(msg.snapshot);

      if (msg.snapshot.phase === 'PLAYING') {
        matchRecorded = false;
      } else if (msg.snapshot.phase === 'FINISHED' && !matchRecorded && localPlayerId) {
        matchRecorded = true;
        const me = msg.snapshot.players.find((p) => p.id === localPlayerId);
        const topScore = Math.max(0, ...msg.snapshot.players.map((p) => p.score));
        if (me && !me.isSpectator) {
          profile.recordMatchEnd(me.score, me.score >= topScore && me.score > 0, me.combo);
          refreshProfileBadge();
        }
      }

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
          isLocal,
          Boolean(msg.homing),
          Boolean(msg.focused)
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
        const isPerf = Boolean(msg.perfect);
        if (isPerf) profile.recordPerfectShot();
        hud.triggerHitmarker(isPerf ? 'perfect' : 'normal');
        sfx.playCupHit(isPerf);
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
        if (msg.blocked) {
          hud.pushScoreFeed(0, 'Bouclier : tache bloquée !', 'coop');
        } else {
          const me = latestSnapshot?.players.find((p) => p.id === localPlayerId);
          const shieldLvl = me?.shieldLevel ?? 0;
          const duration = Math.max(1200, 3200 * Math.pow(0.5, shieldLvl));
          hud.showScreenSplat(duration);
          sfx.playScreenSplat();
        }
      } else if (msg.attackerId === localPlayerId && !msg.blocked) {
        hud.triggerHitmarker('pvp');
        sfx.playCupHit(false);
      }
      return;
    }

    if (msg.type === 'power_activated') {
      if (msg.playerId === localPlayerId) {
        sfx.playPowerActivate();
        if (msg.powerId === 'shield') {
          hud.clearScreenSplats();
        }
        hud.pushScoreFeed(0, 'Pouvoir activé !', 'coop');
      }
      return;
    }

    if (msg.type === 'score_feed') {
      if (msg.playerId === localPlayerId) {
        hud.pushScoreFeed(msg.delta, msg.label, msg.kind);
        if (msg.kind === 'coop' && msg.delta > 0) {
          profile.recordCoopHit();
        }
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
      } else if (
        (msg.outcome === 'scared' || msg.outcome === 'director_jackpot')
      ) {
        sfx.playCoopSuccess();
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
  (_connected, reconnecting) => {
    hud.setReconnecting(Boolean(reconnecting));
  },
  (rttMs) => {
    hud.setPing(rttMs);
  }
);

// Menu, Modals & Settings DOM
const nameInput = document.getElementById('player-name') as HTMLInputElement;
const codeInput = document.getElementById('room-code-input') as HTMLInputElement;
const createBtn = document.getElementById('create-room-btn')!;
const joinBtn = document.getElementById('join-room-btn')!;
const startBtn = document.getElementById('start-game-btn')!;
const restartBtn = document.getElementById('restart-game-btn')!;
const voteRematchBtn = document.getElementById('vote-rematch-btn')!;
const toggleSpectatorBtn = document.getElementById('toggle-spectator-btn')!;
const copyCodeBtn = document.getElementById('copy-code-btn')!;
const copyCodeLabel = document.getElementById('copy-code-label')!;
const leaveLobbyBtn = document.getElementById('leave-lobby-btn')!;
const hudLeaveBtn = document.getElementById('hud-leave-btn')!;
const hudQuickLeaveBtn = document.getElementById('hud-quick-leave-btn')!;
const hudSettingsBtn = document.getElementById('hud-settings-btn')!;
const leaveResultsBtn = document.getElementById('leave-results-btn')!;
const mobileFireBtn = document.getElementById('mobile-fire-btn')!;
const mobilePowerBtn = document.getElementById('mobile-power-btn')!;
const powerWidget = document.getElementById('power-widget')!;

const sfxToggleBtn = document.getElementById('sfx-toggle-btn')!;
const sfxIconOn = document.getElementById('sfx-icon-on')!;
const sfxIconOff = document.getElementById('sfx-icon-off')!;
const sfxLabel = document.getElementById('sfx-label')!;
const sensSlider = document.getElementById('sensitivity-slider') as HTMLInputElement;
const sensValue = document.getElementById('sensitivity-value')!;

// Modals DOM
const profileModal = document.getElementById('profile-modal')!;
const profileContent = document.getElementById('profile-content')!;
const menuProfileBadge = document.getElementById('menu-profile-badge')!;
const openProfileBtn = document.getElementById('open-profile-btn')!;
const closeProfileBtn = document.getElementById('close-profile-btn')!;

const settingsModal = document.getElementById('settings-modal')!;
const openSettingsBtn = document.getElementById('open-settings-btn')!;
const closeSettingsBtn = document.getElementById('close-settings-btn')!;
const optFov = document.getElementById('opt-fov') as HTMLInputElement;
const optFovVal = document.getElementById('opt-fov-val')!;
const optSfx = document.getElementById('opt-sfx') as HTMLInputElement;
const optSfxVal = document.getElementById('opt-sfx-val')!;
const optMusic = document.getElementById('opt-music') as HTMLInputElement;
const optMusicVal = document.getElementById('opt-music-val')!;
const optInvertY = document.getElementById('opt-invert-y') as HTMLInputElement;
const optTrajectory = document.getElementById('opt-trajectory') as HTMLInputElement;
const optReduced = document.getElementById('opt-reduced') as HTMLInputElement;
const rebindFireBtn = document.getElementById('rebind-fire-btn')!;
const rebindPowerBtn = document.getElementById('rebind-power-btn')!;

const savedName = localStorage.getItem('spcup_name');
if (savedName) nameInput.value = savedName;

function refreshProfileBadge(): void {
  menuProfileBadge.textContent = `Niv. ${profile.getLevel()}`;
}
refreshProfileBadge();

function renderProfileModal(): void {
  const st = profile.get();
  const lvl = profile.getLevel();
  const xpProg = profile.getNextLevelProgress();
  const cos = profile.getCosmetics();
  const challenges = profile.getWeeklyChallenges();

  const skinButtons = (Object.values(CUCUMBER_SKINS)).map((sk) => {
    const locked = lvl < sk.unlockLevel;
    return `<button class="cosmetic-chip ${cos.skin === sk.id ? 'selected' : ''}" type="button" data-skin="${sk.id}" ${locked ? 'disabled' : ''}>
      <span class="seat-dot" style="background:${sk.swatch};color:${sk.swatch}"></span>
      <span>${sk.name}${locked ? ` (Niv.${sk.unlockLevel})` : ''}</span>
    </button>`;
  }).join('');

  const titleButtons = (Object.values(PLAYER_TITLES)).map((t) => {
    const locked = lvl < t.unlockLevel;
    return `<button class="cosmetic-chip ${cos.title === t.id ? 'selected' : ''}" type="button" data-title="${t.id}" ${locked ? 'disabled' : ''}>
      <span>${t.label}${locked ? ` (Niv.${t.unlockLevel})` : ''}</span>
    </button>`;
  }).join('');

  const sleeveSwatches = [null, ...STUDENT_COLORS.slice(0, 7)]
    .map((hex) => {
      const css = hex === null ? 'linear-gradient(135deg,#22c55e,#3b82f6)' : `#${hex.toString(16).padStart(6, '0')}`;
      return `<button class="cosmetic-chip ${cos.sleeveColor === hex ? 'selected' : ''}" type="button" data-sleeve="${hex === null ? 'auto' : hex}">
        <span class="seat-dot" style="background:${css};box-shadow:none"></span>
        <span>${hex === null ? 'Auto siège' : 'Couleur'}</span>
      </button>`;
    })
    .join('');

  const challengeRows = challenges
    .map(
      (c) => `<div class="challenge-row">
        <span>${c.label}</span>
        <strong class="tabular" style="color:${c.claimed ? '#4ade80' : '#fbbf24'}">${c.progress}/${c.goal} (+${c.xpReward} XP)</strong>
      </div>`
    )
    .join('');

  profileContent.innerHTML = `
    <div>
      <div style="display:flex;justify-content:space-between;font-size:0.84rem;margin-bottom:5px">
        <strong>Niveau ${lvl}</strong>
        <span class="tabular">${xpProg.current} / ${xpProg.needed} XP</span>
      </div>
      <div class="obj-track"><div class="obj-fill" style="width:${xpProg.pct}%"></div></div>
    </div>
    <div class="profile-stats-grid">
      <div class="stat-box"><div class="stat-val tabular">${st.gamesPlayed}</div><div class="stat-lbl">Parties</div></div>
      <div class="stat-box"><div class="stat-val tabular">${st.wins}</div><div class="stat-lbl">Victoires</div></div>
      <div class="stat-box"><div class="stat-val tabular">${st.bestScore}</div><div class="stat-lbl">Record pts</div></div>
      <div class="stat-box"><div class="stat-val tabular">${st.bestCombo}</div><div class="stat-lbl">Max Combo</div></div>
    </div>
    <div><div class="section-title" style="margin-bottom:6px">Concombre</div><div class="cosmetic-grid">${skinButtons}</div></div>
    <div><div class="section-title" style="margin-bottom:6px">Manche de chemise</div><div class="cosmetic-grid">${sleeveSwatches}</div></div>
    <div><div class="section-title" style="margin-bottom:6px">Titre affiché</div><div class="cosmetic-grid">${titleButtons}</div></div>
    <div><div class="section-title" style="margin-bottom:6px">Défis hebdomadaires</div><div style="display:flex;flex-direction:column;gap:6px">${challengeRows}</div></div>
  `;

  profileContent.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((b) => {
    b.addEventListener('click', () => {
      profile.setCosmetics({ skin: b.dataset.skin as CucumberSkinId });
      gameScene.setLocalCosmetics(profile.getCosmetics());
      sfx.playClick();
      renderProfileModal();
    });
  });
  profileContent.querySelectorAll<HTMLButtonElement>('[data-title]').forEach((b) => {
    b.addEventListener('click', () => {
      profile.setCosmetics({ title: b.dataset.title as PlayerTitleId });
      sfx.playClick();
      renderProfileModal();
    });
  });
  profileContent.querySelectorAll<HTMLButtonElement>('[data-sleeve]').forEach((b) => {
    b.addEventListener('click', () => {
      const val = b.dataset.sleeve === 'auto' ? null : Number(b.dataset.sleeve);
      profile.setCosmetics({ sleeveColor: val });
      gameScene.setLocalCosmetics(profile.getCosmetics());
      sfx.playClick();
      renderProfileModal();
    });
  });
}

function syncSettingsUi(): void {
  const s = settings.get();
  sensSlider.value = String(s.sensitivity);
  sensValue.textContent = `${s.sensitivity.toFixed(1)}x`;
  optFov.value = String(s.fov);
  optFovVal.textContent = `${s.fov}°`;
  optSfx.value = String(s.sfxVolume);
  optSfxVal.textContent = `${Math.round(s.sfxVolume * 100)}%`;
  optMusic.value = String(s.musicVolume);
  optMusicVal.textContent = `${Math.round(s.musicVolume * 100)}%`;
  optInvertY.checked = s.invertY;
  optTrajectory.checked = s.showTrajectory;
  optReduced.checked = s.reducedEffects;
  rebindFireBtn.textContent = formatKeyCode(s.fireKey);
  rebindPowerBtn.textContent = formatKeyCode(s.powerKey);

  const on = s.sfxVolume > 0.01;
  sfxToggleBtn.setAttribute('aria-pressed', String(on));
  sfxIconOn.classList.toggle('hidden', !on);
  sfxIconOff.classList.toggle('hidden', on);
  sfxLabel.textContent = on ? 'Activés' : 'Coupés';
}
syncSettingsUi();

openProfileBtn.addEventListener('click', () => {
  sfx.playClick();
  renderProfileModal();
  profileModal.classList.remove('hidden');
});
closeProfileBtn.addEventListener('click', () => {
  sfx.playClick();
  profileModal.classList.add('hidden');
});

const openSettingsModal = () => {
  sfx.playClick();
  syncSettingsUi();
  if (document.pointerLockElement) document.exitPointerLock();
  settingsModal.classList.remove('hidden');
};
openSettingsBtn.addEventListener('click', openSettingsModal);
hudSettingsBtn.addEventListener('click', openSettingsModal);
closeSettingsBtn.addEventListener('click', () => {
  sfx.playClick();
  rebindTarget = null;
  settingsModal.classList.add('hidden');
});

sfxToggleBtn.addEventListener('click', () => {
  const next = settings.get().sfxVolume > 0.01 ? 0 : 0.85;
  settings.update({ sfxVolume: next });
  syncSettingsUi();
  sfx.playClick();
});
sensSlider.addEventListener('input', () => {
  settings.update({ sensitivity: Number(sensSlider.value) });
  syncSettingsUi();
});
optFov.addEventListener('input', () => {
  settings.update({ fov: Number(optFov.value) });
  syncSettingsUi();
});
optSfx.addEventListener('input', () => {
  settings.update({ sfxVolume: Number(optSfx.value) });
  syncSettingsUi();
});
optMusic.addEventListener('input', () => {
  settings.update({ musicVolume: Number(optMusic.value) });
  syncSettingsUi();
});
optInvertY.addEventListener('change', () => {
  settings.update({ invertY: optInvertY.checked });
});
optTrajectory.addEventListener('change', () => {
  settings.update({ showTrajectory: optTrajectory.checked });
});
optReduced.addEventListener('change', () => {
  settings.update({ reducedEffects: optReduced.checked });
});

rebindFireBtn.addEventListener('click', () => {
  rebindTarget = 'fireKey';
  rebindFireBtn.textContent = 'Appuie...';
});
rebindPowerBtn.addEventListener('click', () => {
  rebindTarget = 'powerKey';
  rebindPowerBtn.textContent = 'Appuie...';
});

async function handleCreateRoom(): Promise<void> {
  sfx.playClick();
  hud.clearError();
  const playerName = nameInput.value.trim() || 'Élève';
  localStorage.setItem('spcup_name', playerName);
  const cos = profile.getCosmetics();
  network.setSessionContext(null, playerName, cos);
  try {
    await network.connect();
    network.send({
      type: 'create_room',
      name: playerName,
      reconnectToken: network.getReconnectToken(),
      cosmetics: cos,
    });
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
  const cos = profile.getCosmetics();
  network.setSessionContext(code, playerName, cos);
  try {
    await network.connect();
    network.send({
      type: 'join_room',
      code,
      name: playerName,
      reconnectToken: network.getReconnectToken(),
      cosmetics: cos,
    });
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

hud.setHandlers({
  onChooseSkill: (skillId) => {
    sfx.playSkillPick();
    network.send({ type: 'choose_skill', skillId });
  },
  onVoteRules: (rules) => {
    sfx.playClick();
    network.send({ type: 'vote_rules', rules });
  },
  onSelectPower: (powerId) => {
    sfx.playClick();
    network.send({ type: 'select_power', powerId });
  },
});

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

toggleSpectatorBtn.addEventListener('click', () => {
  sfx.playClick();
  network.send({ type: 'toggle_spectator' });
});

startBtn.addEventListener('click', () => {
  sfx.playClick();
  network.send({ type: 'start_game' });
});

restartBtn.addEventListener('click', () => {
  sfx.playClick();
  network.send({ type: 'restart_game' });
});

voteRematchBtn.addEventListener('click', () => {
  sfx.playClick();
  network.send({ type: 'vote_rematch' });
});

powerWidget.addEventListener('click', (e) => {
  e.stopPropagation();
  if (latestSnapshot?.phase === 'PLAYING') {
    network.send({ type: 'activate_power' });
  }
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

mobilePowerBtn.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (latestSnapshot?.phase === 'PLAYING') {
      network.send({ type: 'activate_power' });
    }
  },
  { passive: false }
);

canvas.addEventListener('click', () => {
  if (
    !isTouchMode &&
    settingsModal.classList.contains('hidden') &&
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

document.addEventListener('keydown', (e) => {
  if (rebindTarget) {
    e.preventDefault();
    if (e.code !== 'Escape') {
      settings.update({ [rebindTarget]: e.code });
    }
    rebindTarget = null;
    syncSettingsUi();
    return;
  }

  const s = settings.get();
  if (e.code === s.fireKey && latestSnapshot?.phase === 'PLAYING') {
    e.preventDefault();
    isFiring = true;
    hud.setFiringVisual(true);
    return;
  }

  if (e.code === s.powerKey && latestSnapshot?.phase === 'PLAYING') {
    e.preventDefault();
    network.send({ type: 'activate_power' });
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
  if (e.code === settings.get().fireKey) {
    isFiring = false;
    hud.setFiringVisual(false);
  }
});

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
