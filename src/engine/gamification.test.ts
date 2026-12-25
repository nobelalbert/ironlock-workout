import { describe, expect, it } from 'vitest';
import { BUILTIN_EXERCISES } from '../data/exerciseCatalog';
import type {
  UserWorkoutPreferences,
  WorkoutRoutine,
  WorkoutSessionLog,
} from '../types/ironlock';
import {
  MAJOR_MUSCLE_GROUPS,
  computeMuscleRecovery,
  recommendFreshMuscles,
} from './muscleRecovery';
import {
  exportRoutineToJson,
  generateCuratedRoutine,
  parseRoutineFromJson,
} from './routineGenerator';

function makeLog(
  overrides: Partial<WorkoutSessionLog> & { exerciseId: string; date: string; totalUnits: number }
): WorkoutSessionLog {
  return {
    id: `log-${Math.random().toString(36).slice(2, 8)}`,
    routineName: 'Test Session',
    exerciseName: overrides.exerciseId,
    sets: [
      {
        setNumber: 1,
        units: overrides.totalUnits,
        weightKg: 0,
        formScore: 90,
        verifiedByVision: true,
        completedAt: overrides.date,
      },
    ],
    avgFormScore: 90,
    xpEarned: 100,
    screenSecondsEarned: 60,
    bossDamageDealt: 100,
    isPersonalRecord: false,
    ...overrides,
  };
}

describe('computeMuscleRecovery', () => {
  const nowMs = Date.parse('2026-12-25T12:00:00.000Z');

  it('returns all 10 major muscle groups at 100% fresh when there are no logs', () => {
    const snapshots = computeMuscleRecovery([], BUILTIN_EXERCISES, nowMs);
    expect(snapshots).toHaveLength(MAJOR_MUSCLE_GROUPS.length);
    for (const snap of snapshots) {
      expect(snap.recoveryPercent).toBe(100);
      expect(snap.status).toBe('fresh');
      expect(snap.lastTrainedHoursAgo).toBeNull();
    }
  });

  it('fatigues chest and triceps heavily after recent push-ups while secondary muscles take less fatigue', () => {
    const oneHourAgo = new Date(nowMs - 1 * 3_600_000).toISOString();
    const logs = [
      makeLog({
        exerciseId: 'pushups',
        date: oneHourAgo,
        totalUnits: 30,
      }),
    ];

    const snapshots = computeMuscleRecovery(logs, BUILTIN_EXERCISES, nowMs);
    const byMuscle = new Map(snapshots.map((s) => [s.muscle, s]));

    const chest = byMuscle.get('chest')!;
    const triceps = byMuscle.get('triceps')!;
    const shoulders = byMuscle.get('shoulders')!;
    const quads = byMuscle.get('quads')!;

    expect(chest.recoveryPercent).toBeLessThan(50);
    expect(chest.status).toBe('fatigued');
    expect(triceps.recoveryPercent).toBeLessThan(50);
    expect(triceps.status).toBe('fatigued');

    // Secondary muscles take strictly less fatigue than primary muscles
    expect(shoulders.recoveryPercent).toBeGreaterThan(chest.recoveryPercent);
    expect(shoulders.recoveryPercent).toBeLessThan(100);

    // Untrained lower body remains 100% fresh
    expect(quads.recoveryPercent).toBe(100);
    expect(quads.status).toBe('fresh');

    // Recommendations should avoid fatigued chest/triceps
    const recommended = recommendFreshMuscles(snapshots, 3);
    expect(recommended).not.toContain('chest');
    expect(recommended).not.toContain('triceps');
  });

  it('recovers linearly over 48 hours and reaches 100% after 48h+', () => {
    const halfDayAgo = new Date(nowMs - 24 * 3_600_000).toISOString();
    const fiftyHoursAgo = new Date(nowMs - 50 * 3_600_000).toISOString();

    const midSnapshots = computeMuscleRecovery(
      [makeLog({ exerciseId: 'pushups', date: halfDayAgo, totalUnits: 30 })],
      BUILTIN_EXERCISES,
      nowMs
    );
    const chestMid = midSnapshots.find((s) => s.muscle === 'chest')!;
    expect(chestMid.recoveryPercent).toBeGreaterThanOrEqual(50);
    expect(chestMid.recoveryPercent).toBeLessThan(85);
    expect(chestMid.status).toBe('recovering');

    const oldSnapshots = computeMuscleRecovery(
      [makeLog({ exerciseId: 'pushups', date: fiftyHoursAgo, totalUnits: 50 })],
      BUILTIN_EXERCISES,
      nowMs
    );
    const chestOld = oldSnapshots.find((s) => s.muscle === 'chest')!;
    expect(chestOld.recoveryPercent).toBe(100);
    expect(chestOld.status).toBe('fresh');
    expect(chestOld.lastTrainedHoursAgo).toBe(50);
  });
});

