import type {
  DifficultyLevel,
  ExerciseDefinition,
  FitnessGoal,
  MuscleGroup,
  MuscleRecoverySnapshot,
  RoutineExerciseItem,
  UserWorkoutPreferences,
  WorkoutRoutine,
} from '../types/ironlock';
import { MUSCLE_LABELS, recommendFreshMuscles } from './muscleRecovery';

interface GoalPrescription {
  label: string;
  baseSets: number;
  baseReps: number;
  baseHoldSeconds: number;
  restSeconds: number;
  defaultWeightKg?: number;
}

const GOAL_PRESCRIPTIONS: Record<FitnessGoal, GoalPrescription> = {
  strength: {
    label: 'Strength Forge',
    baseSets: 4,
    baseReps: 6,
    baseHoldSeconds: 45,
    restSeconds: 120,
    defaultWeightKg: 16,
  },
  hypertrophy: {
    label: 'Hypertrophy Sculpt',
    baseSets: 4,
    baseReps: 11,
    baseHoldSeconds: 45,
    restSeconds: 75,
    defaultWeightKg: 12,
  },
  fat_loss: {
    label: 'Metabolic Burn',
    baseSets: 3,
    baseReps: 16,
    baseHoldSeconds: 40,
    restSeconds: 40,
    defaultWeightKg: 8,
  },
  calisthenics: {
    label: 'Calisthenics Flow',
    baseSets: 3,
    baseReps: 14,
    baseHoldSeconds: 45,
    restSeconds: 60,
  },
  endurance: {
    label: 'Iron Endurance',
    baseSets: 3,
    baseReps: 22,
    baseHoldSeconds: 60,
    restSeconds: 35,
    defaultWeightKg: 6,
  },
};

const VALID_GOALS: ReadonlySet<FitnessGoal> = new Set([
  'hypertrophy',
  'strength',
  'fat_loss',
  'calisthenics',
  'endurance',
]);

const VALID_DIFFICULTIES: ReadonlySet<DifficultyLevel> = new Set([
  'beginner',
  'intermediate',
  'advanced',
]);

function difficultyRank(level: DifficultyLevel): number {
  switch (level) {
    case 'beginner':
      return 0;
    case 'intermediate':
      return 1;
    case 'advanced':
      return 2;
  }
}

function estimateItemMinutes(
  item: Pick<RoutineExerciseItem, 'sets' | 'targetUnits' | 'restSeconds'>,
  exercise: ExerciseDefinition | undefined
): number {
  const workSecPerSet =
    exercise?.trackingMode === 'hold_seconds'
      ? item.targetUnits
      : Math.max(18, item.targetUnits * 2.6);
  const totalSec =
    item.sets * workSecPerSet + Math.max(0, item.sets - 1) * item.restSeconds + 30;
  return totalSec / 60;
}

export function estimateRoutineMinutes(
  items: RoutineExerciseItem[],
  exercises: ExerciseDefinition[]
): number {
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const total = items.reduce(
    (sum, item) => sum + estimateItemMinutes(item, byId.get(item.exerciseId)),
    0
  );
  return Math.max(1, Math.round(total));
}

