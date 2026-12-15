export type SkillId =
  | 'fire_rate'
  | 'pressure'
  | 'double_shot'
  | 'libido_max'
  | 'libido_regen'
  | 'sniper_shield';

export interface SkillDefinition {
  id: SkillId;
  name: string;
  desc: string;
  accent: string;
}

export const SKILL_CATALOG: Record<SkillId, SkillDefinition> = {
  fire_rate: {
    id: 'fire_rate',
    name: 'Cadence Turbo',
    desc: '+22% cadence de tir',
    accent: '#22c55e',
  },
  pressure: {
    id: 'pressure',
    name: 'Haute Pression',
    desc: '+10% vitesse du jet (portée accrue)',
    accent: '#38bdf8',
  },
  double_shot: {
    id: 'double_shot',
    name: 'Double Jet',
    desc: 'Projette 2 jets simultanés',
    accent: '#a855f7',
  },
  libido_max: {
    id: 'libido_max',
    name: 'Giga Libido',
    desc: '+30 Libido max & concombre élargi',
    accent: '#f43f5e',
  },
  libido_regen: {
    id: 'libido_regen',
    name: 'Recharge Express',
    desc: '+45% vitesse de récupération',
    accent: '#f59e0b',
  },
  sniper_shield: {
    id: 'sniper_shield',
    name: 'Imperméable',
    desc: '-50% durée tache PvP & -35% perte gorgées',
    accent: '#14b8a6',
  },
};

const ALL_SKILLS = Object.keys(SKILL_CATALOG) as SkillId[];

export function pickThreeRandomSkills(): SkillId[] {
  const pool = [...ALL_SKILLS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3);
}

// Active Powers
export type ActivePowerId =
  | 'focused_jet'
  | 'camo'
  | 'shield'
  | 'slow_mo'
  | 'magnet';

export interface ActivePowerDefinition {
  id: ActivePowerId;
  name: string;
  desc: string;
  durationMs: number;
  cooldownMs: number;
  accent: string;
}

export const POWER_CATALOG: Record<ActivePowerId, ActivePowerDefinition> = {
  focused_jet: {
    id: 'focused_jet',
    name: 'Jet Concentré',
    desc: '+30% vitesse, x2 remplissage, 0 Libido',
    durationMs: 4500,
    cooldownMs: 14000,
    accent: '#38bdf8',
  },
  camo: {
    id: 'camo',
    name: 'Camouflage',
    desc: 'Invisible quand le prof regarde',
    durationMs: 4000,
    cooldownMs: 16000,
    accent: '#22c55e',
  },
  shield: {
    id: 'shield',
    name: 'Bouclier Propre',
    desc: 'Bloque PvP, gorgées & pigeons',
    durationMs: 6000,
    cooldownMs: 15000,
    accent: '#14b8a6',
  },
  slow_mo: {
    id: 'slow_mo',
    name: 'Concentration',
    desc: 'Ralentit cibles & réflexes du prof',
    durationMs: 4500,
    cooldownMs: 18000,
    accent: '#a855f7',
  },
  magnet: {
    id: 'magnet',
    name: 'Aimant à Gouttes',
    desc: 'Courbe le jet vers le verre',
    durationMs: 4500,
    cooldownMs: 16000,
    accent: '#f43f5e',
  },
};

export const ALL_POWERS = Object.values(POWER_CATALOG);

// Purely Aesthetic Cosmetics & Titles
export type CucumberSkinId = 'classic' | 'golden' | 'neon' | 'magma' | 'diamond';
export type PlayerTitleId = 'rookie' | 'sniper' | 'ghost' | 'coop_hero' | 'legend';

export interface CucumberSkinDef {
  id: CucumberSkinId;
  name: string;
  unlockLevel: number;
  swatch: string;
}

export const CUCUMBER_SKINS: Record<CucumberSkinId, CucumberSkinDef> = {
  classic: { id: 'classic', name: 'Classique Bio', unlockLevel: 1, swatch: '#22c55e' },
  golden: { id: 'golden', name: 'Or Massif', unlockLevel: 2, swatch: '#facc15' },
  neon: { id: 'neon', name: 'Néon Cyber', unlockLevel: 3, swatch: '#06b6d4' },
  magma: { id: 'magma', name: 'Magma', unlockLevel: 5, swatch: '#f97316' },
  diamond: { id: 'diamond', name: 'Diamant Pur', unlockLevel: 7, swatch: '#bae6fd' },
};

export interface PlayerTitleDef {
  id: PlayerTitleId;
  label: string;
  unlockLevel: number;
}

export const PLAYER_TITLES: Record<PlayerTitleId, PlayerTitleDef> = {
  rookie: { id: 'rookie', label: 'Élève Assidu', unlockLevel: 1 },
  sniper: { id: 'sniper', label: 'Sniper du Fond', unlockLevel: 2 },
  ghost: { id: 'ghost', label: 'Fantôme du Prof', unlockLevel: 4 },
  coop_hero: { id: 'coop_hero', label: 'Sauveur de Classe', unlockLevel: 5 },
  legend: { id: 'legend', label: 'Légende du Verre', unlockLevel: 8 },
};

export interface PlayerCosmetics {
  skin: CucumberSkinId;
  sleeveColor: number | null;
  title: PlayerTitleId;
}

export const DEFAULT_COSMETICS: PlayerCosmetics = {
  skin: 'classic',
  sleeveColor: null,
  title: 'rookie',
};
