export interface RoomRules {
  durationSec: 60 | 90 | 120 | 180;
  eventFrequency: 'calm' | 'normal' | 'chaos';
  pvpEnabled: boolean;
  targetRounds: 0 | 3 | 5;
}

export const DEFAULT_ROOM_RULES: RoomRules = {
  durationSec: 90,
  eventFrequency: 'normal',
  pvpEnabled: true,
  targetRounds: 0,
};

const VALID_DURATIONS = new Set([60, 90, 120, 180]);
const VALID_FREQ = new Set(['calm', 'normal', 'chaos']);
const VALID_ROUNDS = new Set([0, 3, 5]);

export function sanitizePartialRules(partial: Partial<RoomRules>): Partial<RoomRules> {
  const out: Partial<RoomRules> = {};
  if (partial.durationSec !== undefined && VALID_DURATIONS.has(partial.durationSec)) {
    out.durationSec = partial.durationSec;
  }
  if (partial.eventFrequency !== undefined && VALID_FREQ.has(partial.eventFrequency)) {
    out.eventFrequency = partial.eventFrequency;
  }
  if (typeof partial.pvpEnabled === 'boolean') {
    out.pvpEnabled = partial.pvpEnabled;
  }
  if (partial.targetRounds !== undefined && VALID_ROUNDS.has(partial.targetRounds)) {
    out.targetRounds = partial.targetRounds;
  }
  return out;
}

function pickMajority<T>(
  values: T[],
  fallback: T,
  hostValue: T | undefined
): T {
  if (values.length === 0) return fallback;
  const counts = new Map<T, number>();
  for (const v of values) {
    counts.set(v, (counts.get(v) ?? 0) + 1);
  }
  let bestVal = fallback;
  let bestCount = -1;
  let tie = false;
  for (const [v, count] of counts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestVal = v;
      tie = false;
    } else if (count === bestCount) {
      tie = true;
    }
  }
  if (tie && hostValue !== undefined) {
    return hostValue;
  }
  return bestVal;
}

export function resolveMajorityRules(
  votesByPlayer: Map<string, Partial<RoomRules>>,
  hostId: string | null
): RoomRules {
  const hostVote = hostId ? votesByPlayer.get(hostId) : undefined;
  const durations: Array<RoomRules['durationSec']> = [];
  const freqs: Array<RoomRules['eventFrequency']> = [];
  const pvps: boolean[] = [];
  const rounds: Array<RoomRules['targetRounds']> = [];

  for (const v of votesByPlayer.values()) {
    if (v.durationSec !== undefined) durations.push(v.durationSec);
    if (v.eventFrequency !== undefined) freqs.push(v.eventFrequency);
    if (v.pvpEnabled !== undefined) pvps.push(v.pvpEnabled);
    if (v.targetRounds !== undefined) rounds.push(v.targetRounds);
  }

  return {
    durationSec: pickMajority(durations, DEFAULT_ROOM_RULES.durationSec, hostVote?.durationSec),
    eventFrequency: pickMajority(freqs, DEFAULT_ROOM_RULES.eventFrequency, hostVote?.eventFrequency),
    pvpEnabled: pickMajority(pvps, DEFAULT_ROOM_RULES.pvpEnabled, hostVote?.pvpEnabled),
    targetRounds: pickMajority(rounds, DEFAULT_ROOM_RULES.targetRounds, hostVote?.targetRounds),
  };
}
