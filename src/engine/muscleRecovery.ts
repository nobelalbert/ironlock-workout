import type {
  ExerciseDefinition,
  MuscleGroup,
  MuscleRecoverySnapshot,
  WorkoutSessionLog,
} from '../types/ironlock';

export const MAJOR_MUSCLE_GROUPS: MuscleGroup[] = [
  'chest',
  'back',
  'shoulders',
  'biceps',
  'triceps',
  'core',
  'quads',
  'hamstrings',
  'glutes',
  'calves',
];

export const MUSCLE_LABELS: Record<MuscleGroup, string> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  biceps: 'Biceps',
  triceps: 'Triceps',
  core: 'Core',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  glutes: 'Glutes',
  calves: 'Calves',
  full_body: 'Full Body',
};

export const RECOVERY_WINDOW_HOURS = 48;

const PRIMARY_FATIGUE_PER_UNIT = 2.4;
const SECONDARY_FATIGUE_PER_UNIT = 0.9;
const FULL_BODY_FATIGUE_PER_UNIT = 0.45;

export function getRecoveryStatus(
  recoveryPercent: number
): MuscleRecoverySnapshot['status'] {
  if (recoveryPercent >= 85) return 'fresh';
  if (recoveryPercent >= 50) return 'recovering';
  return 'fatigued';
}

export function getRecoveryColor(status: MuscleRecoverySnapshot['status']): string {
  switch (status) {
    case 'fresh':
      return '#10b981';
    case 'recovering':
      return '#f59e0b';
    case 'fatigued':
      return '#ef4444';
  }
}

/**
 * Computes Fitbod-style muscle recovery snapshots across all 10 major muscle groups.
 * Primary muscles accumulate more fatigue per unit than secondary muscles;
 * accumulated fatigue decays linearly over 48 hours back toward 100% recovery.
 */
export function computeMuscleRecovery(
  logs: WorkoutSessionLog[],
  exercises: ExerciseDefinition[],
  nowMs: number = Date.now()
): MuscleRecoverySnapshot[] {
  const exerciseById = new Map<string, ExerciseDefinition>();
  for (const ex of exercises) {
    exerciseById.set(ex.id, ex);
  }

  const fatigueByMuscle = new Map<MuscleGroup, number>();
  const lastTrainedByMuscle = new Map<MuscleGroup, number>();

  for (const muscle of MAJOR_MUSCLE_GROUPS) {
    fatigueByMuscle.set(muscle, 0);
  }

  for (const log of logs) {
    const parsedTime = Date.parse(log.date);
    if (!Number.isFinite(parsedTime)) continue;

    const hoursAgo = Math.max(0, (nowMs - parsedTime) / 3_600_000);
    const exercise = exerciseById.get(log.exerciseId);
    if (!exercise) continue;

    // Normalize hold-based exercises (e.g. 30s plank -> ~10 rep equivalents)
    const rawUnits = Math.max(0, log.totalUnits);
    if (rawUnits <= 0) continue;

    const effectiveUnits =
      exercise.trackingMode === 'hold_seconds' ? rawUnits / 3 : rawUnits;

    // Account for external resistance if logged
    const avgWeightKg =
      log.sets.length > 0
        ? log.sets.reduce((acc, s) => acc + Math.max(0, s.weightKg || 0), 0) /
          log.sets.length
        : 0;
    const loadMultiplier = 1 + Math.min(0.6, avgWeightKg / 40);

    // Linear decay over 48 hours: 0h -> 1.0 fatigue remaining, 48h+ -> 0.0 fatigue remaining
    const decayFactor =
      hoursAgo >= RECOVERY_WINDOW_HOURS
        ? 0
        : Math.max(0, 1 - hoursAgo / RECOVERY_WINDOW_HOURS);

    const recordHit = (muscle: MuscleGroup, baseFatigue: number) => {
      if (!fatigueByMuscle.has(muscle)) return;
      const prevHours = lastTrainedByMuscle.get(muscle);
      if (prevHours === undefined || hoursAgo < prevHours) {
        lastTrainedByMuscle.set(muscle, hoursAgo);
      }
      if (decayFactor > 0) {
        const current = fatigueByMuscle.get(muscle) ?? 0;
        fatigueByMuscle.set(muscle, current + baseFatigue * decayFactor);
      }
    };

    const directPrimarySet = new Set<MuscleGroup>();
    let hasFullBodyPrimary = false;

    for (const m of exercise.primaryMuscles) {
      if (m === 'full_body') {
        hasFullBodyPrimary = true;
      } else {
        directPrimarySet.add(m);
        recordHit(m, effectiveUnits * PRIMARY_FATIGUE_PER_UNIT * loadMultiplier);
      }
    }

    for (const m of exercise.secondaryMuscles) {
      if (m === 'full_body') {
        for (const major of MAJOR_MUSCLE_GROUPS) {
          if (!directPrimarySet.has(major)) {
            recordHit(
              major,
              effectiveUnits * (FULL_BODY_FATIGUE_PER_UNIT * 0.6) * loadMultiplier
            );
          }
        }
      } else if (!directPrimarySet.has(m)) {
        recordHit(m, effectiveUnits * SECONDARY_FATIGUE_PER_UNIT * loadMultiplier);
      }
    }

    if (hasFullBodyPrimary) {
      for (const major of MAJOR_MUSCLE_GROUPS) {
        if (!directPrimarySet.has(major)) {
          recordHit(
            major,
            effectiveUnits * FULL_BODY_FATIGUE_PER_UNIT * loadMultiplier
          );
        }
      }
    }
  }

  return MAJOR_MUSCLE_GROUPS.map((muscle) => {
    const fatigue = fatigueByMuscle.get(muscle) ?? 0;
    const recoveryPercent = Math.round(Math.max(0, Math.min(100, 100 - fatigue)));
    const rawHours = lastTrainedByMuscle.get(muscle);
    const lastTrainedHoursAgo =
      rawHours === undefined ? null : Math.round(rawHours * 10) / 10;

    return {
      muscle,
      recoveryPercent,
      lastTrainedHoursAgo,
      status: getRecoveryStatus(recoveryPercent),
    };
  });
}

/**
 * Recommends the freshest muscle groups ready for high-output training.
 * Prioritizes highest recovery %, breaking ties by longest time since last trained.
 */
export function recommendFreshMuscles(
  snapshots: MuscleRecoverySnapshot[],
  count = 3
): MuscleGroup[] {
  const safeCount = Math.max(1, Math.min(count, snapshots.length));
  const sorted = [...snapshots].sort((a, b) => {
    if (b.recoveryPercent !== a.recoveryPercent) {
      return b.recoveryPercent - a.recoveryPercent;
    }
    const aHours = a.lastTrainedHoursAgo ?? Number.POSITIVE_INFINITY;
    const bHours = b.lastTrainedHoursAgo ?? Number.POSITIVE_INFINITY;
    return bHours - aHours;
  });

  const freshOnly = sorted.filter((s) => s.status === 'fresh');
  const pool = freshOnly.length >= safeCount ? freshOnly : sorted;
  return pool.slice(0, safeCount).map((s) => s.muscle);
}
