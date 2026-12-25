import type { ExerciseDefinition, ExchangeRateRule } from '../types/ironlock';

export interface EarnedSecondsResult {
  secondsEarned: number;
  rejectedForForm: boolean;
  capped: boolean;
}

export type EconomyProfileId = 'casual' | 'standard' | 'monk';

export interface EconomyProfile {
  id: EconomyProfileId;
  name: string;
  badge: string;
  pushupsPerMinute: number;
  subtitle: string;
  description: string;
  multiplier: number;
  recommendedMinFormScore: number;
  recommendedDailyCapMinutes: number;
  buildExchangeRates: (exercises: ExerciseDefinition[]) => Record<string, ExchangeRateRule>;
}

/**
 * Resolve the active exchange rate rule for an exercise, falling back to its catalog default.
 */
export function getEffectiveRule(
  exercise: Pick<ExerciseDefinition, 'id' | 'defaultUnitsPerMinute'>,
  exchangeRates: Record<string, ExchangeRateRule>
): ExchangeRateRule {
  return (
    exchangeRates[exercise.id] ?? {
      exerciseId: exercise.id,
      unitsRequired: Math.max(1, exercise.defaultUnitsPerMinute),
      minutesRewarded: 1,
    }
  );
}

/**
 * Pure calculation of earned screen-time seconds for a completed set.
 * Enforces both the anti-cheat AI form gate (when vision-verified) and daily earn cap.
 */
export function calculateEarnedSeconds(
  units: number,
  rule: ExchangeRateRule,
  formScore: number,
  minFormScore: number,
  isVisionVerified: boolean,
  dailyCapMinutes: number,
  earnedTodaySeconds: number
): EarnedSecondsResult {
  const safeUnits = Number.isFinite(units) ? Math.max(0, units) : 0;
  const safeForm = Number.isFinite(formScore) ? Math.max(0, Math.min(100, formScore)) : 0;
  const safeMinForm = Number.isFinite(minFormScore) ? Math.max(0, Math.min(100, minFormScore)) : 0;

  if (safeUnits <= 0 || rule.unitsRequired <= 0 || rule.minutesRewarded <= 0) {
    return {
      secondsEarned: 0,
      rejectedForForm: false,
      capped: false,
    };
  }

  if (isVisionVerified && safeForm < safeMinForm) {
    return {
      secondsEarned: 0,
      rejectedForForm: true,
      capped: false,
    };
  }

  const rawSeconds = Math.round((safeUnits / rule.unitsRequired) * rule.minutesRewarded * 60);

  if (dailyCapMinutes > 0) {
    const capSeconds = Math.round(dailyCapMinutes * 60);
    const alreadyEarned = Math.max(0, Number.isFinite(earnedTodaySeconds) ? earnedTodaySeconds : 0);
    const remainingCap = Math.max(0, capSeconds - alreadyEarned);
    const secondsEarned = Math.min(rawSeconds, remainingCap);
    return {
      secondsEarned,
      rejectedForForm: false,
      capped: rawSeconds > remainingCap,
    };
  }

  return {
    secondsEarned: rawSeconds,
    rejectedForForm: false,
    capped: false,
  };
}

/**
 * Compute how many reps (or hold seconds) are needed to earn `targetMinutes` of screen time.
 * Example: 10 push-ups = 1 min -> needing 5 mins returns 50.
 */
export function calculateUnitsNeededForMinutes(
  targetMinutes: number,
  rule: ExchangeRateRule
): number {
  if (
    !Number.isFinite(targetMinutes) ||
    targetMinutes <= 0 ||
    rule.unitsRequired <= 0 ||
    rule.minutesRewarded <= 0
  ) {
    return 0;
  }
  return Math.ceil((targetMinutes / rule.minutesRewarded) * rule.unitsRequired);
}

/**
 * Format a countdown duration cleanly as `MM:SS` (under 1 hour) or `Hh MMm` (1 hour and above).
 */
export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  if (clamped >= 3600) {
    const hours = Math.floor(clamped / 3600);
    const mins = Math.floor((clamped % 3600) / 60);
    return `${hours}h ${String(mins).padStart(2, '0')}m`;
  }
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Format secondary/usage durations compactly (e.g., `0m`, `45s`, `12m 30s`, `1h 05m`).
 */
