export interface AccessibilitySettings {
  sensitivity: number; // 0.5..2.0
  invertY: boolean;
  fov: number; // 55..90
  showTrajectory: boolean;
  reducedEffects: boolean;
  sfxVolume: number; // 0..1
  musicVolume: number; // 0..1
  fireKey: string; // KeyboardEvent.code
  powerKey: string; // KeyboardEvent.code
}

const STORAGE_KEY = 'spcup_settings_v2';

export const DEFAULT_SETTINGS: AccessibilitySettings = {
  sensitivity: 1.0,
  invertY: false,
  fov: 65,
  showTrajectory: true,
  reducedEffects: false,
  sfxVolume: 0.85,
  musicVolume: 0.25,
  fireKey: 'Space',
  powerKey: 'KeyE',
};

export class SettingsStore {
  private state: AccessibilitySettings;
  private listeners = new Set<(s: AccessibilitySettings) => void>();

  constructor() {
    this.state = this.load();
  }

  private load(): AccessibilitySettings {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AccessibilitySettings>;
        return { ...DEFAULT_SETTINGS, ...parsed };
      }
      // Migrate legacy sensitivity/sfx keys if present
      const legacySens = Number(localStorage.getItem('spcup_sens') || '1.0');
      const legacySfx = localStorage.getItem('spcup_sfx');
      return {
        ...DEFAULT_SETTINGS,
        sensitivity: !Number.isNaN(legacySens) ? Math.max(0.5, Math.min(2.0, legacySens)) : 1.0,
        sfxVolume: legacySfx === 'false' ? 0 : DEFAULT_SETTINGS.sfxVolume,
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  get(): AccessibilitySettings {
    return this.state;
  }

  update(patch: Partial<AccessibilitySettings>): void {
    this.state = { ...this.state, ...patch };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    } catch {
      // ignore storage quota errors
    }
    for (const cb of this.listeners) {
      cb(this.state);
    }
  }

  onChange(cb: (s: AccessibilitySettings) => void): void {
    this.listeners.add(cb);
  }
}

export function formatKeyCode(code: string): string {
  if (code === 'Space') return 'Espace';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}