function computeExercisePrescription(
  exercise: ExerciseDefinition,
  goal: FitnessGoal,
  difficulty: DifficultyLevel,
  compactMode: boolean
): Omit<RoutineExerciseItem, 'id' | 'exerciseId'> {
  const scheme = GOAL_PRESCRIPTIONS[goal];
  const diffScale =
    difficulty === 'beginner' ? 0.78 : difficulty === 'advanced' ? 1.22 : 1.0;
  const setDelta =
    difficulty === 'beginner' ? -1 : difficulty === 'advanced' ? 1 : 0;

  let sets = Math.max(2, Math.min(5, scheme.baseSets + setDelta));
  if (compactMode) {
    sets = Math.max(2, sets - 1);
  }

  let targetUnits: number;
  if (exercise.trackingMode === 'hold_seconds') {
    const rawHold = scheme.baseHoldSeconds * diffScale;
    targetUnits = Math.max(20, Math.round(rawHold / 5) * 5);
  } else {
    // High-cadence cardio movements scale slightly higher
    const cardioBoost = exercise.category === 'cardio' ? 1.35 : 1.0;
    // Hard pulling/bodyweight moves like pull-ups scale down gracefully
    const pullupScale = exercise.id === 'pullups' ? 0.6 : 1.0;
    targetUnits = Math.max(
      4,
      Math.round(scheme.baseReps * diffScale * cardioBoost * pullupScale)
    );
  }

  const restDelta =
    difficulty === 'beginner' ? 10 : difficulty === 'advanced' ? -5 : 0;
  const restSeconds = Math.max(25, scheme.restSeconds + restDelta);

  const usesExternalWeight = exercise.equipment.some(
    (eq) => eq === 'dumbbells' || eq === 'barbell' || eq === 'kettlebell'
  );
  const onlyWeighted =
    usesExternalWeight && !exercise.equipment.includes('bodyweight');

  const targetWeightKg =
    onlyWeighted && scheme.defaultWeightKg
      ? Math.round(scheme.defaultWeightKg * diffScale)
      : undefined;

  return {
    sets,
    targetUnits,
    restSeconds,
    targetWeightKg,
  };
}

/**
 * Smart user-curated routine generator that combines user preferences
 * (goal, equipment, difficulty, session duration, focus muscles, exclusions)
 * with Fitbod-style muscle recovery snapshots to favor fresh muscles.
 */
