import { MAX_PLAYERS, type TeacherState } from '@shared/constants';
import type { RoomSnapshot } from '@shared/protocol';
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
  private lobbyWaitMsg = document.getElementById('lobby-wait-msg')!;
  private startBtn = document.getElementById('start-game-btn') as HTMLButtonElement;

  private dangerVignette = document.getElementById('danger-vignette')!;
  private timerEl = document.getElementById('hud-timer')!;
  private hudRoomCode = document.getElementById('hud-room-code')!;
  private cupBarFill = document.getElementById('cup-bar-fill')!;
  private cupPercentEl = document.getElementById('cup-percent')!;
  private teacherBanner = document.getElementById('teacher-banner')!;
  private teacherStateText = document.getElementById('teacher-state-text')!;
  private penaltyBanner = document.getElementById('penalty-banner')!;
  private scoreboardList = document.getElementById('hud-scoreboard')!;
  private hudMeDot = document.getElementById('hud-me-dot')!;
  private hudMeSeat = document.getElementById('hud-me-seat')!;
  private hudMyScore = document.getElementById('hud-my-score')!;
  private crosshairEl = document.getElementById('crosshair')!;
  private hitmarkerEl = document.getElementById('hitmarker')!;
  private lockHint = document.getElementById('pointer-lock-hint')!;
  private mobileControls = document.getElementById('mobile-controls')!;
  private mobileAimHint = document.getElementById('mobile-aim-hint')!;
  private mobileFireBtn = document.getElementById('mobile-fire-btn')!;

  private resultsCupBadge = document.getElementById('results-cup-badge')!;
  private resultsPodium = document.getElementById('results-podium')!;
  private resultsList = document.getElementById('results-list')!;
  private resultsWaitMsg = document.getElementById('results-wait-msg')!;
  private restartBtn = document.getElementById('restart-game-btn') as HTMLButtonElement;

  private lastLobbyKey = '';
  private lastScoreboardKey = '';
  private lastResultsKey = '';
  private lastTeacherState: TeacherState | null = null;
  private penaltyTimer: number | null = null;
  private isTouchMode = false;
  private aimHintShown = false;
  private teacherHitFlashUntil = 0;

  showMainMenu(): void {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    this.menuOverlay.classList.remove('hidden');
    this.lobbyOverlay.classList.add('hidden');
    this.hudOverlay.classList.add('hidden');
    this.resultsOverlay.classList.add('hidden');
    this.lastLobbyKey = '';
    this.lastScoreboardKey = '';
    this.lastResultsKey = '';
    this.lastTeacherState = null;
    this.teacherHitFlashUntil = 0;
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

  triggerHitmarker(): void {
    this.hitmarkerEl.classList.remove('pop');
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
      this.lastResultsKey = '';
      this.lastTeacherState = null;

      this.lobbyCode.textContent = snapshot.code;
      this.lobbyCount.textContent = `${snapshot.players.length} / ${MAX_PLAYERS} élèves`;
      this.startBtn.classList.toggle('hidden', !isHost);
      this.lobbyWaitMsg.classList.toggle('hidden', isHost);

      const lobbyKey = snapshot.players
        .map((p) => `${p.seatIndex}:${p.id}:${p.name}:${p.isHost}`)
        .join('|');
      if (lobbyKey !== this.lastLobbyKey) {
        this.lastLobbyKey = lobbyKey;
        this.renderLobbySeats(snapshot, localPlayerId);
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
      this.hudRoomCode.textContent = snapshot.code;

      const pct = Math.round(snapshot.cupFillRatio * 100);
      this.cupBarFill.style.height = `${pct}%`;
      this.cupPercentEl.textContent = `${pct}%`;

      if (me) {
        const hex = this.seatColorCss(me.seatIndex);
        this.hudMeDot.style.background = hex;
        this.hudMeDot.style.color = hex;
        this.hudMeSeat.textContent = `Place #${me.seatIndex + 1}`;
        this.hudMyScore.textContent = String(me.score);
        this.crosshairEl.classList.toggle('locked', me.isLockedOut);
      }

      const nowPerf = performance.now();
      const flashActive = nowPerf < this.teacherHitFlashUntil;
      const flashJustExpired = !flashActive && this.teacherHitFlashUntil !== 0;

      if (this.lastTeacherState !== snapshot.teacherState || flashJustExpired) {
        if (snapshot.teacherState === 'WARNING' && this.lastTeacherState !== null && this.lastTeacherState !== 'WARNING') {
          onTeacherWarning?.();
        }
        this.lastTeacherState = snapshot.teacherState;
        this.dangerVignette.className = `danger-vignette ${snapshot.teacherState.toLowerCase()}`;

        if (!flashActive) {
          this.teacherHitFlashUntil = 0;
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

      const sorted = [...snapshot.players].sort((a, b) => b.score - a.score);
      const sbKey = sorted.slice(0, 6).map((p) => `${p.id}:${p.score}:${p.name}`).join('|');
      if (sbKey !== this.lastScoreboardKey) {
        this.lastScoreboardKey = sbKey;
        this.scoreboardList.innerHTML = sorted
          .slice(0, 6)
          .map((p, idx) => {
            const hex = this.seatColorCss(p.seatIndex);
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
    this.lastTeacherState = null;

    if (document.pointerLockElement) {
      document.exitPointerLock();
    }

    const cupPct = Math.round(snapshot.cupFillRatio * 100);
    this.resultsCupBadge.textContent = `Verre : ${cupPct}%`;
    this.restartBtn.classList.toggle('hidden', !isHost);
    this.resultsWaitMsg.classList.toggle('hidden', isHost);

    const sorted = [...snapshot.players].sort((a, b) => b.score - a.score);
    const resKey = `${cupPct}|` + sorted.map((p) => `${p.id}:${p.score}:${p.name}`).join('|');
    if (resKey !== this.lastResultsKey) {
      this.lastResultsKey = resKey;
      this.renderPodium(sorted, localPlayerId);
    }
  }

  private renderLobbySeats(snapshot: RoomSnapshot, localPlayerId: string): void {
    const bySeat = new Map(snapshot.players.map((p) => [p.seatIndex, p]));
    const html: string[] = [];

    for (let i = 0; i < MAX_PLAYERS; i++) {
      const p = bySeat.get(i);
      const hex = this.seatColorCss(i);
      if (p) {
        const isMe = p.id === localPlayerId;
        html.push(
          `<div class="seat-slot ${isMe ? 'me' : ''}">
            <span class="seat-dot" style="background:${hex};color:${hex}"></span>
            <div class="seat-info">
              <span class="seat-name">${this.escapeHtml(p.name)}</span>
              <span class="seat-meta">Place #${i + 1}${isMe ? ' · Toi' : ''}</span>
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
    localPlayerId: string
  ): void {
    const order = [1, 0, 2]; // 2nd, 1st (center elevated), 3rd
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
        const hex = this.seatColorCss(p.seatIndex);
        return `<div class="podium-step rank-${rankIdx + 1}">
          <span class="seat-dot" style="background:${hex};color:${hex};margin-bottom:6px"></span>
          <span class="podium-rank">#${rankIdx + 1}</span>
          <span class="podium-name">${this.escapeHtml(p.name)}${p.id === localPlayerId ? ' (Toi)' : ''}</span>
          <span class="podium-score tabular">${p.score} gouttes</span>
        </div>`;
      })
      .join('');

    this.resultsList.innerHTML = sorted
      .slice(3)
      .map(
        (p, idx) =>
          `<li class="${p.id === localPlayerId ? 'me' : ''}">
            <span>${idx + 4}. ${this.escapeHtml(p.name)}</span>
            <strong class="tabular">${p.score} gouttes</strong>
          </li>`
      )
      .join('');
  }

  private seatColorCss(seatIndex: number): string {
    const color = STUDENT_COLORS[seatIndex % STUDENT_COLORS.length];
    return `#${color.toString(16).padStart(6, '0')}`;
  }

  private escapeHtml(str: string): string {
    return str.replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c)
    );
  }
}
