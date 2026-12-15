import { MAX_PLAYERS, type TeacherState } from '@shared/constants';
import type { RoomSnapshot, ScoreFeedKind } from '@shared/protocol';
import type { RoomRules } from '@shared/rules';
import {
  ALL_POWERS,
  PLAYER_TITLES,
  POWER_CATALOG,
  SKILL_CATALOG,
  type ActivePowerId,
  type SkillId,
} from '@shared/skills';
import { STUDENT_COLORS } from '../game/GameScene';

export class HudManager {
  private menuOverlay = document.getElementById('menu-overlay')!;
  private lobbyOverlay = document.getElementById('lobby-overlay')!;
  private hudOverlay = document.getElementById('hud-overlay')!;
  private resultsOverlay = document.getElementById('results-overlay')!;

  private errorBox = document.getElementById('menu-error')!;
  private lobbyCount = document.getElementById('lobby-count')!;
  private lobbyCode = document.getElementById('lobby-code')!;
  private lobbySeatsGrid = document.getElementById('lobby-seats-grid')!;
  private lobbyRulesPanel = document.getElementById('lobby-rules-panel')!;
  private lobbyPowersPanel = document.getElementById('lobby-powers-panel')!;
  private toggleSpectatorBtn = document.getElementById('toggle-spectator-btn')!;
  private lobbyWaitMsg = document.getElementById('lobby-wait-msg')!;
  private startBtn = document.getElementById('start-game-btn') as HTMLButtonElement;

  private dangerVignette = document.getElementById('danger-vignette')!;
  private screenSplatLayer = document.getElementById('screen-splat-layer')!;
  private directorIntroOverlay = document.getElementById('director-intro-overlay')!;
  private timerEl = document.getElementById('hud-timer')!;
  private roundChipEl = document.getElementById('hud-round-chip')!;
  private hudRoomCode = document.getElementById('hud-room-code')!;
  private hudPingEl = document.getElementById('hud-ping')!;
  private objTitleEl = document.getElementById('obj-title')!;
  private objProgressLabel = document.getElementById('obj-progress-label')!;
  private objFillEl = document.getElementById('obj-fill')!;
  private cupBarFill = document.getElementById('cup-bar-fill')!;
  private cupPercentEl = document.getElementById('cup-percent')!;
  private teacherBanner = document.getElementById('teacher-banner')!;
  private teacherStateText = document.getElementById('teacher-state-text')!;
  private eventBanner = document.getElementById('event-banner')!;
  private coopBar = document.getElementById('coop-progress-bar')!;
  private coopLabel = document.getElementById('coop-label')!;
  private coopFill = document.getElementById('coop-fill')!;
  private spectatorBanner = document.getElementById('spectator-banner')!;
  private reconnectBanner = document.getElementById('reconnect-banner')!;
  private penaltyBanner = document.getElementById('penalty-banner')!;
  private skillPicker = document.getElementById('skill-picker')!;
  private skillCards = document.getElementById('skill-cards')!;
  private scoreboardList = document.getElementById('hud-scoreboard')!;
  private hudFeed = document.getElementById('hud-feed')!;
  private hudMeDot = document.getElementById('hud-me-dot')!;
  private hudMeSeat = document.getElementById('hud-me-seat')!;
  private hudMeLevel = document.getElementById('hud-me-level')!;
  private hudComboChip = document.getElementById('hud-combo-chip')!;
  private hudMyScore = document.getElementById('hud-my-score')!;
  private hudAccuracy = document.getElementById('hud-accuracy')!;
  private libidoValue = document.getElementById('libido-value')!;
  private libidoFill = document.getElementById('libido-fill')!;
  private powerWidget = document.getElementById('power-widget')!;
  private powerKeyBadge = document.getElementById('power-key-badge')!;
  private powerNameLabel = document.getElementById('power-name-label')!;
  private powerStatusLabel = document.getElementById('power-status-label')!;
  private crosshairEl = document.getElementById('crosshair')!;
  private hitmarkerEl = document.getElementById('hitmarker')!;
  private lockHint = document.getElementById('pointer-lock-hint')!;
  private lockHintText = document.getElementById('lock-hint-text')!;
  private mobileControls = document.getElementById('mobile-controls')!;
  private mobileAimHint = document.getElementById('mobile-aim-hint')!;
  private mobileFireBtn = document.getElementById('mobile-fire-btn')!;