export function formatCompactDuration(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  if (clamped === 0) return '0m';
  if (clamped < 60) return `${clamped}s`;
  if (clamped >= 3600) {
    const hours = Math.floor(clamped / 3600);
    const mins = Math.floor((clamped % 3600) / 60);
    return mins > 0 ? `${hours}h ${String(mins).padStart(2, '0')}m` : `${hours}h`;
  }
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return secs > 0 ? `${mins}m ${String(secs).padStart(2, '0')}s` : `${mins}m`;
}

/**
 * Human-readable description of an exercise exchange rule.
 * Examples:
 * - "10 reps → 1 min screen time"
 * - "30s hold → 1 min screen time"
 */
export function describeExchangeRule(
  rule: ExchangeRateRule,
  exercise?: Pick<ExerciseDefinition, 'trackingMode'>
): string {
  const units = Math.max(1, Math.round(rule.unitsRequired));
  const mins = Math.max(1, Number(rule.minutesRewarded));
  const unitLabel =
    exercise?.trackingMode === 'hold_seconds'
      ? `${units}s hold`
      : `${units} ${units === 1 ? 'rep' : 'reps'}`;
  return `${unitLabel} → ${mins} min screen time`;
}

function scaleExchangeRates(
  exercises: ExerciseDefinition[],
  multiplier: number
): Record<string, ExchangeRateRule> {
  const rates: Record<string, ExchangeRateRule> = {};
  for (const ex of exercises) {
    const scaled = Math.max(1, Math.round(ex.defaultUnitsPerMinute * multiplier));
    rates[ex.id] = {
      exerciseId: ex.id,
      unitsRequired: scaled,
      minutesRewarded: 1,
    };
  }
  return rates;
}

export const PRESET_ECONOMY_PROFILES: EconomyProfile[] = [
  {
    id: 'casual',
    name: 'Casual',
    badge: '5:1',
    pushupsPerMinute: 5,
    subtitle: '5 push-ups = 1 min',
    description: 'Accessible ramp-up — half the default rep requirement for building the habit.',
    multiplier: 0.5,
    recommendedMinFormScore: 65,
    recommendedDailyCapMinutes: 180,
    buildExchangeRates: (exercises) => scaleExchangeRates(exercises, 0.5),
  },
  {
    id: 'standard',
    name: 'Standard',
    badge: '10:1',
    pushupsPerMinute: 10,
    subtitle: '10 push-ups = 1 min',
    description: 'Default IronLock economy — crisp balance between real training and earned screen time.',
    multiplier: 1.0,
    recommendedMinFormScore: 70,
    recommendedDailyCapMinutes: 120,
    buildExchangeRates: (exercises) => scaleExchangeRates(exercises, 1.0),
  },
  {
    id: 'monk',
    name: 'Monk Mode',
    badge: '20:1',
    pushupsPerMinute: 20,
    subtitle: '20 push-ups = 1 min',
    description: 'Maximum focus protocol — double rep cost and stricter anti-cheat form threshold.',
    multiplier: 2.0,
    recommendedMinFormScore: 80,
    recommendedDailyCapMinutes: 60,
    buildExchangeRates: (exercises) => scaleExchangeRates(exercises, 2.0),
  },
];

export function applyEconomyProfile(
  profileId: EconomyProfileId,
  exercises: ExerciseDefinition[]
): Record<string, ExchangeRateRule> {
  const profile =
    PRESET_ECONOMY_PROFILES.find((p) => p.id === profileId) ?? PRESET_ECONOMY_PROFILES[1];
  return profile.buildExchangeRates(exercises);
}

/**
 * Determine if the current exchange rates exactly match one of the preset profiles.
 */
export function detectActiveEconomyProfile(
  exchangeRates: Record<string, ExchangeRateRule>,
  exercises: ExerciseDefinition[]
): EconomyProfileId | null {
  if (exercises.length === 0) return null;
  for (const profile of PRESET_ECONOMY_PROFILES) {
    const expected = profile.buildExchangeRates(exercises);
    const matchesAll = exercises.every((ex) => {
      const current = getEffectiveRule(ex, exchangeRates);
      const target = expected[ex.id];
      return (
        current.unitsRequired === target.unitsRequired &&
        current.minutesRewarded === target.minutesRewarded
      );
    });
    if (matchesAll) return profile.id;
  }
  return null;
}