describe('generateCuratedRoutine', () => {
  const freshSnapshots = computeMuscleRecovery([], BUILTIN_EXERCISES);

  const basePrefs: UserWorkoutPreferences = {
    goal: 'hypertrophy',
    difficulty: 'intermediate',
    availableEquipment: ['bodyweight'],
    sessionMinutes: 20,
    focusMuscles: ['chest', 'quads'],
    excludedExercises: [],
    voiceCoachEnabled: true,
    soundEffectsEnabled: true,
  };

  it('respects availableEquipment and excludedExercises strictly', () => {
    const prefs: UserWorkoutPreferences = {
      ...basePrefs,
      availableEquipment: ['bodyweight'],
      excludedExercises: ['burpees', 'jumping_jacks'],
    };

    const routine = generateCuratedRoutine(prefs, BUILTIN_EXERCISES, freshSnapshots);
    expect(routine.exercises.length).toBeGreaterThan(0);

    const exMap = new Map(BUILTIN_EXERCISES.map((e) => [e.id, e]));
    for (const item of routine.exercises) {
      expect(prefs.excludedExercises).not.toContain(item.exerciseId);
      const def = exMap.get(item.exerciseId)!;
      expect(def.equipment).toContain('bodyweight');
    }
  });

  it('adapts rep ranges and rest intervals according to goal', () => {
    const strengthRoutine = generateCuratedRoutine(
      {
        ...basePrefs,
        goal: 'strength',
        availableEquipment: ['bodyweight', 'dumbbells'],
      },
      BUILTIN_EXERCISES,
      freshSnapshots
    );

    const enduranceRoutine = generateCuratedRoutine(
      {
        ...basePrefs,
        goal: 'endurance',
        availableEquipment: ['bodyweight', 'dumbbells'],
      },
      BUILTIN_EXERCISES,
      freshSnapshots
    );

    const exMap = new Map(BUILTIN_EXERCISES.map((e) => [e.id, e]));
    const avgRepTarget = (r: WorkoutRoutine) => {
      const repItems = r.exercises.filter(
        (i) => exMap.get(i.exerciseId)?.trackingMode === 'reps'
      );
      return (
        repItems.reduce((sum, i) => sum + i.targetUnits, 0) /
        Math.max(1, repItems.length)
      );
    };
    const avgRest = (r: WorkoutRoutine) =>
      r.exercises.reduce((sum, i) => sum + i.restSeconds, 0) /
      Math.max(1, r.exercises.length);

    expect(avgRepTarget(strengthRoutine)).toBeLessThan(avgRepTarget(enduranceRoutine));
    expect(avgRest(strengthRoutine)).toBeGreaterThan(avgRest(enduranceRoutine));
  });

  it('scales routine volume with sessionMinutes and favors fresh muscles', () => {
    const shortRoutine = generateCuratedRoutine(
      { ...basePrefs, sessionMinutes: 8, availableEquipment: ['bodyweight', 'dumbbells'] },
      BUILTIN_EXERCISES,
      freshSnapshots
    );
    const longRoutine = generateCuratedRoutine(
      { ...basePrefs, sessionMinutes: 45, availableEquipment: ['bodyweight', 'dumbbells'] },
      BUILTIN_EXERCISES,
      freshSnapshots
    );

    const totalSets = (r: WorkoutRoutine) =>
      r.exercises.reduce((sum, item) => sum + item.sets, 0);

    expect(totalSets(longRoutine)).toBeGreaterThan(totalSets(shortRoutine));
    expect(shortRoutine.estimatedMinutes).toBeLessThanOrEqual(14);

    // Fatigue chest & triceps heavily and verify generator avoids pushups in a short split
    const nowMs = Date.parse('2026-12-25T12:00:00.000Z');
    const fatiguedSnapshots = computeMuscleRecovery(
      [
        makeLog({
          exerciseId: 'pushups',
          date: new Date(nowMs - 30 * 60_000).toISOString(),
          totalUnits: 45,
        }),
      ],
      BUILTIN_EXERCISES,
      nowMs
    );

    const recoveryAware = generateCuratedRoutine(
      {
        ...basePrefs,
        sessionMinutes: 10,
        focusMuscles: [],
        availableEquipment: ['bodyweight', 'dumbbells'],
      },
      BUILTIN_EXERCISES,
      fatiguedSnapshots
    );
    expect(recoveryAware.exercises.some((i) => i.exerciseId === 'pushups')).toBe(false);
  });
});