  private resultsCupBadge = document.getElementById('results-cup-badge')!;
  private resultsPodium = document.getElementById('results-podium')!;
  private resultsAwards = document.getElementById('results-awards')!;
  private resultsList = document.getElementById('results-list')!;
  private voteRematchBtn = document.getElementById('vote-rematch-btn') as HTMLButtonElement;
  private restartBtn = document.getElementById('restart-game-btn') as HTMLButtonElement;

  private lastLobbyKey = '';
  private lastRulesKey = '';
  private lastPowersKey = '';
  private lastScoreboardKey = '';
  private lastResultsKey = '';
  private lastSkillsKey = '';
  private lastTeacherState: TeacherState | null = null;
  private penaltyTimer: number | null = null;
  private isTouchMode = false;
  private aimHintShown = false;
  private teacherHitFlashUntil = 0;
  private eventFlashUntil = 0;

  private onChooseSkill: ((skillId: SkillId) => void) | null = null;
  private onVoteRules: ((rules: Partial<RoomRules>) => void) | null = null;
  private onSelectPower: ((powerId: ActivePowerId) => void) | null = null;

  setHandlers(handlers: {
    onChooseSkill: (skillId: SkillId) => void;
    onVoteRules: (rules: Partial<RoomRules>) => void;
    onSelectPower: (powerId: ActivePowerId) => void;
  }): void {
    this.onChooseSkill = handlers.onChooseSkill;
    this.onVoteRules = handlers.onVoteRules;
    this.onSelectPower = handlers.onSelectPower;
  }

  setPing(ms: number): void {
    this.hudPingEl.textContent = `${ms} ms`;
    this.hudPingEl.style.color = ms < 70 ? '#4ade80' : ms < 150 ? '#fbbf24' : '#f87171';
  }

  setReconnecting(reconnecting: boolean): void {
    this.reconnectBanner.classList.toggle('hidden', !reconnecting);
  }

  setKeyLabels(fireLabel: string, powerLabel: string): void {
    this.powerKeyBadge.textContent = `[${powerLabel}]`;
    this.lockHintText.textContent = `Clique pour viser · Tirer (Clic/${fireLabel}) · Pouvoir (${powerLabel})`;
  }

  showMainMenu(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    this.menuOverlay.classList.remove('hidden');
    this.lobbyOverlay.classList.add('hidden');
    this.hudOverlay.classList.add('hidden');
    this.resultsOverlay.classList.add('hidden');
    this.directorIntroOverlay.classList.add('hidden');
    this.screenSplatLayer.innerHTML = '';
    this.hudFeed.innerHTML = '';
    this.lastLobbyKey = '';
    this.lastRulesKey = '';
    this.lastPowersKey = '';
    this.lastScoreboardKey = '';
    this.lastResultsKey = '';
    this.lastSkillsKey = '';
    this.lastTeacherState = null;
    this.teacherHitFlashUntil = 0;
    this.eventFlashUntil = 0;
  }

  setTouchMode(touch: boolean): void {
    this.isTouchMode = touch;
    if (touch) {
      this.lockHint.classList.add('hidden');
    }
    this.mobileControls.classList.toggle('hidden', !touch);
  }

  setMobileFirePressed(pressed: boolean): void {
    this.mobileFireBtn.classList.toggle('pressing', pressed);
    this.setFiringVisual(pressed);
  }

  flashTeacherHit(playerName: string, wokeUp: boolean): void {
    this.teacherHitFlashUntil = performance.now() + 2000;
    this.teacherBanner.className = 'teacher-banner state-looking';
    this.teacherStateText.textContent = wokeUp
      ? `SPLASH ! ${playerName} a réveillé le prof !`
      : `SPLASH ! ${playerName} arrose le prof !`;
  }

  flashEventNotice(message: string, isDanger = false, durationMs = 3000): void {
    this.eventFlashUntil = performance.now() + durationMs;
    this.eventBanner.className = isDanger ? 'event-banner danger' : 'event-banner';
    this.eventBanner.textContent = message;
    this.eventBanner.classList.remove('hidden');
  }

