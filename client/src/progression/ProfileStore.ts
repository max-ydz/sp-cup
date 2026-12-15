import {
  CUCUMBER_SKINS,
  DEFAULT_COSMETICS,
  PLAYER_TITLES,
  type CucumberSkinId,
  type PlayerCosmetics,
  type PlayerTitleId,
} from '@shared/skills';

export interface WeeklyChallenge {
  id: string;
  label: string;
  goal: number;
  progress: number;
  xpReward: number;
  claimed: boolean;
}

export interface PlayerProfileState {
  xp: number;
  gamesPlayed: number;
  wins: number;
  totalDroplets: number;
  bestScore: number;
  bestCombo: number;
  perfectShots: number;
  coopHits: number;
  selectedSkin: CucumberSkinId;
  selectedTitle: PlayerTitleId;
  customSleeveColor: number | null;
  weeklyKey: string;
  weeklyProgress: [number, number, number];
  weeklyClaimed: [boolean, boolean, boolean];
}

const STORAGE_KEY = 'spcup_profile_v1';

function getCurrentWeekKey(): string {
  const now = new Date();
  const oneJan = new Date(now.getFullYear(), 0, 1);
  const week = Math.ceil(((now.getTime() - oneJan.getTime()) / 86400000 + oneJan.getDay() + 1) / 7);
  return `${now.getFullYear()}-W${week}`;
}

export class ProfileStore {
  private state: PlayerProfileState;

  constructor() {
    this.state = this.load();
  }

  private load(): PlayerProfileState {
    const wk = getCurrentWeekKey();
    const base: PlayerProfileState = {
      xp: 0,
      gamesPlayed: 0,
      wins: 0,
      totalDroplets: 0,
      bestScore: 0,
      bestCombo: 0,
      perfectShots: 0,
      coopHits: 0,
      selectedSkin: DEFAULT_COSMETICS.skin,
      selectedTitle: DEFAULT_COSMETICS.title,
      customSleeveColor: null,
      weeklyKey: wk,
      weeklyProgress: [0, 0, 0],
      weeklyClaimed: [false, false, false],
    };

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw) as Partial<PlayerProfileState>;
      const merged = { ...base, ...parsed };
      if (merged.weeklyKey !== wk) {
        merged.weeklyKey = wk;
        merged.weeklyProgress = [0, 0, 0];
        merged.weeklyClaimed = [false, false, false];
      }
      return merged;
    } catch {
      return base;
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // ignore storage errors
    }
  }

  get(): PlayerProfileState {
    return this.state;
  }

  getLevel(): number {
    return Math.floor(Math.sqrt(this.state.xp / 80)) + 1;
  }

  getNextLevelProgress(): { current: number; needed: number; pct: number } {
    const lvl = this.getLevel();
    const floorXp = (lvl - 1) * (lvl - 1) * 80;
    const nextXp = lvl * lvl * 80;
    const current = Math.max(0, this.state.xp - floorXp);
    const needed = Math.max(1, nextXp - floorXp);
    return {
      current,
      needed,
      pct: Math.min(100, Math.round((current / needed) * 100)),
    };
  }

  getCosmetics(): PlayerCosmetics {
    const lvl = this.getLevel();
    const skinDef = CUCUMBER_SKINS[this.state.selectedSkin];
    const titleDef = PLAYER_TITLES[this.state.selectedTitle];
    return {
      skin: lvl >= skinDef.unlockLevel ? this.state.selectedSkin : 'classic',
      title: lvl >= titleDef.unlockLevel ? this.state.selectedTitle : 'rookie',
      sleeveColor: this.state.customSleeveColor,
    };
  }

  setCosmetics(patch: Partial<PlayerCosmetics>): void {
    const lvl = this.getLevel();
    if (patch.skin && lvl >= CUCUMBER_SKINS[patch.skin].unlockLevel) {
      this.state.selectedSkin = patch.skin;
    }
    if (patch.title && lvl >= PLAYER_TITLES[patch.title].unlockLevel) {
      this.state.selectedTitle = patch.title;
    }
    if (patch.sleeveColor !== undefined) {
      this.state.customSleeveColor = patch.sleeveColor;
    }
    this.save();
  }

  getWeeklyChallenges(): WeeklyChallenge[] {
    const defs = [
      { id: 'w1', label: 'Réussir 15 Tirs Parfaits au verre', goal: 15, xpReward: 180 },
      { id: 'w2', label: 'Marquer 250 gouttes cumulées', goal: 250, xpReward: 220 },
      { id: 'w3', label: 'Participer à 3 parties complètes', goal: 3, xpReward: 160 },
    ];
    return defs.map((d, i) => ({
      ...d,
      progress: Math.min(d.goal, this.state.weeklyProgress[i] ?? 0),
      claimed: Boolean(this.state.weeklyClaimed[i]),
    }));
  }

  recordPerfectShot(): void {
    this.state.perfectShots += 1;
    this.state.weeklyProgress[0] += 1;
    this.claimWeeklyIfReady(0, 15, 180);
    this.save();
  }

  recordCoopHit(): void {
    this.state.coopHits += 1;
    this.save();
  }

  recordMatchEnd(score: number, won: boolean, bestCombo: number): void {
    this.state.gamesPlayed += 1;
    if (won) this.state.wins += 1;
    this.state.totalDroplets += score;
    if (score > this.state.bestScore) this.state.bestScore = score;
    if (bestCombo > this.state.bestCombo) this.state.bestCombo = bestCombo;

    this.state.xp += 35 + Math.min(180, score) + (won ? 50 : 0);
    this.state.weeklyProgress[1] += score;
    this.state.weeklyProgress[2] += 1;
    this.claimWeeklyIfReady(1, 250, 220);
    this.claimWeeklyIfReady(2, 3, 160);
    this.save();
  }

  private claimWeeklyIfReady(idx: number, goal: number, reward: number): void {
    if (!this.state.weeklyClaimed[idx] && this.state.weeklyProgress[idx] >= goal) {
      this.state.weeklyClaimed[idx] = true;
      this.state.xp += reward;
    }
  }
}