export function generateCuratedRoutine(
  preferences: UserWorkoutPreferences,
  exercises: ExerciseDefinition[],
  recoverySnapshots: MuscleRecoverySnapshot[]
): WorkoutRoutine {
  const excludedSet = new Set(preferences.excludedExercises);
  const availableEq =
    preferences.availableEquipment.length > 0
      ? new Set(preferences.availableEquipment)
      : new Set(['bodyweight' as const]);
  const focusSet = new Set(preferences.focusMuscles);
  const recoveryByMuscle = new Map<MuscleGroup, MuscleRecoverySnapshot>(
    recoverySnapshots.map((s) => [s.muscle, s])
  );

  // 1. Filter out excluded exercises & respect available equipment
  let eligible = exercises.filter((ex) => {
    if (excludedSet.has(ex.id)) return false;
    return ex.equipment.some((eq) => availableEq.has(eq));
  });

  // Safe fallback if user excluded almost everything
  if (eligible.length === 0) {
    eligible = exercises.filter((ex) => !excludedSet.has(ex.id));
  }
  if (eligible.length === 0) {
    eligible = [...exercises];
  }

  const userDiffRank = difficultyRank(preferences.difficulty);

  // 2. Score each eligible exercise
  const scored = eligible.map((ex) => {
    let score = 50;

    // Recovery score across primary muscles
    const primaryRecoveryValues = ex.primaryMuscles
      .filter((m) => m !== 'full_body')
      .map((m) => recoveryByMuscle.get(m)?.recoveryPercent ?? 100);

    const avgRecovery =
      primaryRecoveryValues.length > 0
        ? primaryRecoveryValues.reduce((a, b) => a + b, 0) /
          primaryRecoveryValues.length
        : 90;

    if (avgRecovery >= 85) {
      score += 38;
    } else if (avgRecovery >= 50) {
      score += 8;
    } else {
      // Strongly avoid hammering fatigued muscles
      score -= 48;
    }

    // Fine-grained linear recovery tie-breaker
    score += (avgRecovery - 50) * 0.35;

    // Focus muscle alignment
    const hitsPrimaryFocus = ex.primaryMuscles.some((m) => focusSet.has(m));
    const hitsSecondaryFocus = ex.secondaryMuscles.some((m) => focusSet.has(m));
    if (hitsPrimaryFocus) score += 22;
    else if (hitsSecondaryFocus) score += 7;

    // Difficulty alignment
    const exRank = difficultyRank(ex.difficulty);
    const diffGap = Math.abs(exRank - userDiffRank);
    if (diffGap === 0) score += 12;
    else if (diffGap === 1) score += 4;
    else score -= 14;
    if (preferences.difficulty === 'beginner' && ex.difficulty === 'advanced') {
      score -= 12;
    }

    // Goal-specific affinities
    if (
      preferences.goal === 'calisthenics' &&
      ex.equipment.includes('bodyweight')
    ) {
      score += 14;
    }
    if (
      (preferences.goal === 'fat_loss' || preferences.goal === 'endurance') &&
      (ex.category === 'cardio' || ex.primaryMuscles.includes('full_body'))
    ) {
      score += 12;
    }
    if (
      (preferences.goal === 'strength' || preferences.goal === 'hypertrophy') &&
      (ex.category === 'push' || ex.category === 'pull' || ex.category === 'legs')
    ) {
      score += 10;
    }

    // Slight preference for live AI Vision-verified movements
    if (ex.visionSupported) {
      score += 6;
    }

    return { exercise: ex, score, avgRecovery };
  });

  scored.sort((a, b) => b.score - a.score);

  // 3. Budget exercises to fit sessionMinutes while preserving muscle diversity
  const targetMinutes = Math.max(5, Math.min(60, preferences.sessionMinutes));
  const compactMode = targetMinutes <= 12;

  const chosenItems: RoutineExerciseItem[] = [];
  const chosenExercises: ExerciseDefinition[] = [];
  const primaryUsageCount = new Map<MuscleGroup, number>();
  let accumulatedMinutes = 0;

  const remaining = [...scored];

  while (remaining.length > 0 && chosenItems.length < 7) {
    // Re-rank remaining slightly to encourage balanced muscle coverage
    let bestIdx = 0;
    let bestAdjusted = Number.NEGATIVE_INFINITY;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const overlapPenalty = cand.exercise.primaryMuscles.reduce(
        (pen, m) => pen + (primaryUsageCount.get(m) ?? 0) * 18,
        0
      );
      const adjusted = cand.score - overlapPenalty;
      if (adjusted > bestAdjusted) {
        bestAdjusted = adjusted;
        bestIdx = i;
      }
    }

    const picked = remaining.splice(bestIdx, 1)[0];
    const rx = computeExercisePrescription(
      picked.exercise,
      preferences.goal,
      preferences.difficulty,
      compactMode
    );
    const itemMinutes = estimateItemMinutes(rx, picked.exercise);

    // Stop once we hit the session budget (after ensuring at least 2 exercises if available)
    if (
      chosenItems.length >= 2 &&
      accumulatedMinutes + itemMinutes > targetMinutes + 2
    ) {
      // If we still have noticeable room left, try fitting with 2 sets
      const trimmedSets = Math.max(2, rx.sets - 1);
      const trimmedRx = { ...rx, sets: trimmedSets };
      const trimmedMinutes = estimateItemMinutes(trimmedRx, picked.exercise);

      if (accumulatedMinutes + trimmedMinutes <= targetMinutes + 2.5) {
        chosenItems.push({
          id: `cur-${chosenItems.length + 1}-${picked.exercise.id}`,
          exerciseId: picked.exercise.id,
          ...trimmedRx,
        });
        chosenExercises.push(picked.exercise);
        accumulatedMinutes += trimmedMinutes;
        for (const m of picked.exercise.primaryMuscles) {
          primaryUsageCount.set(m, (primaryUsageCount.get(m) ?? 0) + 1);
        }
      }
      break;
    }

    chosenItems.push({
      id: `cur-${chosenItems.length + 1}-${picked.exercise.id}`,
      exerciseId: picked.exercise.id,
      ...rx,
    });
    chosenExercises.push(picked.exercise);
    accumulatedMinutes += itemMinutes;

    for (const m of picked.exercise.primaryMuscles) {
      primaryUsageCount.set(m, (primaryUsageCount.get(m) ?? 0) + 1);
    }

    if (accumulatedMinutes >= targetMinutes - 1.5 && chosenItems.length >= 2) {
      break;
    }
  }

  // Guarantee at least 1 exercise even if budget is super tight
  if (chosenItems.length === 0 && scored.length > 0) {
    const first = scored[0].exercise;
    const rx = computeExercisePrescription(
      first,
      preferences.goal,
      preferences.difficulty,
      true
    );
    chosenItems.push({
      id: `cur-1-${first.id}`,
      exerciseId: first.id,
      ...rx,
    });
    chosenExercises.push(first);
  }

  // Build descriptive name & summary
  const freshMuscles = recommendFreshMuscles(recoverySnapshots, 2);
  const targetedPrimary = Array.from(
    new Set(
      chosenExercises
        .flatMap((e) => e.primaryMuscles)
        .filter((m) => m !== 'full_body')
    )
  ).slice(0, 2);

  const headlineMuscles =
    targetedPrimary.length > 0
      ? targetedPrimary.map((m) => MUSCLE_LABELS[m]).join(' & ')
      : freshMuscles.map((m) => MUSCLE_LABELS[m]).join(' & ') || 'Full Body';

  const schemeLabel = GOAL_PRESCRIPTIONS[preferences.goal].label;
  const estimatedMinutes = estimateRoutineMinutes(chosenItems, exercises);

  return {
    id: `curated-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `${headlineMuscles} ${schemeLabel}`,
    description: `Smart ${preferences.difficulty} ${preferences.goal.replace('_', ' ')} split (${estimatedMinutes} min) prioritizing fresh muscles and your selected equipment.`,
    goal: preferences.goal,
    difficulty: preferences.difficulty,
    estimatedMinutes,
    exercises: chosenItems,
    isUserCurated: true,
    createdAt: new Date().toISOString(),
  };
}

export interface ParseRoutineSuccess {
  ok: true;
  routine: WorkoutRoutine;
}

export interface ParseRoutineFailure {
  ok: false;
  error: string;
}

export type ParseRoutineResult = ParseRoutineSuccess | ParseRoutineFailure;

/**
 * Serializes a WorkoutRoutine to formatted JSON suitable for sharing or backup.
 */
export function exportRoutineToJson(routine: WorkoutRoutine): string {
  const payload = {
    schema: 'ironlock-routine-v1',
    id: routine.id,
    name: routine.name,
    description: routine.description,
    goal: routine.goal,
    difficulty: routine.difficulty,
    estimatedMinutes: routine.estimatedMinutes,
    isUserCurated: routine.isUserCurated,
    createdAt: routine.createdAt,
    exercises: routine.exercises.map((item) => ({
      id: item.id,
      exerciseId: item.exerciseId,
      sets: item.sets,
      targetUnits: item.targetUnits,
      restSeconds: item.restSeconds,
      ...(item.targetWeightKg !== undefined
        ? { targetWeightKg: item.targetWeightKg }
        : {}),
      ...(item.notes ? { notes: item.notes } : {}),
    })),
  };

  return JSON.stringify(payload, null, 2);
}

/**
 * Parses and strictly validates an imported routine JSON string.
 */
export function parseRoutineFromJson(json: string): ParseRoutineResult {
  if (typeof json !== 'string' || json.trim().length === 0) {
    return { ok: false, error: 'Routine JSON cannot be empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax. Please check formatting.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Routine JSON must be an object.' };
  }

  const obj = parsed as Record<string, unknown>;

  if (typeof obj.name !== 'string' || obj.name.trim().length === 0) {
    return { ok: false, error: 'Routine must have a non-empty "name".' };
  }

  if (
    typeof obj.goal !== 'string' ||
    !VALID_GOALS.has(obj.goal as FitnessGoal)
  ) {
    return {
      ok: false,
      error:
        'Routine "goal" must be one of: hypertrophy, strength, fat_loss, calisthenics, endurance.',
    };
  }

  if (
    typeof obj.difficulty !== 'string' ||
    !VALID_DIFFICULTIES.has(obj.difficulty as DifficultyLevel)
  ) {
    return {
      ok: false,
      error:
        'Routine "difficulty" must be one of: beginner, intermediate, advanced.',
    };
  }

  if (!Array.isArray(obj.exercises) || obj.exercises.length === 0) {
    return {
      ok: false,
      error: 'Routine must contain a non-empty "exercises" array.',
    };
  }

  const validatedExercises: RoutineExerciseItem[] = [];
  for (let i = 0; i < obj.exercises.length; i++) {
    const rawItem = obj.exercises[i];
    if (!rawItem || typeof rawItem !== 'object' || Array.isArray(rawItem)) {
      return {
        ok: false,
        error: `Exercise at index ${i} must be an object.`,
      };
    }

    const item = rawItem as Record<string, unknown>;
    if (typeof item.exerciseId !== 'string' || item.exerciseId.trim().length === 0) {
      return {
        ok: false,
        error: `Exercise at index ${i} is missing a valid "exerciseId".`,
      };
    }
    if (
      typeof item.sets !== 'number' ||
      !Number.isFinite(item.sets) ||
      item.sets < 1 ||
      item.sets > 20
    ) {
      return {
        ok: false,
        error: `Exercise "${item.exerciseId}" must have "sets" between 1 and 20.`,
      };
    }
    if (
      typeof item.targetUnits !== 'number' ||
      !Number.isFinite(item.targetUnits) ||
      item.targetUnits < 1 ||
      item.targetUnits > 1000
    ) {
      return {
        ok: false,
        error: `Exercise "${item.exerciseId}" must have valid "targetUnits" (1–1000).`,
      };
    }
    if (
      typeof item.restSeconds !== 'number' ||
      !Number.isFinite(item.restSeconds) ||
      item.restSeconds < 0 ||
      item.restSeconds > 600
    ) {
      return {
        ok: false,
        error: `Exercise "${item.exerciseId}" must have "restSeconds" between 0 and 600.`,
      };
    }

    const targetWeightKg =
      typeof item.targetWeightKg === 'number' &&
      Number.isFinite(item.targetWeightKg) &&
      item.targetWeightKg >= 0
        ? item.targetWeightKg
        : undefined;

    validatedExercises.push({
      id:
        typeof item.id === 'string' && item.id.trim().length > 0
          ? item.id.trim()
          : `imp-${i + 1}-${item.exerciseId.trim()}`,
      exerciseId: item.exerciseId.trim(),
      sets: Math.round(item.sets),
      targetUnits: Math.round(item.targetUnits),
      restSeconds: Math.round(item.restSeconds),
      ...(targetWeightKg !== undefined ? { targetWeightKg } : {}),
      ...(typeof item.notes === 'string' && item.notes.trim().length > 0
        ? { notes: item.notes.trim() }
        : {}),
    });
  }

  const estimatedMinutes =
    typeof obj.estimatedMinutes === 'number' &&
    Number.isFinite(obj.estimatedMinutes) &&
    obj.estimatedMinutes > 0
      ? Math.round(obj.estimatedMinutes)
      : Math.max(5, validatedExercises.length * 4);

  const routine: WorkoutRoutine = {
    id:
      typeof obj.id === 'string' && obj.id.trim().length > 0
        ? obj.id.trim()
        : `imported-${Date.now()}`,
    name: obj.name.trim(),
    description:
      typeof obj.description === 'string'
        ? obj.description.trim()
        : 'Imported IronLock routine',
    goal: obj.goal as FitnessGoal,
    difficulty: obj.difficulty as DifficultyLevel,
    estimatedMinutes,
    exercises: validatedExercises,
    isUserCurated: true,
    createdAt:
      typeof obj.createdAt === 'string' && Number.isFinite(Date.parse(obj.createdAt))
        ? obj.createdAt
        : new Date().toISOString(),
  };

  return { ok: true, routine };
}