  pushScoreFeed(delta: number, label: string, kind: ScoreFeedKind): void {
    const item = document.createElement('div');
    item.className = `feed-item ${kind}`;
    const sign = delta > 0 ? `+${delta} ` : delta < 0 ? `${delta} ` : '';
    item.textContent = `${sign}${label}`;
    this.hudFeed.prepend(item);
    while (this.hudFeed.children.length > 4) {
      this.hudFeed.lastElementChild?.remove();
    }
    window.setTimeout(() => item.remove(), 2600);
  }

  clearScreenSplats(): void {
    this.screenSplatLayer.innerHTML = '';
  }

  showScreenSplat(durationMs: number): void {
    const el = document.createElement('div');
    el.className = 'screen-splat';
    const xPct = 24 + Math.random() * 52;
    const yPct = 22 + Math.random() * 52;
    const rot = Math.round((Math.random() - 0.5) * 70);
    el.style.left = `${xPct}%`;
    el.style.top = `${yPct}%`;
    el.style.setProperty('--splat-rot', `${rot}deg`);
    el.innerHTML = `
      <svg viewBox="0 0 220 220" width="100%" height="100%">
        <path d="M110 26c18 0 28 18 42 15 16-3 34 10 28 28-5 15 18 27 14 44-4 16-24 19-28 35-4 17 10 38-8 46-16 7-26-14-42-12-18 2-26 24-44 18-17-6-8-29-20-40-13-12-33-10-32-28 1-16 19-22 19-39 0-17-16-32-4-44 12-12 31-2 45-12 13-10 14-15 30-15z" fill="#ffffff" fill-opacity="0.95"/>
        <circle cx="42" cy="48" r="14" fill="#ffffff" fill-opacity="0.92"/>
        <circle cx="182" cy="60" r="11" fill="#ffffff" fill-opacity="0.92"/>
        <circle cx="176" cy="176" r="15" fill="#ffffff" fill-opacity="0.9"/>
        <circle cx="52" cy="178" r="10" fill="#ffffff" fill-opacity="0.9"/>
        <rect x="86" y="155" width="10" height="46" rx="5" fill="#ffffff" fill-opacity="0.9"/>
        <rect x="128" y="160" width="12" height="52" rx="6" fill="#ffffff" fill-opacity="0.9"/>
      </svg>
    `;
    this.screenSplatLayer.appendChild(el);

    window.setTimeout(() => {
      el.style.transition = 'opacity 550ms ease, transform 550ms ease';
      el.style.opacity = '0';
      el.style.transform = `translate(-50%, -42%) scale(1.04) rotate(${rot}deg)`;
      window.setTimeout(() => el.remove(), 580);
    }, Math.max(400, durationMs - 550));
  }

  showError(message: string): void {
    this.errorBox.textContent = message;
    this.errorBox.classList.remove('hidden');
  }

  clearError(): void {
    this.errorBox.textContent = '';
    this.errorBox.classList.add('hidden');
  }

  setPointerLocked(locked: boolean): void {
    if (this.isTouchMode) {
      this.lockHint.classList.add('hidden');
      return;
    }
    this.lockHint.classList.toggle('hidden', locked);
  }

  setFiringVisual(firing: boolean): void {
    this.crosshairEl.classList.toggle('firing', firing);
  }

  triggerHitmarker(variant: 'normal' | 'perfect' | 'pvp' = 'normal'): void {
    this.hitmarkerEl.classList.remove('pop', 'perfect', 'pvp');
    if (variant !== 'normal') {
      this.hitmarkerEl.classList.add(variant);
    }
    void this.hitmarkerEl.getBoundingClientRect();
    this.hitmarkerEl.classList.add('pop');
  }

  flashPenalty(): void {
    this.penaltyBanner.classList.remove('hidden');
    if (this.penaltyTimer !== null) {
      window.clearTimeout(this.penaltyTimer);
    }
    this.penaltyTimer = window.setTimeout(() => {
      this.penaltyBanner.classList.add('hidden');
      this.penaltyTimer = null;
    }, 2400);
  }

