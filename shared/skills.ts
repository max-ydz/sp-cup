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
