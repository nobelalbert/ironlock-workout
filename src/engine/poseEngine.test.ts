import { describe, expect, it } from 'vitest';
import type { NormalizedLandmark, PoseAnalysisFrame, VisionExerciseId } from '../types/ironlock';
import {
  PoseExerciseAnalyzer,
  areLandmarksVisible,
  calculateAngle,
  isLandmarkVisible,
} from './poseEngine';
import {
  POSE_CONNECTIONS,
  generateSimulatedPose,
  type SimulatedFormQuality,
} from './poseSimulator';

function runSimulation(
  exercise: VisionExerciseId,
  durationSec: number,
  options: {
    mode?: VisionExerciseId | 'auto';
    quality?: SimulatedFormQuality;
    fps?: number;
    minFormScoreForCredit?: number;
  } = {}
): { frames: PoseAnalysisFrame[]; last: PoseAnalysisFrame } {
  const fps = options.fps ?? 30;
  const dt = 1 / fps;
  const analyzer = new PoseExerciseAnalyzer({
    mode: options.mode ?? 'auto',
    minFormScoreForCredit: options.minFormScoreForCredit ?? 70,
  });

  const frames: PoseAnalysisFrame[] = [];
  const totalFrames = Math.round(durationSec * fps);
  for (let i = 0; i <= totalFrames; i++) {
    const t = i * dt;
    const pose = generateSimulatedPose(exercise, t, options.quality ?? 'good');
    frames.push(analyzer.analyze(pose, dt));
  }

  return { frames, last: frames[frames.length - 1] };
}

describe('poseEngine math & visibility utilities', () => {
  it('calculates exact right, straight, and acute angles', () => {
    const origin: NormalizedLandmark = { x: 0, y: 0, z: 0 };
    const right: NormalizedLandmark = { x: 1, y: 0, z: 0 };
    const up: NormalizedLandmark = { x: 0, y: 1, z: 0 };
    const left: NormalizedLandmark = { x: -1, y: 0, z: 0 };
    const diag: NormalizedLandmark = { x: 1, y: 1, z: 0 };

    expect(calculateAngle(right, origin, up)).toBeCloseTo(90, 4);
    expect(calculateAngle(left, origin, right)).toBeCloseTo(180, 4);
    expect(calculateAngle(right, origin, diag)).toBeCloseTo(45, 4);
    expect(calculateAngle(right, origin, right)).toBeCloseTo(0, 4);
  });

  it('validates landmark visibility thresholds cleanly', () => {
    const visible: NormalizedLandmark = { x: 0.5, y: 0.5, z: 0, visibility: 0.9 };
    const occluded: NormalizedLandmark = { x: 0.5, y: 0.5, z: 0, visibility: 0.1 };
    const noVisField: NormalizedLandmark = { x: 0.5, y: 0.5, z: 0 };

    expect(isLandmarkVisible(visible, 0.35)).toBe(true);
    expect(isLandmarkVisible(occluded, 0.35)).toBe(false);
    expect(isLandmarkVisible(noVisField, 0.35)).toBe(true);
    expect(isLandmarkVisible(undefined)).toBe(false);
    expect(areLandmarksVisible([visible, occluded, noVisField], [0, 2])).toBe(true);
    expect(areLandmarksVisible([visible, occluded, noVisField], [0, 1])).toBe(false);
  });

  it('poseSimulator generates 33 valid normalized landmarks and exports skeleton connections', () => {
    expect(POSE_CONNECTIONS.length).toBeGreaterThan(20);
    const exercises: VisionExerciseId[] = [
      'pushups',
      'squats',
      'lunges',
      'jumping_jacks',
      'plank',
      'bicep_curls',
      'shoulder_press',
    ];
    for (const ex of exercises) {
      const landmarks = generateSimulatedPose(ex, 0.75, 'good');
      expect(landmarks).toHaveLength(33);
      for (const lm of landmarks) {
        expect(Number.isFinite(lm.x)).toBe(true);
        expect(Number.isFinite(lm.y)).toBe(true);
        expect(lm.visibility).toBeGreaterThan(0.9);
      }
    }
  });
});

describe('PoseExerciseAnalyzer auto-recognition across vision exercises', () => {
  const autoDetectCases: VisionExerciseId[] = [
    'pushups',
    'squats',
    'lunges',
    'jumping_jacks',
    'plank',
    'bicep_curls',
    'shoulder_press',
  ];

  for (const exercise of autoDetectCases) {
    it(`auto-detects ${exercise} accurately from simulated pose frames`, () => {
      const { last } = runSimulation(exercise, 4.5, { mode: 'auto', quality: 'good' });
      expect(last.detectedExercise).toBe(exercise);
      expect(last.activeExercise).toBe(exercise);
      expect(last.detectionConfidence).toBeGreaterThan(0.5);
    });
  }
});