describe('exportRoutineToJson & parseRoutineFromJson', () => {
  const sampleRoutine: WorkoutRoutine = {
    id: 'custom-test-1',
    name: 'Midnight Iron Circuit',
    description: 'Fast upper/lower pump before unlocking YouTube.',
    goal: 'hypertrophy',
    difficulty: 'intermediate',
    estimatedMinutes: 18,
    isUserCurated: true,
    createdAt: '2026-12-25T10:00:00.000Z',
    exercises: [
      { id: 'ex-1', exerciseId: 'pushups', sets: 3, targetUnits: 15, restSeconds: 60 },
      {
        id: 'ex-2',
        exerciseId: 'dumbbell_rows',
        sets: 4,
        targetUnits: 12,
        restSeconds: 75,
        targetWeightKg: 14,
        notes: 'Pause 1s at top',
      },
    ],
  };

  it('round-trips a valid WorkoutRoutine accurately', () => {
    const json = exportRoutineToJson(sampleRoutine);
    const parsed = parseRoutineFromJson(json);

    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.routine.name).toBe(sampleRoutine.name);
      expect(parsed.routine.goal).toBe(sampleRoutine.goal);
      expect(parsed.routine.difficulty).toBe(sampleRoutine.difficulty);
      expect(parsed.routine.exercises).toHaveLength(2);
      expect(parsed.routine.exercises[1].targetWeightKg).toBe(14);
      expect(parsed.routine.exercises[1].notes).toBe('Pause 1s at top');
    }
  });

  it('rejects malformed JSON and invalid routine payloads cleanly', () => {
    expect(parseRoutineFromJson('')).toMatchObject({ ok: false });
    expect(parseRoutineFromJson('{ broken json')).toMatchObject({ ok: false });
    expect(parseRoutineFromJson('[]')).toMatchObject({ ok: false });

    const missingName = JSON.stringify({
      goal: 'strength',
      difficulty: 'beginner',
      exercises: [{ exerciseId: 'pushups', sets: 3, targetUnits: 10, restSeconds: 60 }],
    });
    expect(parseRoutineFromJson(missingName)).toMatchObject({ ok: false });

    const badGoal = JSON.stringify({
      name: 'Invalid Goal Split',
      goal: 'powerlifting_extreme',
      difficulty: 'beginner',
      exercises: [{ exerciseId: 'pushups', sets: 3, targetUnits: 10, restSeconds: 60 }],
    });
    expect(parseRoutineFromJson(badGoal)).toMatchObject({ ok: false });

    const invalidSets = JSON.stringify({
      name: 'Bad Sets Split',
      goal: 'strength',
      difficulty: 'beginner',
      exercises: [{ exerciseId: 'pushups', sets: 0, targetUnits: 10, restSeconds: 60 }],
    });
    expect(parseRoutineFromJson(invalidSets)).toMatchObject({ ok: false });
  });
});
