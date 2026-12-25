import type {
  FormIssue,
  FormSeverity,
  NormalizedLandmark,
  PoseAnalysisFrame,
  RepPhase,
  VisionExerciseId,
} from '../types/ironlock';

/** Standard MediaPipe Pose 33-landmark indices */
export const LANDMARK = {
  NOSE: 0,
  LEFT_EYE_INNER: 1,
  LEFT_EYE: 2,
  LEFT_EYE_OUTER: 3,
  RIGHT_EYE_INNER: 4,
  RIGHT_EYE: 5,
  RIGHT_EYE_OUTER: 6,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  MOUTH_LEFT: 9,
  MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_PINKY: 17,
  RIGHT_PINKY: 18,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_THUMB: 21,
  RIGHT_THUMB: 22,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const;

export const ALL_VISION_EXERCISES: readonly VisionExerciseId[] = [
  'pushups',
  'squats',
  'lunges',
  'jumping_jacks',
  'plank',
  'bicep_curls',
  'shoulder_press',
] as const;

/**
 * Calculates the interior 2D angle (in degrees, 0..180) at vertex `b`
 * formed by segments `b -> a` and `b -> c`.
 */
export function calculateAngle(
  a: NormalizedLandmark,
  b: NormalizedLandmark,
  c: NormalizedLandmark
): number {
  const bax = a.x - b.x;
  const bay = a.y - b.y;
  const bcx = c.x - b.x;
  const bcy = c.y - b.y;

  const magBA = Math.hypot(bax, bay);
  const magBC = Math.hypot(bcx, bcy);
  if (magBA < 1e-6 || magBC < 1e-6) {
    return 180;
  }

  const cosTheta = Math.max(-1, Math.min(1, (bax * bcx + bay * bcy) / (magBA * magBC)));
  return (Math.acos(cosTheta) * 180) / Math.PI;
}

/** Returns true if a single landmark is present and exceeds minimum visibility confidence */
export function isLandmarkVisible(
  landmark: NormalizedLandmark | undefined,
  minVisibility = 0.35
): boolean {
  if (!landmark) return false;
  if (!Number.isFinite(landmark.x) || !Number.isFinite(landmark.y)) return false;
  return landmark.visibility === undefined || landmark.visibility >= minVisibility;
}

/** Returns true if all specified landmark indices are present and visible */
export function areLandmarksVisible(
  landmarks: NormalizedLandmark[],
  indices: number[],
  minVisibility = 0.35
): boolean {
  for (const idx of indices) {
    if (!isLandmarkVisible(landmarks[idx], minVisibility)) {
      return false;
    }
  }
  return true;
}

function midpoint(a: NormalizedLandmark, b: NormalizedLandmark): NormalizedLandmark {
  return {
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
    z: (a.z + b.z) * 0.5,
    visibility: Math.min(a.visibility ?? 1, b.visibility ?? 1),
  };
}

function distance2D(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

interface FrameFeatures {
  dt: number;
  torsoAngle: number; // 0 = upright, 90 = horizontal
  torsoLength: number;
  shoulderWidth: number;
  leftElbow: number;
  rightElbow: number;
  avgElbow: number;
  leftKnee: number;
  rightKnee: number;
  avgKnee: number;
  minKnee: number;
  maxKnee: number;
  kneeYDiff: number;
  leftHipAlignment: number;
  rightHipAlignment: number;
  avgHipAlignment: number;
  leftUpperArmAngle: number; // hip-shoulder-elbow
  rightUpperArmAngle: number;
  avgUpperArmAngle: number;
  avgUpperArmFromVertical: number; // shoulder->elbow angle relative to straight down
  avgWristY: number;
  avgElbowY: number;
  avgShoulderY: number;
  avgHipY: number;
  noseY: number;
  ankleSpread: number;
  ankleSpreadRatio: number; // ankleSpread / referenceScale
  ankleSplitOverTorso: number;
  kneeDistRatio: number; // kneeXDist / ankleXDist (for valgus)
  hipLineDeviation: number; // positive = sagging downward (+y), negative = piking upward (-y)
}

function extractFeatures(landmarks: NormalizedLandmark[], dt: number): FrameFeatures | null {
  if (landmarks.length < 29) return null;

  const lShoulder = landmarks[LANDMARK.LEFT_SHOULDER];
  const rShoulder = landmarks[LANDMARK.RIGHT_SHOULDER];
  const lElbow = landmarks[LANDMARK.LEFT_ELBOW];
  const rElbow = landmarks[LANDMARK.RIGHT_ELBOW];
  const lWrist = landmarks[LANDMARK.LEFT_WRIST];
  const rWrist = landmarks[LANDMARK.RIGHT_WRIST];
  const lHip = landmarks[LANDMARK.LEFT_HIP];
  const rHip = landmarks[LANDMARK.RIGHT_HIP];
  const lKnee = landmarks[LANDMARK.LEFT_KNEE];
  const rKnee = landmarks[LANDMARK.RIGHT_KNEE];
  const lAnkle = landmarks[LANDMARK.LEFT_ANKLE];
  const rAnkle = landmarks[LANDMARK.RIGHT_ANKLE];
  const nose = landmarks[LANDMARK.NOSE];

  if (
    !areLandmarksVisible(landmarks, [
      LANDMARK.LEFT_SHOULDER,
      LANDMARK.RIGHT_SHOULDER,
      LANDMARK.LEFT_HIP,
      LANDMARK.RIGHT_HIP,
    ], 0.2)
  ) {
    return null;
  }

  const shoulderMid = midpoint(lShoulder, rShoulder);
  const hipMid = midpoint(lHip, rHip);
  const ankleMid = midpoint(lAnkle, rAnkle);

  const torsoDx = Math.abs(shoulderMid.x - hipMid.x);
  const torsoDy = Math.abs(hipMid.y - shoulderMid.y);
  const torsoAngle = (Math.atan2(torsoDx, Math.max(1e-5, torsoDy)) * 180) / Math.PI;
  const torsoLength = Math.max(0.08, distance2D(shoulderMid, hipMid));
  const shoulderWidth = distance2D(lShoulder, rShoulder);

  const leftElbowVisible = areLandmarksVisible(landmarks, [11, 13, 15], 0.25);
  const rightElbowVisible = areLandmarksVisible(landmarks, [12, 14, 16], 0.25);
  const leftElbow = leftElbowVisible ? calculateAngle(lShoulder, lElbow, lWrist) : 170;
  const rightElbow = rightElbowVisible ? calculateAngle(rShoulder, rElbow, rWrist) : 170;
  const avgElbow =
    leftElbowVisible && rightElbowVisible
      ? (leftElbow + rightElbow) * 0.5
      : leftElbowVisible
      ? leftElbow
      : rightElbow;

  const leftKneeVisible = areLandmarksVisible(landmarks, [23, 25, 27], 0.25);
  const rightKneeVisible = areLandmarksVisible(landmarks, [24, 26, 28], 0.25);
  const leftKnee = leftKneeVisible ? calculateAngle(lHip, lKnee, lAnkle) : 175;
  const rightKnee = rightKneeVisible ? calculateAngle(rHip, rKnee, rAnkle) : 175;
  const avgKnee =
    leftKneeVisible && rightKneeVisible
      ? (leftKnee + rightKnee) * 0.5
      : leftKneeVisible
      ? leftKnee
      : rightKnee;
  const minKnee = Math.min(leftKnee, rightKnee);
  const maxKnee = Math.max(leftKnee, rightKnee);
  const kneeYDiff = Math.abs(lKnee.y - rKnee.y);

  const leftHipAlignment = calculateAngle(lShoulder, lHip, lAnkle);
  const rightHipAlignment = calculateAngle(rShoulder, rHip, rAnkle);
  const avgHipAlignment = (leftHipAlignment + rightHipAlignment) * 0.5;

  const leftUpperArmAngle = calculateAngle(lHip, lShoulder, lElbow);
  const rightUpperArmAngle = calculateAngle(rHip, rShoulder, rElbow);
  const avgUpperArmAngle = (leftUpperArmAngle + rightUpperArmAngle) * 0.5;
  const lArmVert =
    (Math.atan2(Math.abs(lElbow.x - lShoulder.x), Math.max(1e-5, lElbow.y - lShoulder.y)) * 180) /
    Math.PI;
  const rArmVert =
    (Math.atan2(Math.abs(rElbow.x - rShoulder.x), Math.max(1e-5, rElbow.y - rShoulder.y)) * 180) /
    Math.PI;
  const avgUpperArmFromVertical = (lArmVert + rArmVert) * 0.5;

  const avgWristY = (lWrist.y + rWrist.y) * 0.5;
  const avgElbowY = (lElbow.y + rElbow.y) * 0.5;
  const avgShoulderY = shoulderMid.y;
  const avgHipY = hipMid.y;
  const noseY = isLandmarkVisible(nose, 0.2) ? nose.y : avgShoulderY - torsoLength * 0.45;

  const ankleSpread = distance2D(lAnkle, rAnkle);
  // Reference scale avoids distortion in side view where shoulderWidth collapses
  const refScale = Math.max(shoulderWidth, torsoLength * 0.65);
  const ankleSpreadRatio = ankleSpread / Math.max(0.06, refScale);
  const ankleSplitOverTorso = ankleSpread / torsoLength;

  const kneeXDist = Math.abs(lKnee.x - rKnee.x);
  const ankleXDist = Math.abs(lAnkle.x - rAnkle.x);
  const kneeDistRatio = ankleXDist > 0.05 ? kneeXDist / ankleXDist : 1;

  // Compute expected hip y on the straight line between shoulderMid and ankleMid
  const totalDx = ankleMid.x - shoulderMid.x;
  const t =
    Math.abs(totalDx) > 0.05
      ? clamp((hipMid.x - shoulderMid.x) / totalDx, 0, 1)
      : 0.5;
  const expectedHipY = shoulderMid.y + t * (ankleMid.y - shoulderMid.y);
  // Positive = hip is below the shoulder-ankle line (sagging toward floor)
  // Negative = hip is above the shoulder-ankle line (piking upward)
  const hipLineDeviation = hipMid.y - expectedHipY;

  return {
    dt,
    torsoAngle,
    torsoLength,
    shoulderWidth,
    leftElbow,
    rightElbow,
    avgElbow,
    leftKnee,
    rightKnee,
    avgKnee,
    minKnee,
    maxKnee,
    kneeYDiff,
    leftHipAlignment,
    rightHipAlignment,
    avgHipAlignment,
    leftUpperArmAngle,
    rightUpperArmAngle,
    avgUpperArmAngle,
    avgUpperArmFromVertical,
    avgWristY,
    avgElbowY,
    avgShoulderY,
    avgHipY,
    noseY,
    ankleSpread,
    ankleSpreadRatio,
    ankleSplitOverTorso,
    kneeDistRatio,
    hipLineDeviation,
  };
}

export interface PoseAnalyzerOptions {
  mode?: VisionExerciseId | 'auto';
  minFormScoreForCredit?: number;
}

interface RepCycleTracker {
  phase: RepPhase;
  minPrimaryAngle: number;
  maxPrimaryAngle: number;
  minFormScoreInRep: number;
  formScoreSumInRep: number;
  formScoreSamplesInRep: number;
  worstIssuesInRep: Map<string, FormIssue>;
  reachedPeak: boolean;
  /** Used by jumping jacks to track peak open metrics */
  peakWristOverhead: boolean;
  peakAnkleSpreadRatio: number;
}

function createInitialCycleTracker(): RepCycleTracker {
  return {
    phase: 'IDLE',
    minPrimaryAngle: 180,
    maxPrimaryAngle: 0,
    minFormScoreInRep: 100,
    formScoreSumInRep: 0,
    formScoreSamplesInRep: 0,
    worstIssuesInRep: new Map(),
    reachedPeak: false,
    peakWristOverhead: false,
    peakAnkleSpreadRatio: 0,
  };
}

/**
 * Pure TypeScript biomechanical pose analyzer working on 33 MediaPipe NormalizedLandmark points.
 * Supports Auto-Detect Exercise mode ('auto') and Manual target exercise mode across all 7 vision exercises.
 */
export class PoseExerciseAnalyzer {
  private mode: VisionExerciseId | 'auto';
  private minFormScoreForCredit: number;

  private history: FrameFeatures[] = [];
  private readonly maxHistoryFrames = 55;

  private smoothedDetectionScores: Record<VisionExerciseId, number> = {
    pushups: 0,
    squats: 0,
    lunges: 0,
    jumping_jacks: 0,
    plank: 0,
    bicep_curls: 0,
    shoulder_press: 0,
  };

  private detectedExercise: VisionExerciseId | null = null;
  private detectionConfidence = 0;
  private activeExercise: VisionExerciseId | null = null;
  private candidateExercise: VisionExerciseId | null = null;
  private candidateStableFrames = 0;

  private cycle: RepCycleTracker = createInitialCycleTracker();
  private repCount = 0;
  private validRepCount = 0;
  private holdSeconds = 0;
  private totalFormScoreSum = 0;
  private totalFormScoreCount = 0;
  private lastRepScore: number | null = null;
  private smoothedFormScore = 100;

  constructor(options: PoseAnalyzerOptions = {}) {
    this.mode = options.mode ?? 'auto';
    this.minFormScoreForCredit = options.minFormScoreForCredit ?? 70;
    this.activeExercise = this.mode === 'auto' ? null : this.mode;
  }

  public setMode(mode: VisionExerciseId | 'auto'): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.activeExercise = mode === 'auto' ? this.detectedExercise : mode;
    this.resetSessionCounters();
  }

  public getMode(): VisionExerciseId | 'auto' {
    return this.mode;
  }

  public setMinFormScoreForCredit(score: number): void {
    this.minFormScoreForCredit = clamp(score, 0, 100);
  }

  public getMinFormScoreForCredit(): number {
    return this.minFormScoreForCredit;
  }

  public reset(): void {
    this.history = [];
    for (const ex of ALL_VISION_EXERCISES) {
      this.smoothedDetectionScores[ex] = 0;
    }
    this.detectedExercise = null;
    this.detectionConfidence = 0;
    this.activeExercise = this.mode === 'auto' ? null : this.mode;
    this.candidateExercise = null;
    this.candidateStableFrames = 0;
    this.resetSessionCounters();
  }

  private resetSessionCounters(): void {
    this.cycle = createInitialCycleTracker();
    this.repCount = 0;
    this.validRepCount = 0;
    this.holdSeconds = 0;
    this.totalFormScoreSum = 0;
    this.totalFormScoreCount = 0;
    this.lastRepScore = null;
    this.smoothedFormScore = 100;
  }

  /**
   * Analyzes a single 33-keypoint pose frame and updates FSM rep counts,
   * hold seconds, auto-detection, and real-time form correction issues.
   */
  public analyze(landmarks: NormalizedLandmark[], deltaSec = 1 / 30): PoseAnalysisFrame {
    const dt = clamp(deltaSec, 0.001, 0.25);
    const features = extractFeatures(landmarks, dt);

    if (!features) {
      return {
        detectedExercise: this.detectedExercise,
        detectionConfidence: this.detectionConfidence,
        activeExercise: this.activeExercise,
        phase: 'IDLE',
        repCount: this.repCount,
        validRepCount: this.validRepCount,
        holdSeconds: Number(this.holdSeconds.toFixed(2)),
        formScore: Math.round(this.smoothedFormScore),
        averageFormScore: this.getAverageFormScore(),
        jointAngles: {},
        issues: [
          {
            code: 'LOW_VISIBILITY',
            message: 'Step back so your full body is clearly visible in frame.',
            voiceCue: 'Step back into frame',
            severity: 'warning',
            affectedJoints: [11, 12, 23, 24],
          },
        ],
        repJustCompleted: false,
        repWasRejectedForForm: false,
        lastRepScore: this.lastRepScore,
      };
    }

    this.history.push(features);
    if (this.history.length > this.maxHistoryFrames) {
      this.history.shift();
    }

    // 1. Auto-detect exercise from rolling history
    this.updateAutoDetection();

    if (this.mode === 'auto') {
      if (
        this.detectedExercise &&
        this.detectionConfidence >= 0.48 &&
        this.detectedExercise !== this.activeExercise
      ) {
        if (this.candidateExercise === this.detectedExercise) {
          this.candidateStableFrames += 1;
        } else {
          this.candidateExercise = this.detectedExercise;
          this.candidateStableFrames = 1;
        }

        const requiredFrames = this.activeExercise === null ? 2 : 5;
        if (this.candidateStableFrames >= requiredFrames) {
          const prevEx = this.activeExercise;
          this.activeExercise = this.detectedExercise;
          this.candidateStableFrames = 0;

          // If transitioning from provisional plank to pushups on initial descent,
          // clear any tiny provisional plank hold so counters stay clean.
          if (prevEx === 'plank' && this.activeExercise === 'pushups' && this.holdSeconds < 2) {
            this.holdSeconds = 0;
          }
          // Preserve partial cycle if switching from plank -> pushups mid-descent
          if (!(prevEx === 'plank' && this.activeExercise === 'pushups')) {
            this.cycle = createInitialCycleTracker();
          } else {
            this.cycle = createInitialCycleTracker();
            if (features.avgElbow < 145) {
              this.cycle.phase = 'ECCENTRIC';
              this.cycle.minPrimaryAngle = features.avgElbow;
            }
          }
        }
      } else {
        this.candidateStableFrames = 0;
      }
    } else {
      this.activeExercise = this.mode;
    }

    const target = this.activeExercise;
    const jointAngles: Record<string, number> = {
      leftElbow: Math.round(features.leftElbow),
      rightElbow: Math.round(features.rightElbow),
      leftKnee: Math.round(features.leftKnee),
      rightKnee: Math.round(features.rightKnee),
      hipAlignment: Math.round(features.avgHipAlignment),
      torsoLean: Math.round(features.torsoAngle),
    };

    if (!target) {
      return {
        detectedExercise: this.detectedExercise,
        detectionConfidence: Number(this.detectionConfidence.toFixed(2)),
        activeExercise: null,
        phase: 'IDLE',
        repCount: this.repCount,
        validRepCount: this.validRepCount,
        holdSeconds: Number(this.holdSeconds.toFixed(2)),
        formScore: 100,
        averageFormScore: this.getAverageFormScore(),
        jointAngles,
        issues: [],
        repJustCompleted: false,
        repWasRejectedForForm: false,
        lastRepScore: this.lastRepScore,
      };
    }

    // 2. Evaluate exercise-specific FSM + form correction
    const evalResult = this.evaluateExercise(target, features, dt);

    // Smooth instantaneous form score for readable HUD gauge
    this.smoothedFormScore =
      this.totalFormScoreCount === 0
        ? evalResult.instantFormScore
        : this.smoothedFormScore * 0.65 + evalResult.instantFormScore * 0.35;

    const displayedFormScore = Math.round(clamp(evalResult.instantFormScore, 0, 100));
    this.totalFormScoreSum += displayedFormScore;
    this.totalFormScoreCount += 1;

    return {
      detectedExercise: this.detectedExercise,
      detectionConfidence: Number(this.detectionConfidence.toFixed(2)),
      activeExercise: target,
      phase: this.cycle.phase,
      repCount: this.repCount,
      validRepCount: this.validRepCount,
      holdSeconds: Number(this.holdSeconds.toFixed(2)),
      formScore: displayedFormScore,
      averageFormScore: this.getAverageFormScore(),
      jointAngles,
      issues: evalResult.issues,
      repJustCompleted: evalResult.repJustCompleted,
      repWasRejectedForForm: evalResult.repWasRejectedForForm,
      lastRepScore: this.lastRepScore,
    };
  }

  private getAverageFormScore(): number {
    if (this.totalFormScoreCount === 0) return 100;
    return Math.round(this.totalFormScoreSum / this.totalFormScoreCount);
  }

  /**
   * Computes rolling-window biomechanical scores for all 7 exercises so auto-detect
   * accurately identifies orientation, stance, overhead wrist height, elbow vs knee
   * angular velocity, and isometric plank stability.
   */
  private updateAutoDetection(): void {
    const n = this.history.length;
    if (n === 0) return;

    let sumTorsoAngle = 0;
    let minElbow = 180;
    let maxElbow = 0;
    let minKnee = 180;
    let maxKnee = 0;
    let minAvgKnee = 180;
    let maxAvgKnee = 0;
    let maxKneeYDiff = 0;
    let maxAnkleSpreadRatio = 0;
    let minAnkleSpreadRatio = 99;
    let maxAnkleSplitOverTorso = 0;
    let minWristY = 1;
    let maxWristY = 0;
    let sumShoulderY = 0;
    let sumElbowY = 0;
    let sumNoseY = 0;
    let sumTorsoLen = 0;
    let elbowDeltaSum = 0;
    let kneeDeltaSum = 0;

    for (let i = 0; i < n; i++) {
      const f = this.history[i];
      sumTorsoAngle += f.torsoAngle;
      if (f.avgElbow < minElbow) minElbow = f.avgElbow;
      if (f.avgElbow > maxElbow) maxElbow = f.avgElbow;
      if (f.minKnee < minKnee) minKnee = f.minKnee;
      if (f.maxKnee > maxKnee) maxKnee = f.maxKnee;
      if (f.avgKnee < minAvgKnee) minAvgKnee = f.avgKnee;
      if (f.avgKnee > maxAvgKnee) maxAvgKnee = f.avgKnee;
      if (f.kneeYDiff > maxKneeYDiff) maxKneeYDiff = f.kneeYDiff;
      if (f.ankleSpreadRatio > maxAnkleSpreadRatio) maxAnkleSpreadRatio = f.ankleSpreadRatio;
      if (f.ankleSpreadRatio < minAnkleSpreadRatio) minAnkleSpreadRatio = f.ankleSpreadRatio;
      if (f.ankleSplitOverTorso > maxAnkleSplitOverTorso) {
        maxAnkleSplitOverTorso = f.ankleSplitOverTorso;
      }
      if (f.avgWristY < minWristY) minWristY = f.avgWristY;
      if (f.avgWristY > maxWristY) maxWristY = f.avgWristY;
      sumShoulderY += f.avgShoulderY;
      sumElbowY += f.avgElbowY;
      sumNoseY += f.noseY;
      sumTorsoLen += f.torsoLength;

      if (i > 0) {
        const prev = this.history[i - 1];
        elbowDeltaSum += Math.abs(f.avgElbow - prev.avgElbow);
        kneeDeltaSum += Math.abs(f.minKnee - prev.minKnee);
      }
    }

    const meanTorsoAngle = sumTorsoAngle / n;
    const meanShoulderY = sumShoulderY / n;
    const meanElbowY = sumElbowY / n;
    const meanNoseY = sumNoseY / n;
    const meanTorsoLen = Math.max(0.08, sumTorsoLen / n);

    const elbowRange = maxElbow - minElbow;
    const kneeRange = maxKnee - minKnee;
    const avgKneeRange = maxAvgKnee - minAvgKnee;
    const wristYRange = maxWristY - minWristY;
    const ankleSpreadRange = maxAnkleSpreadRatio - minAnkleSpreadRatio;
    const elbowVel = n > 1 ? elbowDeltaSum / (n - 1) : 0;
    const kneeVel = n > 1 ? kneeDeltaSum / (n - 1) : 0;

    const isHorizontal = meanTorsoAngle >= 46;
    const wristsGoOverhead = minWristY < meanNoseY + 0.03 || minWristY < meanShoulderY - 0.06;
    const elbowsLowByRibs = meanElbowY - meanShoulderY > meanTorsoLen * 0.35;
    const elbowsHighNearShoulder = meanElbowY - meanShoulderY < meanTorsoLen * 0.25;

    const raw: Record<VisionExerciseId, number> = {
      pushups: 0,
      squats: 0,
      lunges: 0,
      jumping_jacks: 0,
      plank: 0,
      bicep_curls: 0,
      shoulder_press: 0,
    };

    if (isHorizontal) {
      // Horizontal domain: pushups vs plank
      const horizontalBonus = clamp((meanTorsoAngle - 42) / 30, 0.3, 1);

      // Pushups: dynamic elbow flexion/extension while horizontal
      const elbowMotionScore = clamp((elbowRange - 12) / 45, 0, 1);
      const elbowVelScore = clamp((elbowVel - 0.4) / 2.5, 0, 1);
      raw.pushups = horizontalBonus * (0.65 * elbowMotionScore + 0.35 * elbowVelScore);

      // Plank: horizontal and statically stable (minimal elbow/knee motion)
      const staticStability = 1 - clamp((elbowRange - 6) / 22, 0, 1);
      const lowVel = 1 - clamp((elbowVel - 0.35) / 1.5, 0, 1);
      raw.plank = horizontalBonus * (0.6 * staticStability + 0.4 * lowVel);
    } else {
      // Upright domain: squats, lunges, jumping_jacks, bicep_curls, shoulder_press
      const uprightBonus = clamp((50 - meanTorsoAngle) / 35, 0.3, 1);

      // 1. Jumping Jacks: wide ankle oscillation + overhead wrists + large wrist sweep + straight knees
      const jjAnkle = clamp((maxAnkleSpreadRatio - 1.25) / 0.7, 0, 1);
      const jjAnkleOsc = clamp(ankleSpreadRange / 0.55, 0, 1);
      const jjWristSweep = clamp(wristYRange / 0.28, 0, 1);
      const jjOverhead = wristsGoOverhead ? 1 : clamp((meanShoulderY - minWristY + 0.05) / 0.12, 0, 0.4);
      const jjStraightKnees = minAvgKnee > 132 ? 1 : 0.2;
      raw.jumping_jacks =
        uprightBonus *
        jjStraightKnees *
        (0.3 * jjAnkle + 0.25 * jjAnkleOsc + 0.25 * jjWristSweep + 0.2 * jjOverhead);

      // 2. Lower-body knee flexion exercises (Squats vs Lunges)
      const kneeDepthScore = clamp((155 - minKnee) / 55, 0, 1);
      const kneeMotionScore = clamp((Math.max(kneeRange, avgKneeRange) - 10) / 45, 0, 1);
      const kneeDominant = kneeVel >= elbowVel * 0.4 || minKnee < 135 ? 1 : 0.4;
      const lowerBodyBase = uprightBonus * kneeDominant * (0.55 * kneeDepthScore + 0.45 * kneeMotionScore);

      // Split stance / asymmetric knee drop distinguishes Lunges from Squats
      const isSplitStance =
        maxKneeYDiff > 0.065 || maxAnkleSplitOverTorso > 1.1;
      const lungeSplitFactor = clamp(
        Math.max((maxKneeYDiff - 0.04) / 0.1, (maxAnkleSplitOverTorso - 0.9) / 0.5),
        0,
        1
      );

      if (lowerBodyBase > 0.1) {
        raw.lunges = lowerBodyBase * (isSplitStance ? 0.55 + 0.45 * lungeSplitFactor : 0.15 * lungeSplitFactor);
        raw.squats = lowerBodyBase * (isSplitStance ? Math.max(0.1, 1 - lungeSplitFactor) : 0.95);
      }

      // 3. Upper-body standing arm exercises (Bicep Curls vs Shoulder Press)
      const standingStraightLegs = minAvgKnee > 138 && kneeRange < 26 ? 1 : 0.15;
      const feetSteady = ankleSpreadRange < 0.4 ? 1 : 0.2;
      const armMotion = clamp((elbowRange - 14) / 50, 0, 1);
      const armVelScore = clamp((elbowVel - 0.4) / 2.4, 0, 1);
      const armBase =
        uprightBonus * standingStraightLegs * feetSteady * (0.65 * armMotion + 0.35 * armVelScore);

      // Shoulder Press: overhead wrists + elevated elbows + wrists stay above/near shoulders
      const pressOverhead = wristsGoOverhead ? 1 : 0.15;
      const pressHighElbows = elbowsHighNearShoulder ? 1 : 0.25;
      const pressNoLowDrop = maxWristY < meanShoulderY + meanTorsoLen * 0.45 ? 1 : 0.3;
      raw.shoulder_press = armBase * (0.45 * pressOverhead + 0.35 * pressHighElbows + 0.2 * pressNoLowDrop);

      // Bicep Curls: elbows pinned down near ribs + wrists stay below nose/head
      const curlLowElbows = elbowsLowByRibs ? 1 : 0.25;
      const curlBelowHead = minWristY > meanNoseY + 0.01 ? 1 : 0.1;
      const curlDeepFlexion = clamp((100 - minElbow) / 45, 0.2, 1);
      raw.bicep_curls = armBase * (0.45 * curlLowElbows + 0.35 * curlBelowHead + 0.2 * curlDeepFlexion);
    }

    // Smooth scores over time to eliminate single-frame jitter
    const alpha = n < 8 ? 0.45 : 0.22;
    let bestEx: VisionExerciseId = 'squats';
    let bestScore = -1;
    for (const ex of ALL_VISION_EXERCISES) {
      this.smoothedDetectionScores[ex] =
        this.smoothedDetectionScores[ex] * (1 - alpha) + raw[ex] * alpha;
      if (this.smoothedDetectionScores[ex] > bestScore) {
        bestScore = this.smoothedDetectionScores[ex];
        bestEx = ex;
      }
    }

    this.detectedExercise = bestScore >= 0.2 ? bestEx : this.detectedExercise;
    this.detectionConfidence = clamp(bestScore, 0, 0.99);
  }

  private evaluateExercise(
    exercise: VisionExerciseId,
    f: FrameFeatures,
    dt: number
  ): {
    instantFormScore: number;
    issues: FormIssue[];
    repJustCompleted: boolean;
    repWasRejectedForForm: boolean;
  } {
    switch (exercise) {
      case 'pushups':
        return this.evaluatePushups(f);
      case 'squats':
        return this.evaluateSquats(f);
      case 'lunges':
        return this.evaluateLunges(f);
      case 'jumping_jacks':
        return this.evaluateJumpingJacks(f);
      case 'plank':
        return this.evaluatePlank(f, dt);
      case 'bicep_curls':
        return this.evaluateBicepCurls(f);
      case 'shoulder_press':
        return this.evaluateShoulderPress(f);
    }
  }

  private recordRepSample(score: number, issues: FormIssue[]): void {
    this.cycle.formScoreSumInRep += score;
    this.cycle.formScoreSamplesInRep += 1;
    if (score < this.cycle.minFormScoreInRep) {
      this.cycle.minFormScoreInRep = score;
    }
    for (const issue of issues) {
      if (issue.severity !== 'optimal') {
        const existing = this.cycle.worstIssuesInRep.get(issue.code);
        if (!existing || (existing.severity === 'warning' && issue.severity === 'fault')) {
          this.cycle.worstIssuesInRep.set(issue.code, issue);
        }
      }
    }
  }

  private finalizeRep(extraPenalty = 0, extraIssue?: FormIssue): {
    repJustCompleted: boolean;
    repWasRejectedForForm: boolean;
    finalIssues: FormIssue[];
  } {
    const avgRepScore =
      this.cycle.formScoreSamplesInRep > 0
        ? this.cycle.formScoreSumInRep / this.cycle.formScoreSamplesInRep
        : 100;
    // Blend average and worst form in rep so severe mid-rep faults cannot be hidden
    const blended = avgRepScore * 0.6 + this.cycle.minFormScoreInRep * 0.4 - extraPenalty;
    const finalRepScore = Math.round(clamp(blended, 0, 100));

    this.repCount += 1;
    this.lastRepScore = finalRepScore;

    const finalIssues = Array.from(this.cycle.worstIssuesInRep.values());
    if (extraIssue) {
      finalIssues.push(extraIssue);
    }

    const rejected = finalRepScore < this.minFormScoreForCredit;
    if (!rejected) {
      this.validRepCount += 1;
    }

    // Reset rep-level accumulator for next rep
    this.cycle.minPrimaryAngle = 180;
    this.cycle.maxPrimaryAngle = 0;
    this.cycle.minFormScoreInRep = 100;
    this.cycle.formScoreSumInRep = 0;
    this.cycle.formScoreSamplesInRep = 0;
    this.cycle.worstIssuesInRep.clear();
    this.cycle.reachedPeak = false;
    this.cycle.peakWristOverhead = false;
    this.cycle.peakAnkleSpreadRatio = 0;

    return {
      repJustCompleted: true,
      repWasRejectedForForm: rejected,
      finalIssues,
    };
  }

  private evaluatePushups(f: FrameFeatures) {
    const issues: FormIssue[] = [];
    let score = 100;
    const elbow = f.avgElbow;

    // 1. Hip alignment check (sag or pike < 158°)
    if (f.avgHipAlignment < 158) {
      const isSag = f.hipLineDeviation >= 0;
      const severity: FormSeverity = f.avgHipAlignment < 152 ? 'fault' : 'warning';
      const penalty = Math.min(48, Math.round((162 - f.avgHipAlignment) * 2.2));
      score -= penalty;
      issues.push({
        code: isSag ? 'PUSHUP_HIP_SAG' : 'PUSHUP_HIP_PIKE',
        message: isSag
          ? `Hips sagging (${Math.round(f.avgHipAlignment)}°). Brace core & glutes into a straight line.`
          : `Hips piking too high (${Math.round(f.avgHipAlignment)}°). Lower hips inline with shoulders.`,
        voiceCue: isSag ? 'Tighten your core, stop letting hips sag' : 'Lower your hips into a straight plank',
        severity,
        affectedJoints: [11, 23, 27, 12, 24, 28],
      });
    }

    // 2. Elbow flare check when body is wide enough to observe flare & descending
    if (elbow < 140 && f.shoulderWidth > 0.14 && f.avgUpperArmAngle > 78) {
      score -= 16;
      issues.push({
        code: 'PUSHUP_ELBOW_FLARE',
        message: 'Elbows flaring wide. Tuck elbows ~45° toward ribs to protect shoulders.',
        voiceCue: 'Tuck your elbows closer to your ribs',
        severity: 'warning',
        affectedJoints: [11, 13, 12, 14],
      });
    }

    score = clamp(score, 0, 100);

    // 3. Rep FSM (top >= 155°, bottom <= 95°)
    let repJustCompleted = false;
    let repWasRejectedForForm = false;

    if (this.cycle.phase === 'IDLE') {
      if (elbow >= 150) {
        this.cycle.phase = 'READY';
      } else if (elbow < 145) {
        this.cycle.phase = 'ECCENTRIC';
        this.cycle.minPrimaryAngle = elbow;
      }
    } else if (this.cycle.phase === 'READY') {
      if (elbow < 145) {
        this.cycle.phase = 'ECCENTRIC';
        this.cycle.minPrimaryAngle = elbow;
        this.recordRepSample(score, issues);
      }
    } else if (this.cycle.phase === 'ECCENTRIC') {
      this.cycle.minPrimaryAngle = Math.min(this.cycle.minPrimaryAngle, elbow);
      this.recordRepSample(score, issues);
      if (elbow <= 95) {
        this.cycle.phase = 'BOTTOM';
        this.cycle.reachedPeak = true;
      } else if (elbow > this.cycle.minPrimaryAngle + 14 && this.cycle.minPrimaryAngle < 130) {
        // User reversed early without reaching <= 95° (shallow pushup)
        this.cycle.phase = 'CONCENTRIC';
      }
    } else if (this.cycle.phase === 'BOTTOM') {
      this.cycle.minPrimaryAngle = Math.min(this.cycle.minPrimaryAngle, elbow);
      this.recordRepSample(score, issues);
      if (elbow > 108) {
        this.cycle.phase = 'CONCENTRIC';
      }
    } else if (this.cycle.phase === 'CONCENTRIC') {
      this.recordRepSample(score, issues);
      if (elbow >= 152) {
        let depthPenalty = 0;
        let depthIssue: FormIssue | undefined;
        if (!this.cycle.reachedPeak && this.cycle.minPrimaryAngle > 95) {
          depthPenalty = Math.min(40, Math.round((this.cycle.minPrimaryAngle - 95) * 1.4));
          depthIssue = {
            code: 'PUSHUP_SHALLOW_DEPTH',
            message: `Shallow push-up (stopped at ${Math.round(this.cycle.minPrimaryAngle)}°). Lower chest until elbows reach 90°.`,
            voiceCue: 'Go lower to ninety degrees',
            severity: 'fault',
            affectedJoints: [11, 13, 15, 12, 14, 16],
          };
          issues.push(depthIssue);
          score = clamp(score - depthPenalty, 0, 100);
        }
        const done = this.finalizeRep(depthPenalty, depthIssue);
        repJustCompleted = done.repJustCompleted;
        repWasRejectedForForm = done.repWasRejectedForForm;
        this.cycle.phase = 'READY';
      }
    }

    return {
      instantFormScore: score,
      issues,
      repJustCompleted,
      repWasRejectedForForm,
    };
  }

  private evaluateSquats(f: FrameFeatures) {
    const issues: FormIssue[] = [];
    let score = 100;
    const knee = f.avgKnee;

    // 1. Excessive forward torso lean
    if (f.torsoAngle > 38) {
      const severity: FormSeverity = f.torsoAngle > 44 ? 'fault' : 'warning';
      const penalty = Math.min(42, Math.round((f.torsoAngle - 34) * 2.5));
      score -= penalty;
      issues.push({
        code: 'SQUAT_TORSO_LEAN',
        message: `Excessive forward lean (${Math.round(f.torsoAngle)}°). Keep chest proud and core braced.`,
        voiceCue: 'Keep your chest up',
        severity,
        affectedJoints: [11, 12, 23, 24],
      });
    }

    // 2. Knee valgus check (front-facing stance during descent)
    if (knee < 140 && f.shoulderWidth > 0.14 && f.kneeDistRatio < 0.74) {
      score -= 22;
      issues.push({
        code: 'SQUAT_KNEE_VALGUS',
        message: 'Knees caving inward (valgus). Drive knees outward over your toes.',
        voiceCue: 'Push your knees out',
        severity: 'fault',
        affectedJoints: [23, 25, 27, 24, 26, 28],
      });
    }

    score = clamp(score, 0, 100);

    // 3. Rep FSM (stand >= 158°, parallel <= 95°)
    let repJustCompleted = false;
    let repWasRejectedForForm = false;

    if (this.cycle.phase === 'IDLE') {
      if (knee >= 155) {
        this.cycle.phase = 'READY';
      } else if (knee < 148) {
        this.cycle.phase = 'ECCENTRIC';
        this.cycle.minPrimaryAngle = knee;
      }
    } else if (this.cycle.phase === 'READY') {
      if (knee < 148) {
        this.cycle.phase = 'ECCENTRIC';
        this.cycle.minPrimaryAngle = knee;
        this.recordRepSample(score, issues);
      }
    } else if (this.cycle.phase === 'ECCENTRIC') {
      this.cycle.minPrimaryAngle = Math.min(this.cycle.minPrimaryAngle, knee);
      this.recordRepSample(score, issues);
      if (knee <= 98) {
        this.cycle.phase = 'BOTTOM';
        this.cycle.reachedPeak = true;
      } else if (knee > this.cycle.minPrimaryAngle + 14 && this.cycle.minPrimaryAngle < 135) {
        // Reversed early -> shallow squat
        this.cycle.phase = 'CONCENTRIC';
        issues.push({
          code: 'SQUAT_SHALLOW_DEPTH',
          message: `Insufficient squat depth (${Math.round(this.cycle.minPrimaryAngle)}°). Drop hips to parallel (≤95°).`,
          voiceCue: 'Squat deeper to parallel',
          severity: 'fault',
          affectedJoints: [23, 25, 27, 24, 26, 28],
        });
      }
    } else if (this.cycle.phase === 'BOTTOM') {
      this.cycle.minPrimaryAngle = Math.min(this.cycle.minPrimaryAngle, knee);
      this.recordRepSample(score, issues);
      if (knee > 112) {
        this.cycle.phase = 'CONCENTRIC';
      }
    } else if (this.cycle.phase === 'CONCENTRIC') {
      this.recordRepSample(score, issues);
      if (!this.cycle.reachedPeak && this.cycle.minPrimaryAngle > 98) {
        score = clamp(score - 25, 0, 100);
        issues.push({
          code: 'SQUAT_SHALLOW_DEPTH',
          message: `Insufficient squat depth (${Math.round(this.cycle.minPrimaryAngle)}°). Drop hips to parallel (≤95°).`,
          voiceCue: 'Squat deeper to parallel',
          severity: 'fault',
          affectedJoints: [23, 25, 27, 24, 26, 28],
        });
      }
      if (knee >= 155) {
        let depthPenalty = 0;
        let depthIssue: FormIssue | undefined;
        if (!this.cycle.reachedPeak && this.cycle.minPrimaryAngle > 98) {
          depthPenalty = Math.min(45, Math.round((this.cycle.minPrimaryAngle - 95) * 1.5));
          depthIssue = {
            code: 'SQUAT_SHALLOW_DEPTH',
            message: `Insufficient squat depth (${Math.round(this.cycle.minPrimaryAngle)}°). Hit 90° parallel for full credit.`,
            voiceCue: 'Drop lower to parallel',
            severity: 'fault',
            affectedJoints: [23, 25, 27, 24, 26, 28],
          };
          score = clamp(score - depthPenalty, 0, 100);
        }
        const done = this.finalizeRep(depthPenalty, depthIssue);
        repJustCompleted = done.repJustCompleted;
        repWasRejectedForForm = done.repWasRejectedForForm;
        this.cycle.phase = 'READY';
      }
    }

    return {
      instantFormScore: score,
      issues,
      repJustCompleted,
      repWasRejectedForForm,
    };
  }

  private evaluateLunges(f: FrameFeatures) {
    const issues: FormIssue[] = [];
    let score = 100;
    const knee = f.minKnee;

    // 1. Upright torso lean check
    if (f.torsoAngle > 22) {
      const severity: FormSeverity = f.torsoAngle > 28 ? 'fault' : 'warning';
      const penalty = Math.min(42, Math.round((f.torsoAngle - 18) * 2.5));
      score -= penalty;
      issues.push({
        code: 'LUNGE_TORSO_LEAN',
        message: `Torso leaning forward (${Math.round(f.torsoAngle)}°). Keep spine tall and vertical.`,
        voiceCue: 'Keep your torso upright',
        severity,
        affectedJoints: [11, 12, 23, 24],
      });
    }

    score = clamp(score, 0, 100);

    // 2. Rep FSM (front/back knee depth ~95°)
    let repJustCompleted = false;
    let repWasRejectedForForm = false;

    if (this.cycle.phase === 'IDLE') {
      if (f.avgKnee >= 150) {
        this.cycle.phase = 'READY';
      } else if (knee < 140) {
        this.cycle.phase = 'ECCENTRIC';
        this.cycle.minPrimaryAngle = knee;
      }
    } else if (this.cycle.phase === 'READY') {
      if (knee < 140) {
        this.cycle.phase = 'ECCENTRIC';
        this.cycle.minPrimaryAngle = knee;
        this.recordRepSample(score, issues);
      }
    } else if (this.cycle.phase === 'ECCENTRIC') {
      this.cycle.minPrimaryAngle = Math.min(this.cycle.minPrimaryAngle, knee);
      this.recordRepSample(score, issues);
      if (knee <= 102) {
        this.cycle.phase = 'BOTTOM';
        this.cycle.reachedPeak = true;
      } else if (knee > this.cycle.minPrimaryAngle + 14 && this.cycle.minPrimaryAngle < 130) {
        this.cycle.phase = 'CONCENTRIC';
      }
    } else if (this.cycle.phase === 'BOTTOM') {
      this.cycle.minPrimaryAngle = Math.min(this.cycle.minPrimaryAngle, knee);
      this.recordRepSample(score, issues);
      if (knee > 115) {
        this.cycle.phase = 'CONCENTRIC';
      }
    } else if (this.cycle.phase === 'CONCENTRIC') {
      this.recordRepSample(score, issues);
      if (f.avgKnee >= 148) {
        let depthPenalty = 0;
        let depthIssue: FormIssue | undefined;
        if (!this.cycle.reachedPeak && this.cycle.minPrimaryAngle > 102) {
          depthPenalty = Math.min(40, Math.round((this.cycle.minPrimaryAngle - 98) * 1.5));
          depthIssue = {
            code: 'LUNGE_SHALLOW_DEPTH',
            message: `Shallow lunge (${Math.round(this.cycle.minPrimaryAngle)}°). Drop back knee toward the floor (~95°).`,
            voiceCue: 'Drop your back knee lower',
            severity: 'fault',
            affectedJoints: [23, 25, 27, 24, 26, 28],
          };
          issues.push(depthIssue);
          score = clamp(score - depthPenalty, 0, 100);
        }
        const done = this.finalizeRep(depthPenalty, depthIssue);
        repJustCompleted = done.repJustCompleted;
        repWasRejectedForForm = done.repWasRejectedForForm;
        this.cycle.phase = 'READY';
      }
    }

    return {
      instantFormScore: score,
      issues,
      repJustCompleted,
      repWasRejectedForForm,
    };
  }

  private evaluateJumpingJacks(f: FrameFeatures) {
    const issues: FormIssue[] = [];
    let score = 100;

    const wristsOverhead = f.avgWristY < f.avgShoulderY - 0.04;
    const wristsRaised = f.avgWristY < f.avgShoulderY + 0.08;
    const feetWide = f.ankleSpreadRatio >= 1.35;
    const feetClosed = f.ankleSpreadRatio < 1.15 && f.avgWristY > f.avgShoulderY + 0.08;

    let repJustCompleted = false;
    let repWasRejectedForForm = false;

    if (this.cycle.phase === 'IDLE') {
      this.cycle.phase = feetClosed ? 'READY' : 'CONCENTRIC';
    } else if (this.cycle.phase === 'READY') {
      if (wristsRaised || f.ankleSpreadRatio > 1.18) {
        this.cycle.phase = 'CONCENTRIC';
        this.cycle.peakWristOverhead = wristsOverhead;
        this.cycle.peakAnkleSpreadRatio = f.ankleSpreadRatio;
        this.recordRepSample(score, issues);
      }
    } else if (this.cycle.phase === 'CONCENTRIC') {
      if (wristsOverhead) this.cycle.peakWristOverhead = true;
      this.cycle.peakAnkleSpreadRatio = Math.max(
        this.cycle.peakAnkleSpreadRatio,
        f.ankleSpreadRatio
      );

      if (wristsOverhead && feetWide) {
        this.cycle.phase = 'BOTTOM'; // Open peak
        this.cycle.reachedPeak = true;
      } else if (feetClosed && (this.cycle.peakAnkleSpreadRatio > 1.08 || this.cycle.formScoreSamplesInRep > 4)) {
        // Returned to closed without reaching full open peak -> check faults
        let penalty = 0;
        let issue: FormIssue | undefined;
        if (!this.cycle.peakWristOverhead) {
          penalty += 30;
          issue = {
            code: 'JJ_LOW_ARMS',
            message: 'Raise arms fully overhead above your shoulders on every jack.',
            voiceCue: 'Hands all the way overhead',
            severity: 'fault',
            affectedJoints: [11, 13, 15, 12, 14, 16],
          };
          issues.push(issue);
        }
        if (this.cycle.peakAnkleSpreadRatio < 1.35) {
          penalty += 25;
          const footIssue: FormIssue = {
            code: 'JJ_NARROW_STANCE',
            message: 'Jump feet wider than shoulder width.',
            voiceCue: 'Jump feet wider',
            severity: 'fault',
            affectedJoints: [23, 25, 27, 24, 26, 28],
          };
          issues.push(footIssue);
          issue = issue ?? footIssue;
        }
        score = clamp(score - penalty, 0, 100);
        const done = this.finalizeRep(penalty, issue);
        repJustCompleted = done.repJustCompleted;
        repWasRejectedForForm = done.repWasRejectedForForm;
        this.cycle.phase = 'READY';
        return { instantFormScore: score, issues, repJustCompleted, repWasRejectedForForm };
      }

      if (!wristsOverhead && f.ankleSpreadRatio > 1.15) {
        issues.push({
          code: 'JJ_LOW_ARMS',
          message: 'Drive wrists all the way overhead!',
          voiceCue: 'Hands higher overhead',
          severity: 'warning',
          affectedJoints: [11, 13, 15, 12, 14, 16],
        });
        score -= 15;
      }
      this.recordRepSample(score, issues);
    } else if (this.cycle.phase === 'BOTTOM') {
      if (wristsOverhead) this.cycle.peakWristOverhead = true;
      this.cycle.peakAnkleSpreadRatio = Math.max(
        this.cycle.peakAnkleSpreadRatio,
        f.ankleSpreadRatio
      );
      this.recordRepSample(score, issues);
      if (feetClosed) {
        const done = this.finalizeRep(0);
        repJustCompleted = done.repJustCompleted;
        repWasRejectedForForm = done.repWasRejectedForForm;
        this.cycle.phase = 'READY';
      }
    }

    return {
      instantFormScore: clamp(score, 0, 100),
      issues,
      repJustCompleted,
      repWasRejectedForForm,
    };
  }

  private evaluatePlank(f: FrameFeatures, dt: number) {
    const issues: FormIssue[] = [];
    let score = 100;

    if (f.torsoAngle < 42) {
      this.cycle.phase = 'IDLE';
      issues.push({
        code: 'PLANK_NOT_HORIZONTAL',
        message: 'Get into horizontal plank position to start the hold timer.',
        voiceCue: 'Drop into plank position',
        severity: 'warning',
        affectedJoints: [11, 12, 23, 24, 27, 28],
      });
      return {
        instantFormScore: 50,
        issues,
        repJustCompleted: false,
        repWasRejectedForForm: false,
      };
    }

    this.cycle.phase = 'HOLDING';

    // Strict shoulder-hip-ankle alignment: 165°-180° optimal; <162° sagging/piking fault pauses credit!
    if (f.avgHipAlignment >= 165) {
      score = Math.round(clamp(92 + ((f.avgHipAlignment - 165) / 15) * 8, 92, 100));
    } else if (f.avgHipAlignment >= 162) {
      score = Math.round(78 + ((f.avgHipAlignment - 162) / 3) * 12);
      const isSag = f.hipLineDeviation >= 0;
      issues.push({
        code: isSag ? 'PLANK_MILD_SAG' : 'PLANK_MILD_PIKE',
        message: isSag
          ? `Slight hip dip (${Math.round(f.avgHipAlignment)}°). Squeeze glutes to lock 175°.`
          : `Hips slightly high (${Math.round(f.avgHipAlignment)}°). Flatten your line.`,
        voiceCue: isSag ? 'Lift your hips slightly' : 'Flatten your hips',
        severity: 'warning',
        affectedJoints: [11, 23, 27, 12, 24, 28],
      });
    } else {
      const isSag = f.hipLineDeviation >= 0;
      const deficit = 162 - f.avgHipAlignment;
      score = Math.round(clamp(62 - deficit * 1.8, 15, 62));
      issues.push({
        code: isSag ? 'PLANK_HIP_SAG' : 'PLANK_HIP_PIKE',
        message: isSag
          ? `Hips sagging (${Math.round(f.avgHipAlignment)}°)! Timer paused until spine aligns (≥162°).`
          : `Hips piking (${Math.round(f.avgHipAlignment)}°)! Timer paused until hips level out (≥162°).`,
        voiceCue: isSag ? 'Hips sagging, brace your abs' : 'Drop your hips into a flat line',
        severity: 'fault',
        affectedJoints: [11, 23, 27, 12, 24, 28],
      });
    }

    // Only advance clean plank hold credit when alignment >= 162° AND form score meets threshold
    if (f.avgHipAlignment >= 162 && score >= this.minFormScoreForCredit) {
      this.holdSeconds += dt;
    }

    return {
      instantFormScore: score,
      issues,
      repJustCompleted: false,
      repWasRejectedForForm: false,
    };
  }

  private evaluateBicepCurls(f: FrameFeatures) {
    const issues: FormIssue[] = [];
    let score = 100;
    const elbow = f.avgElbow;

    // 1. Shoulder-elbow swing / momentum cheat fault
    const swingAngle = Math.max(f.avgUpperArmAngle, f.avgUpperArmFromVertical);
    if (swingAngle > 30) {
      const severity: FormSeverity = swingAngle > 36 ? 'fault' : 'warning';
      const penalty = Math.min(45, Math.round((swingAngle - 26) * 2.3));
      score -= penalty;
      issues.push({
        code: 'CURL_ELBOW_SWING',
        message: `Swinging elbows (${Math.round(swingAngle)}°). Pin elbows to your ribs — no momentum!`,
        voiceCue: 'Pin your elbows to your ribs, stop swinging',
        severity,
        affectedJoints: [11, 13, 23, 12, 14, 24],
      });
    }

    // 2. Torso lean back cheat
    if (f.torsoAngle > 16) {
      score -= Math.min(28, Math.round((f.torsoAngle - 14) * 2.2));
      issues.push({
        code: 'CURL_TORSO_SWAY',
        message: 'Leaning torso back for momentum. Stand tall and brace abs.',
        voiceCue: 'Stand tall, do not swing your back',
        severity: 'fault',
        affectedJoints: [11, 12, 23, 24],
      });
    }

    score = clamp(score, 0, 100);

    // 3. Rep FSM (extended >= 145°, contracted <= 60°)
    let repJustCompleted = false;
    let repWasRejectedForForm = false;

    if (this.cycle.phase === 'IDLE') {
      if (elbow >= 145) {
        this.cycle.phase = 'READY';
      } else if (elbow < 138) {
        this.cycle.phase = 'CONCENTRIC';
        this.cycle.minPrimaryAngle = elbow;
      }
    } else if (this.cycle.phase === 'READY') {
      if (elbow < 138) {
        this.cycle.phase = 'CONCENTRIC';
        this.cycle.minPrimaryAngle = elbow;
        this.recordRepSample(score, issues);
      }
    } else if (this.cycle.phase === 'CONCENTRIC') {
      this.cycle.minPrimaryAngle = Math.min(this.cycle.minPrimaryAngle, elbow);
      this.recordRepSample(score, issues);
      if (elbow <= 60) {
        this.cycle.phase = 'BOTTOM'; // Peak curl contraction
        this.cycle.reachedPeak = true;
      } else if (elbow > this.cycle.minPrimaryAngle + 15 && this.cycle.minPrimaryAngle < 105) {
        this.cycle.phase = 'ECCENTRIC';
      }
    } else if (this.cycle.phase === 'BOTTOM') {
      this.cycle.minPrimaryAngle = Math.min(this.cycle.minPrimaryAngle, elbow);
      this.recordRepSample(score, issues);
      if (elbow > 75) {
        this.cycle.phase = 'ECCENTRIC';
      }
    } else if (this.cycle.phase === 'ECCENTRIC') {
      this.recordRepSample(score, issues);
      if (elbow >= 142) {
        let romPenalty = 0;
        let romIssue: FormIssue | undefined;
        if (!this.cycle.reachedPeak && this.cycle.minPrimaryAngle > 60) {
          romPenalty = Math.min(35, Math.round((this.cycle.minPrimaryAngle - 60) * 1.4));
          romIssue = {
            code: 'CURL_INCOMPLETE_FLEXION',
            message: `Incomplete curl (stopped at ${Math.round(this.cycle.minPrimaryAngle)}°). Squeeze up past 60°.`,
            voiceCue: 'Curl all the way up',
            severity: 'fault',
            affectedJoints: [11, 13, 15, 12, 14, 16],
          };
          issues.push(romIssue);
          score = clamp(score - romPenalty, 0, 100);
        }
        const done = this.finalizeRep(romPenalty, romIssue);
        repJustCompleted = done.repJustCompleted;
        repWasRejectedForForm = done.repWasRejectedForForm;
        this.cycle.phase = 'READY';
      }
    }

    return {
      instantFormScore: score,
      issues,
      repJustCompleted,
      repWasRejectedForForm,
    };
  }

  private evaluateShoulderPress(f: FrameFeatures) {
    const issues: FormIssue[] = [];
    let score = 100;
    const elbow = f.avgElbow;
    const wristsAboveShoulders = f.avgWristY < f.avgShoulderY - 0.05;

    // 1. Back arch / excessive torso lean check
    if (f.torsoAngle > 15) {
      const severity: FormSeverity = f.torsoAngle > 19 ? 'fault' : 'warning';
      const penalty = Math.min(40, Math.round((f.torsoAngle - 13) * 3.0));
      score -= penalty;
      issues.push({
        code: 'PRESS_BACK_ARCH',
        message: `Lower back arching/leaning (${Math.round(f.torsoAngle)}°). Tuck ribs and brace your core.`,
        voiceCue: 'Brace your abs, stop arching your back',
        severity,
        affectedJoints: [11, 12, 23, 24],
      });
    }

    score = clamp(score, 0, 100);

    // 2. Rep FSM (rack ~85°-105° -> overhead lockout >= 158° with wrists above shoulders)
    let repJustCompleted = false;
    let repWasRejectedForForm = false;

    if (this.cycle.phase === 'IDLE') {
      if (elbow <= 108) {
        this.cycle.phase = 'READY';
      } else if (elbow > 112) {
        this.cycle.phase = 'CONCENTRIC';
        this.cycle.maxPrimaryAngle = elbow;
      }
    } else if (this.cycle.phase === 'READY') {
      if (elbow > 112) {
        this.cycle.phase = 'CONCENTRIC';
        this.cycle.maxPrimaryAngle = elbow;
        this.recordRepSample(score, issues);
      }
    } else if (this.cycle.phase === 'CONCENTRIC') {
      this.cycle.maxPrimaryAngle = Math.max(this.cycle.maxPrimaryAngle, elbow);
      this.recordRepSample(score, issues);
      if (elbow >= 158 && wristsAboveShoulders) {
        this.cycle.phase = 'BOTTOM'; // Peak overhead lockout
        this.cycle.reachedPeak = true;
      } else if (elbow < this.cycle.maxPrimaryAngle - 14 && this.cycle.maxPrimaryAngle > 125) {
        // Reversed early without reaching lockout >= 158°
        this.cycle.phase = 'ECCENTRIC';
      }
    } else if (this.cycle.phase === 'BOTTOM') {
      this.cycle.maxPrimaryAngle = Math.max(this.cycle.maxPrimaryAngle, elbow);
      this.recordRepSample(score, issues);
      if (elbow < 146) {
        this.cycle.phase = 'ECCENTRIC';
      }
    } else if (this.cycle.phase === 'ECCENTRIC') {
      this.recordRepSample(score, issues);
      if (elbow <= 105) {
        let lockoutPenalty = 0;
        let lockoutIssue: FormIssue | undefined;
        if (!this.cycle.reachedPeak || this.cycle.maxPrimaryAngle < 158) {
          lockoutPenalty = Math.min(40, Math.round((158 - this.cycle.maxPrimaryAngle) * 1.4));
          lockoutIssue = {
            code: 'PRESS_INCOMPLETE_LOCKOUT',
            message: `Incomplete overhead lockout (peaked at ${Math.round(this.cycle.maxPrimaryAngle)}°). Press fully to ≥158°.`,
            voiceCue: 'Lock out arms fully overhead',
            severity: 'fault',
            affectedJoints: [11, 13, 15, 12, 14, 16],
          };
          issues.push(lockoutIssue);
          score = clamp(score - lockoutPenalty, 0, 100);
        }
        const done = this.finalizeRep(lockoutPenalty, lockoutIssue);
        repJustCompleted = done.repJustCompleted;
        repWasRejectedForForm = done.repWasRejectedForForm;
        this.cycle.phase = 'READY';
      }
    }

    return {
      instantFormScore: score,
      issues,
      repJustCompleted,
      repWasRejectedForForm,
    };
  }
}