  renderSnapshot(
    snapshot: RoomSnapshot,
    localPlayerId: string,
    onTeacherWarning?: () => void
  ): void {
    const me = snapshot.players.find((p) => p.id === localPlayerId);
    const isHost = Boolean(me?.isHost);

    if (snapshot.phase === 'LOBBY') {
      this.menuOverlay.classList.add('hidden');
      this.lobbyOverlay.classList.remove('hidden');
      this.hudOverlay.classList.add('hidden');
      this.resultsOverlay.classList.add('hidden');
      this.directorIntroOverlay.classList.add('hidden');
      this.screenSplatLayer.innerHTML = '';
      this.hudFeed.innerHTML = '';
      this.lastResultsKey = '';
      this.lastTeacherState = null;

      this.lobbyCode.textContent = snapshot.code;
      this.lobbyCount.textContent = `${snapshot.players.length} / ${MAX_PLAYERS} élèves`;
      this.toggleSpectatorBtn.textContent = `Mode Spectateur : ${me?.isSpectator ? 'Oui' : 'Non'}`;
      this.startBtn.classList.toggle('hidden', !isHost);
      this.lobbyWaitMsg.classList.toggle('hidden', isHost);

      const lobbyKey = snapshot.players
        .map((p) => `${p.seatIndex}:${p.id}:${p.name}:${p.isHost}:${p.isSpectator}:${p.cosmetics.title}`)
        .join('|');
      if (lobbyKey !== this.lastLobbyKey) {
        this.lastLobbyKey = lobbyKey;
        this.renderLobbySeats(snapshot, localPlayerId);
      }

      const rulesKey = JSON.stringify(snapshot.rules);
      if (rulesKey !== this.lastRulesKey) {
        this.lastRulesKey = rulesKey;
        this.renderRulesPanel(snapshot.rules);
      }

      const powersKey = me?.activePower ?? 'focused_jet';
      if (powersKey !== this.lastPowersKey) {
        this.lastPowersKey = powersKey;
        this.renderPowersPanel(powersKey);
      }
      return;
    }

    if (snapshot.phase === 'PLAYING') {
      this.menuOverlay.classList.add('hidden');
      this.lobbyOverlay.classList.add('hidden');
      this.hudOverlay.classList.remove('hidden');
      this.resultsOverlay.classList.add('hidden');
      this.lastResultsKey = '';

      this.mobileControls.classList.toggle('hidden', !this.isTouchMode);
      if (this.isTouchMode) {
        this.lockHint.classList.add('hidden');
        if (!this.aimHintShown) {
          this.aimHintShown = true;
          this.mobileAimHint.classList.remove('hidden');
          window.setTimeout(() => {
            this.mobileAimHint.classList.add('hidden');
          }, 4000);
        }
      }

      this.timerEl.textContent = `${snapshot.timeRemainingSec}s`;
      this.timerEl.classList.toggle('low', snapshot.timeRemainingSec <= 15);
      this.roundChipEl.textContent = `Manche ${snapshot.roundNumber}`;
      this.hudRoomCode.textContent = snapshot.code;

      // Objective card
      const obj = snapshot.objective;
      this.objTitleEl.textContent = obj.title;
      this.objProgressLabel.textContent =
        obj.timeLeftSec !== undefined ? `${obj.timeLeftSec}s` : `${obj.progress} / ${obj.goal}`;
      const objPct = Math.max(0, Math.min(100, (obj.progress / Math.max(1, obj.goal)) * 100));
      this.objFillEl.style.width = `${objPct}%`;

      const pct = Math.round(snapshot.cupFillRatio * 100);
      this.cupBarFill.style.height = `${pct}%`;
      this.cupPercentEl.textContent = `${pct}%`;

      if (me) {
        this.spectatorBanner.classList.toggle('hidden', !me.isSpectator);
        const hex = this.seatColorCss(me.seatIndex, me.cosmetics.sleeveColor);
        this.hudMeDot.style.background = hex;
        this.hudMeDot.style.color = hex;
        this.hudMeSeat.textContent = me.isSpectator ? 'Spectateur' : `Place #${me.seatIndex + 1}`;
        this.hudMeLevel.textContent = `Niv. ${me.level}`;
        this.hudComboChip.textContent = `x${me.multiplier.toFixed(1)}`;
        this.hudMyScore.textContent = String(me.score);
        this.hudAccuracy.textContent = `${me.accuracyPct}%`;
        this.crosshairEl.classList.toggle('locked', me.isLockedOut || me.isExhausted);

        const libPct = Math.max(0, Math.min(100, (me.libido / Math.max(1, me.maxLibido)) * 100));
        this.libidoFill.style.width = `${libPct}%`;
        this.libidoFill.classList.toggle('exhausted', me.isExhausted);
        this.libidoValue.textContent = me.isExhausted ? 'À SEC !' : `${me.libido} / ${me.maxLibido}`;

        const pwrDef = POWER_CATALOG[me.activePower];
        this.powerNameLabel.textContent = pwrDef.name;
        this.powerWidget.classList.toggle('active', me.powerActiveMs > 0);
        this.powerWidget.classList.toggle('cooldown', me.powerActiveMs === 0 && me.powerCooldownMs > 0);
        if (me.powerActiveMs > 0) {
          this.powerStatusLabel.textContent = `ACTIF ${(me.powerActiveMs / 1000).toFixed(1)}s`;
        } else if (me.powerCooldownMs > 0) {
          this.powerStatusLabel.textContent = `${Math.ceil(me.powerCooldownMs / 1000)}s`;
        } else {
          this.powerStatusLabel.textContent = 'PRÊT';
        }

        const skillsKey = me.offeredSkills.join(',');
        if (skillsKey !== this.lastSkillsKey) {
          this.lastSkillsKey = skillsKey;
          this.renderSkills(me.offeredSkills);
        }
      }

      const isDirectorIntro =
        snapshot.activeEvent?.type === 'director' && snapshot.activeEvent.phase === 'INTRO';
      this.directorIntroOverlay.classList.toggle('hidden', !isDirectorIntro);

      // Event & Co-op bars
      const nowPerf = performance.now();
      if (snapshot.activeEvent?.type === 'pigeon') {
        const hitMe = me ? snapshot.activeEvent.hitPlayerIds.includes(me.id) : false;
        if (nowPerf >= this.eventFlashUntil) {
          this.eventBanner.className = hitMe ? 'event-banner' : 'event-banner danger';
          this.eventBanner.textContent = hitMe
            ? `Pigeon touché ✓ — Sauvé !`
            : snapshot.activeEvent.phase === 'DRINKING'
              ? 'PIGEON BOIT LE VERRE ! Tire-lui dessus !'
              : 'PIGEON EN CLASSE — Tirez ensemble !';
          this.eventBanner.classList.remove('hidden');
        }
        this.coopBar.classList.remove('hidden');
        this.coopLabel.textContent = `Pigeon ${snapshot.activeEvent.hp}/${snapshot.activeEvent.maxHp}`;
        this.coopFill.style.width = `${Math.round((snapshot.activeEvent.hp / Math.max(1, snapshot.activeEvent.maxHp)) * 100)}%`;
      } else if (snapshot.activeEvent?.type === 'director' && snapshot.activeEvent.phase === 'RUNNING') {
        if (nowPerf >= this.eventFlashUntil) {
          this.eventBanner.className = 'event-banner danger';
          this.eventBanner.textContent = `DIRECTRICE ALEX : +4 pts/goutte (${Math.ceil(snapshot.activeEvent.remainingMs / 1000)}s)`;
          this.eventBanner.classList.remove('hidden');
        }
        this.coopBar.classList.remove('hidden');
        const ev = snapshot.activeEvent;
        this.coopLabel.textContent = `Coop Jackpot ${ev.jackpotHits}/${ev.jackpotGoal}`;
        this.coopFill.style.width = `${Math.min(100, Math.round((ev.jackpotHits / Math.max(1, ev.jackpotGoal)) * 100))}%`;
      } else if (snapshot.activeEvent?.type === 'creeper') {
        if (nowPerf >= this.eventFlashUntil) {
          this.eventBanner.className = 'event-banner danger';
          this.eventBanner.textContent =
            snapshot.activeEvent.phase === 'FUSE'
              ? 'CREEPER VA EXPLOSER ! Tirez vite !'
              : 'CREEPER APPROCHE — Désamorcez-le ensemble !';
          this.eventBanner.classList.remove('hidden');
        }
        this.coopBar.classList.remove('hidden');
        const ev = snapshot.activeEvent;
        this.coopLabel.textContent = `Désamorçage ${ev.defuseHits}/${ev.defuseGoal}`;
        this.coopFill.style.width = `${Math.min(100, Math.round((ev.defuseHits / Math.max(1, ev.defuseGoal)) * 100))}%`;
      } else {
        if (nowPerf >= this.eventFlashUntil) {
          this.eventBanner.classList.add('hidden');
        }
        this.coopBar.classList.add('hidden');
      }

      const flashActive = nowPerf < this.teacherHitFlashUntil;
      const flashJustExpired = !flashActive && this.teacherHitFlashUntil !== 0;

      if (this.lastTeacherState !== snapshot.teacherState || snapshot.teacherAction !== 'NONE' || flashJustExpired) {
        if (
          snapshot.teacherState === 'WARNING' &&
          this.lastTeacherState !== null &&
          this.lastTeacherState !== 'WARNING'
        ) {
          onTeacherWarning?.();
        }
        this.lastTeacherState = snapshot.teacherState;
        this.dangerVignette.className =
          snapshot.teacherAction === 'NONE'
            ? `danger-vignette ${snapshot.teacherState.toLowerCase()}`
            : 'danger-vignette';

        if (!flashActive) {
          this.teacherHitFlashUntil = 0;
          if (snapshot.teacherAction === 'DRINK_FULL') {
            this.teacherBanner.className = 'teacher-banner state-warning';
            this.teacherStateText.textContent = `GLOUPS ! Verre plein → Manche ${snapshot.roundNumber} !`;
          } else if (snapshot.teacherAction === 'DRINK_SIP') {
            this.teacherBanner.className = 'teacher-banner state-warning';
            this.teacherStateText.textContent = 'Le prof boit une gorgée ! (-18% pts)';
          } else {
            this.teacherBanner.className = `teacher-banner state-${snapshot.teacherState.toLowerCase()}`;
            if (snapshot.teacherState === 'WRITING') {
              this.teacherStateText.textContent = 'Prof : écrit au tableau — TIREZ !';
            } else if (snapshot.teacherState === 'WARNING') {
              this.teacherStateText.textContent = 'ATTENTION ! Le prof pose la craie...';
            } else {
              this.teacherStateText.textContent = 'STOP ! Le prof regarde la classe !';
            }
          }
        }
      }

      const sorted = [...snapshot.players].sort((a, b) => b.score - a.score);
      const sbKey = sorted.slice(0, 6).map((p) => `${p.id}:${p.score}:${p.combo}:${p.name}`).join('|');
      if (sbKey !== this.lastScoreboardKey) {
        this.lastScoreboardKey = sbKey;
        this.scoreboardList.innerHTML = sorted
          .slice(0, 6)
          .map((p, idx) => {
            const hex = this.seatColorCss(p.seatIndex, p.cosmetics.sleeveColor);
            return `<li class="${p.id === localPlayerId ? 'me' : ''}">
              <span class="sb-left">
                <span class="seat-dot" style="width:8px;height:8px;background:${hex};color:${hex}"></span>
                <span class="sb-name">${idx + 1}. ${this.escapeHtml(p.name)}</span>
              </span>
              <strong class="tabular">${p.score}</strong>
            </li>`;
          })
          .join('');
      }
      return;
    }

    // FINISHED
    this.menuOverlay.classList.add('hidden');
    this.lobbyOverlay.classList.add('hidden');
    this.hudOverlay.classList.add('hidden');
    this.resultsOverlay.classList.remove('hidden');
    this.directorIntroOverlay.classList.add('hidden');
    this.lastTeacherState = null;

    if (document.pointerLockElement) {
      document.exitPointerLock();
    }

    const cupPct = Math.round(snapshot.cupFillRatio * 100);
    this.resultsCupBadge.textContent = `Manche ${snapshot.roundNumber} · Verre ${cupPct}%`;
    this.restartBtn.classList.toggle('hidden', !isHost);
    const voted = snapshot.rematchVoterIds.includes(localPlayerId);
    this.voteRematchBtn.textContent = voted
      ? `Revanche votée (${snapshot.rematchVoterIds.length}/${snapshot.rematchRequired})`
      : `Voter la revanche (${snapshot.rematchVoterIds.length}/${snapshot.rematchRequired})`;
    this.voteRematchBtn.disabled = voted;

    const sorted = [...snapshot.players].sort((a, b) => b.score - a.score);
    const resKey =
      `${snapshot.roundNumber}|${cupPct}|${snapshot.awards.length}|` +
      sorted.map((p) => `${p.id}:${p.score}:${p.accuracyPct}:${p.name}`).join('|');
    if (resKey !== this.lastResultsKey) {
      this.lastResultsKey = resKey;
      this.renderPodium(sorted, snapshot, localPlayerId);
    }
  }