describe('PoseExerciseAnalyzer rep counting & form validation', () => {
  it('accurately counts good-form pushups with high form score', () => {
    // 2.0s per pushup rep -> 6.2s should cleanly complete 3 reps
    const { last } = runSimulation('pushups', 6.2, {
      mode: 'pushups',
      quality: 'good',
    });

    expect(last.repCount).toBe(3);
    expect(last.validRepCount).toBe(3);
    expect(last.averageFormScore).toBeGreaterThanOrEqual(92);
    expect(last.issues.filter((i) => i.severity === 'fault')).toHaveLength(0);
  });

  it('accurately counts good-form squats with high form score', () => {
    // 2.0s per squat rep -> 6.2s should cleanly complete 3 reps
    const { last } = runSimulation('squats', 6.2, {
      mode: 'squats',
      quality: 'good',
    });

    expect(last.repCount).toBe(3);
    expect(last.validRepCount).toBe(3);
    expect(last.averageFormScore).toBeGreaterThanOrEqual(92);
  });

  it('counts good-form lunges, jumping jacks, bicep curls, and shoulder presses', () => {
    const lungeRes = runSimulation('lunges', 6.8, { mode: 'lunges', quality: 'good' });
    expect(lungeRes.last.validRepCount).toBeGreaterThanOrEqual(2);
    expect(lungeRes.last.averageFormScore).toBeGreaterThanOrEqual(90);

    const jjRes = runSimulation('jumping_jacks', 4.2, { mode: 'jumping_jacks', quality: 'good' });
    expect(jjRes.last.validRepCount).toBeGreaterThanOrEqual(2);
    expect(jjRes.last.averageFormScore).toBeGreaterThanOrEqual(90);

    const curlRes = runSimulation('bicep_curls', 5.8, { mode: 'bicep_curls', quality: 'good' });
    expect(curlRes.last.validRepCount).toBeGreaterThanOrEqual(2);
    expect(curlRes.last.averageFormScore).toBeGreaterThanOrEqual(90);

    const pressRes = runSimulation('shoulder_press', 6.2, {
      mode: 'shoulder_press',
      quality: 'good',
    });
    expect(pressRes.last.validRepCount).toBeGreaterThanOrEqual(2);
    expect(pressRes.last.averageFormScore).toBeGreaterThanOrEqual(90);
  });

  it('detects hip sag faults and rejects low-form pushup reps', () => {
    const { frames, last } = runSimulation('pushups', 6.2, {
      mode: 'pushups',
      quality: 'faulty',
      minFormScoreForCredit: 70,
    });

    const sagIssues = frames.flatMap((f) => f.issues).filter((i) => i.code === 'PUSHUP_HIP_SAG');
    expect(sagIssues.length).toBeGreaterThan(10);
    expect(sagIssues[0].affectedJoints).toEqual(expect.arrayContaining([11, 23, 27]));

    const rejectedFrames = frames.filter((f) => f.repWasRejectedForForm);
    expect(rejectedFrames.length).toBeGreaterThanOrEqual(2);
    expect(last.repCount).toBeGreaterThanOrEqual(2);
    expect(last.validRepCount).toBe(0);
    expect(last.averageFormScore).toBeLessThan(70);
  });

  it('detects shallow depth & torso lean faults and rejects low-form squat reps', () => {
    const { frames, last } = runSimulation('squats', 6.2, {
      mode: 'squats',
      quality: 'faulty',
      minFormScoreForCredit: 70,
    });

    const allIssues = frames.flatMap((f) => f.issues);
    expect(allIssues.some((i) => i.code === 'SQUAT_TORSO_LEAN')).toBe(true);
    expect(allIssues.some((i) => i.code === 'SQUAT_SHALLOW_DEPTH')).toBe(true);

    const rejectedFrames = frames.filter((f) => f.repWasRejectedForForm);
    expect(rejectedFrames.length).toBeGreaterThanOrEqual(2);
    expect(last.repCount).toBeGreaterThanOrEqual(2);
    expect(last.validRepCount).toBe(0);
  });

  it('detects momentum swing in faulty bicep curls and rejects reps', () => {
    const { frames, last } = runSimulation('bicep_curls', 5.8, {
      mode: 'bicep_curls',
      quality: 'faulty',
      minFormScoreForCredit: 70,
    });

    const allIssues = frames.flatMap((f) => f.issues);
    expect(allIssues.some((i) => i.code === 'CURL_ELBOW_SWING')).toBe(true);
    expect(last.repCount).toBeGreaterThanOrEqual(2);
    expect(last.validRepCount).toBe(0);
  });

  it('advances plank hold timer during good form and pauses/flags during faulty hip sag', () => {
    const analyzer = new PoseExerciseAnalyzer({
      mode: 'plank',
      minFormScoreForCredit: 70,
    });
    const dt = 1 / 30;

    // 2.0s of clean plank -> holdSeconds should advance ~2.0s
    let goodFrame!: PoseAnalysisFrame;
    for (let i = 0; i < 60; i++) {
      goodFrame = analyzer.analyze(generateSimulatedPose('plank', i * dt, 'good'), dt);
    }
    expect(goodFrame.phase).toBe('HOLDING');
    expect(goodFrame.formScore).toBeGreaterThanOrEqual(92);
    expect(goodFrame.holdSeconds).toBeGreaterThan(1.85);
    expect(goodFrame.issues.filter((i) => i.severity === 'fault')).toHaveLength(0);

    const holdAfterGood = goodFrame.holdSeconds;

    // 2.0s of sagging plank -> timer MUST pause and flag PLANK_HIP_SAG fault
    let badFrame!: PoseAnalysisFrame;
    for (let i = 60; i < 120; i++) {
      badFrame = analyzer.analyze(generateSimulatedPose('plank', i * dt, 'faulty'), dt);
    }
    expect(badFrame.phase).toBe('HOLDING');
    expect(badFrame.formScore).toBeLessThan(70);
    expect(badFrame.issues.some((i) => i.code === 'PLANK_HIP_SAG' && i.severity === 'fault')).toBe(
      true
    );
    expect(badFrame.holdSeconds).toBeCloseTo(holdAfterGood, 2);
  });
});