  private renderRulesPanel(rules: RoomRules): void {
    const durBtns = ([60, 90, 120, 180] as const)
      .map(
        (d) =>
          `<button class="vote-pill ${rules.durationSec === d ? 'active' : ''}" type="button" data-rule="durationSec" data-val="${d}">${d}s</button>`
      )
      .join('');
    const freqBtns = (
      [
        ['calm', 'Calme'],
        ['normal', 'Normal'],
        ['chaos', 'Chaos'],
      ] as const
    )
      .map(
        ([k, lbl]) =>
          `<button class="vote-pill ${rules.eventFrequency === k ? 'active' : ''}" type="button" data-rule="eventFrequency" data-val="${k}">${lbl}</button>`
      )
      .join('');
    const pvpBtns = [
      [true, 'Activé'],
      [false, 'Désactivé'],
    ]
      .map(
        ([v, lbl]) =>
          `<button class="vote-pill ${rules.pvpEnabled === v ? 'active' : ''}" type="button" data-rule="pvpEnabled" data-val="${v}">${lbl}</button>`
      )
      .join('');
    const roundBtns = (
      [
        [0, 'Illimité'],
        [3, '3 manches'],
        [5, '5 manches'],
      ] as const
    )
      .map(
        ([v, lbl]) =>
          `<button class="vote-pill ${rules.targetRounds === v ? 'active' : ''}" type="button" data-rule="targetRounds" data-val="${v}">${lbl}</button>`
      )
      .join('');

    this.lobbyRulesPanel.innerHTML = `
      <div class="rule-vote-row"><span>Durée</span><div class="pill-group">${durBtns}</div></div>
      <div class="rule-vote-row"><span>Évènements</span><div class="pill-group">${freqBtns}</div></div>
      <div class="rule-vote-row"><span>PvP Taches</span><div class="pill-group">${pvpBtns}</div></div>
      <div class="rule-vote-row"><span>Objectif Manches</span><div class="pill-group">${roundBtns}</div></div>
    `;

    this.lobbyRulesPanel.querySelectorAll<HTMLButtonElement>('.vote-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.rule as keyof RoomRules;
        const raw = btn.dataset.val!;
        const patch: Partial<RoomRules> = {};
        if (key === 'durationSec') patch.durationSec = Number(raw) as RoomRules['durationSec'];
        if (key === 'eventFrequency') patch.eventFrequency = raw as RoomRules['eventFrequency'];
        if (key === 'pvpEnabled') patch.pvpEnabled = raw === 'true';
        if (key === 'targetRounds') patch.targetRounds = Number(raw) as RoomRules['targetRounds'];
        this.onVoteRules?.(patch);
      });
    });
  }

  private renderPowersPanel(selected: ActivePowerId): void {
    this.lobbyPowersPanel.innerHTML = ALL_POWERS.map(
      (p) =>
        `<button class="power-choice ${p.id === selected ? 'active' : ''}" type="button" data-power="${p.id}" style="--pwr-accent:${p.accent}">
          <div>
            <strong>${this.escapeHtml(p.name)}</strong>
            <div style="font-size:0.7rem;color:var(--text-muted)">${this.escapeHtml(p.desc)}</div>
          </div>
          <span class="tabular" style="font-size:0.7rem;color:${p.accent}">${Math.round(p.cooldownMs / 1000)}s CD</span>
        </button>`
    ).join('');

    this.lobbyPowersPanel.querySelectorAll<HTMLButtonElement>('.power-choice').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.power as ActivePowerId | undefined;
        if (id) this.onSelectPower?.(id);
      });
    });
  }

  private renderSkills(skills: SkillId[]): void {
    if (skills.length === 0) {
      this.skillPicker.classList.add('hidden');
      this.skillCards.innerHTML = '';
      return;
    }

    this.skillPicker.classList.remove('hidden');
    this.skillCards.innerHTML = skills
      .map((id, idx) => {
        const def = SKILL_CATALOG[id];
        return `<button class="skill-card" type="button" data-skill="${id}" style="--skill-accent:${def.accent}">
          <span class="skill-hotkey">[${idx + 1}]</span>
          <div>
            <div class="skill-name">${this.escapeHtml(def.name)}</div>
            <div class="skill-desc">${this.escapeHtml(def.desc)}</div>
          </div>
        </button>`;
      })
      .join('');

    this.skillCards.querySelectorAll<HTMLButtonElement>('.skill-card').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const skillId = btn.dataset.skill as SkillId | undefined;
        if (skillId) this.onChooseSkill?.(skillId);
      });
    });
  }

  private renderLobbySeats(snapshot: RoomSnapshot, localPlayerId: string): void {
    const bySeat = new Map(snapshot.players.map((p) => [p.seatIndex, p]));
    const html: string[] = [];

    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = bySeat.get(i);
      const hex = this.seatColorCss(i, p?.cosmetics.sleeveColor);
      if (p) {
        const isMe = p.id === localPlayerId;
        const titleLabel = PLAYER_TITLES[p.cosmetics.title]?.label ?? 'Élève';
        html.push(
          `<div class="seat-slot ${isMe ? 'me' : ''}">
            <span class="seat-dot" style="background:${hex};color:${hex}"></span>
            <div class="seat-info">
              <span class="seat-name">${this.escapeHtml(p.name)}</span>
              <span class="seat-meta">${this.escapeHtml(titleLabel)}${p.isSpectator ? ' · Spec' : ''}${isMe ? ' · Toi' : ''}</span>
            </div>
            ${p.isHost ? '<span class="host-tag">Hôte</span>' : ''}
          </div>`
        );
      } else {
        html.push(
          `<div class="seat-slot empty">
            <span class="seat-dot" style="background:rgba(148,163,184,0.25);box-shadow:none"></span>
            <div class="seat-info">
              <span class="seat-name">Place #${i + 1}</span>
              <span class="seat-meta">Libre</span>
            </div>
          </div>`
        );
      }
    }

    this.lobbySeatsGrid.innerHTML = html.join('');
  }

  private renderPodium(
    sorted: RoomSnapshot['players'],
    snapshot: RoomSnapshot,
    localPlayerId: string
  ): void {
    const order = [1, 0, 2];
    this.resultsPodium.innerHTML = order
      .map((rankIdx) => {
        const p = sorted[rankIdx];
        if (!p) {
          return `<div class="podium-step" style="opacity:0.35">
            <span class="podium-rank">#${rankIdx + 1}</span>
            <span class="podium-name">—</span>
            <span class="podium-score">0</span>
          </div>`;
        }
        const hex = this.seatColorCss(p.seatIndex, p.cosmetics.sleeveColor);
        const titleLbl = PLAYER_TITLES[p.cosmetics.title]?.label ?? '';
        return `<div class="podium-step rank-${rankIdx + 1}">
          <span class="seat-dot" style="background:${hex};color:${hex};margin-bottom:6px"></span>
          <span class="podium-rank">#${rankIdx + 1}</span>
          <span class="podium-name">${this.escapeHtml(p.name)}${p.id === localPlayerId ? ' (Toi)' : ''}</span>
          <span style="font-size:0.68rem;color:var(--text-muted)">${this.escapeHtml(titleLbl)}</span>
          <span class="podium-score tabular">${p.score} pts · ${p.accuracyPct}%</span>
        </div>`;
      })
      .join('');

    this.resultsAwards.innerHTML = snapshot.awards
      .map(
        (a) => `<div class="award-card">
          <div class="award-title">${this.escapeHtml(a.title)}</div>
          <div class="award-name">${this.escapeHtml(a.playerName)}</div>
          <div class="award-val tabular">${this.escapeHtml(a.valueLabel)}</div>
        </div>`
      )
      .join('');

    this.resultsList.innerHTML = sorted
      .slice(3)
      .map(
        (p, idx) =>
          `<li class="${p.id === localPlayerId ? 'me' : ''}">
            <span>${idx + 4}. ${this.escapeHtml(p.name)}</span>
            <strong class="tabular">${p.score} pts (${p.accuracyPct}%)</strong>
          </li>`
      )
      .join('');
  }

  private seatColorCss(seatIndex: number, customHex?: number | null): string {
    const color = customHex ?? STUDENT_COLORS[seatIndex % STUDENT_COLORS.length];
    return `#${color.toString(16).padStart(6, '0')}`;
  }

  private escapeHtml(str: string): string {
    return str.replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c)
    );
  }
}
