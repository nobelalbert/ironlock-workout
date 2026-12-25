import type { NormalizedLandmark, VisionExerciseId } from '../types/ironlock';

export type SimulatedFormQuality = 'good' | 'faulty';

/** Standard MediaPipe 33-keypoint skeleton bone pairs for crisp canvas rendering */
export const POSE_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  // Face / Head
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 7],
  [0, 4],
  [4, 5],
  [5, 6],
  [6, 8],
  [9, 10],
  // Torso
  [11, 12],
  [11, 23],
  [12, 24],
  [23, 24],
  // Left Arm
  [11, 13],
  [13, 15],
  [15, 17],
  [15, 19],
  [15, 21],
  // Right Arm
  [12, 14],
  [14, 16],
  [16, 18],
  [16, 20],
  [16, 22],
  // Left Leg
  [23, 25],
  [25, 27],
  [27, 29],
  [27, 31],
  [29, 31],
  // Right Leg
  [24, 26],
  [26, 28],
  [28, 30],
  [28, 32],
  [30, 32],
];

interface Vec2 {
  x: number;
  y: number;
}

interface CoreSkeleton {
  nose: Vec2;
  lShoulder: Vec2;
  rShoulder: Vec2;
  lElbow: Vec2;
  rElbow: Vec2;
  lWrist: Vec2;
  rWrist: Vec2;
  lHip: Vec2;
  rHip: Vec2;
  lKnee: Vec2;
  rKnee: Vec2;
  lAnkle: Vec2;
  rAnkle: Vec2;
}

function pt(x: number, y: number, z = 0, visibility = 0.98): NormalizedLandmark {
  return { x, y, z, visibility };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec(a: Vec2, b: Vec2, t: number): Vec2 {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

/**
 * 2-bone analytical inverse kinematics so simulated hands/feet stay anchored
 * while elbows/knees bend smoothly with exact biomechanical angles.
 */
function solveTwoBoneIK(
  root: Vec2,
  target: Vec2,
  len1: number,
  len2: number,
  bendSign: 1 | -1
): Vec2 {
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const rawDist = Math.hypot(dx, dy);
  const maxReach = Math.max(0.01, len1 + len2 - 0.002);
  const minReach = Math.abs(len1 - len2) + 0.002;
  const d = Math.max(minReach, Math.min(maxReach, rawDist));

  const cosA = Math.max(-1, Math.min(1, (len1 * len1 + d * d - len2 * len2) / (2 * len1 * d)));
  const baseAngle = Math.atan2(dy, dx);
  const offsetAngle = Math.acos(cosA) * bendSign;
  const jointAngle = baseAngle + offsetAngle;

  return {
    x: root.x + Math.cos(jointAngle) * len1,
    y: root.y + Math.sin(jointAngle) * len1,
  };
}

/** Expands 13 core body landmarks into a full 33-point MediaPipe NormalizedLandmark array */
function buildFull33Landmarks(s: CoreSkeleton): NormalizedLandmark[] {
  const landmarks: NormalizedLandmark[] = new Array(33);

  const shoulderMid = lerpVec(s.lShoulder, s.rShoulder, 0.5);
  const headDx = s.nose.x - shoulderMid.x;
  const headDy = s.nose.y - shoulderMid.y;
  const headLen = Math.max(0.03, Math.hypot(headDx, headDy));
  const ux = headDx / headLen;
  const uy = headDy / headLen;
  // Perpendicular to neck
  const px = -uy;
  const py = ux;

  // Face (0..10)
  landmarks[0] = pt(s.nose.x, s.nose.y, -0.05);
  landmarks[1] = pt(s.nose.x + px * 0.01 - ux * 0.005, s.nose.y + py * 0.01 - uy * 0.005);
  landmarks[2] = pt(s.nose.x + px * 0.018 - ux * 0.006, s.nose.y + py * 0.018 - uy * 0.006);
  landmarks[3] = pt(s.nose.x + px * 0.024 - ux * 0.007, s.nose.y + py * 0.024 - uy * 0.007);
  landmarks[4] = pt(s.nose.x - px * 0.01 - ux * 0.005, s.nose.y - py * 0.01 - uy * 0.005);
  landmarks[5] = pt(s.nose.x - px * 0.018 - ux * 0.006, s.nose.y - py * 0.018 - uy * 0.006);
  landmarks[6] = pt(s.nose.x - px * 0.024 - ux * 0.007, s.nose.y - py * 0.024 - uy * 0.007);
  landmarks[7] = pt(s.nose.x + px * 0.032 - ux * 0.012, s.nose.y + py * 0.032 - uy * 0.012);
  landmarks[8] = pt(s.nose.x - px * 0.032 - ux * 0.012, s.nose.y - py * 0.032 - uy * 0.012);
  landmarks[9] = pt(s.nose.x + px * 0.012 - ux * 0.018, s.nose.y + py * 0.012 - uy * 0.018);
  landmarks[10] = pt(s.nose.x - px * 0.012 - ux * 0.018, s.nose.y - py * 0.012 - uy * 0.018);

  // Arms & Torso (11..16)
  landmarks[11] = pt(s.lShoulder.x, s.lShoulder.y, -0.02);
  landmarks[12] = pt(s.rShoulder.x, s.rShoulder.y, 0.02);
  landmarks[13] = pt(s.lElbow.x, s.lElbow.y, -0.02);
  landmarks[14] = pt(s.rElbow.x, s.rElbow.y, 0.02);
  landmarks[15] = pt(s.lWrist.x, s.lWrist.y, -0.02);
  landmarks[16] = pt(s.rWrist.x, s.rWrist.y, 0.02);

  // Hands (17..22) extended slightly beyond wrists along forearm direction
  const lForeDx = s.lWrist.x - s.lElbow.x;
  const lForeDy = s.lWrist.y - s.lElbow.y;
  const lForeLen = Math.max(0.02, Math.hypot(lForeDx, lForeDy));
  const lfx = (lForeDx / lForeLen) * 0.024;
  const lfy = (lForeDy / lForeLen) * 0.024;

  const rForeDx = s.rWrist.x - s.rElbow.x;
  const rForeDy = s.rWrist.y - s.rElbow.y;
  const rForeLen = Math.max(0.02, Math.hypot(rForeDx, rForeDy));
  const rfx = (rForeDx / rForeLen) * 0.024;
  const rfy = (rForeDy / rForeLen) * 0.024;

  landmarks[17] = pt(s.lWrist.x + lfx - lfy * 0.35, s.lWrist.y + lfy + lfx * 0.35);
  landmarks[19] = pt(s.lWrist.x + lfx * 1.15, s.lWrist.y + lfy * 1.15);
  landmarks[21] = pt(s.lWrist.x + lfx * 0.65 + lfy * 0.4, s.lWrist.y + lfy * 0.65 - lfx * 0.4);

  landmarks[18] = pt(s.rWrist.x + rfx + rfy * 0.35, s.rWrist.y + rfy - rfx * 0.35);
  landmarks[20] = pt(s.rWrist.x + rfx * 1.15, s.rWrist.y + rfy * 1.15);
  landmarks[22] = pt(s.rWrist.x + rfx * 0.65 - rfy * 0.4, s.rWrist.y + rfy * 0.65 + rfx * 0.4);

  // Legs (23..28)
  landmarks[23] = pt(s.lHip.x, s.lHip.y, -0.02);
  landmarks[24] = pt(s.rHip.x, s.rHip.y, 0.02);
  landmarks[25] = pt(s.lKnee.x, s.lKnee.y, -0.02);
  landmarks[26] = pt(s.rKnee.x, s.rKnee.y, 0.02);
  landmarks[27] = pt(s.lAnkle.x, s.lAnkle.y, -0.02);
  landmarks[28] = pt(s.rAnkle.x, s.rAnkle.y, 0.02);

  // Feet (29..32)
  landmarks[29] = pt(s.lAnkle.x - 0.015, s.lAnkle.y + 0.018);
  landmarks[30] = pt(s.rAnkle.x - 0.015, s.rAnkle.y + 0.018);
  landmarks[31] = pt(s.lAnkle.x + 0.036, s.lAnkle.y + 0.016);
  landmarks[32] = pt(s.rAnkle.x + 0.036, s.rAnkle.y + 0.016);

  return landmarks;
}

/** Smooth 0 -> 1 -> 0 rep wave */
function repWave(timeSec: number, periodSec: number): number {
  return 0.5 - 0.5 * Math.cos((2 * Math.PI * timeSec) / periodSec);
}

function simulatePushups(timeSec: number, quality: SimulatedFormQuality): CoreSkeleton {
  const c = repWave(timeSec, 2.0); // 0 = top, 1 = bottom
  const ankle: Vec2 = { x: 0.16, y: 0.74 };
  const wrist: Vec2 = { x: 0.72, y: 0.75 };

  // Shoulder descends toward floor at bottom of pushup
  const shoulderY = quality === 'good' ? lerp(0.45, 0.635, c) : lerp(0.45, 0.56, c);
  const shoulderX = lerp(0.69, 0.72, c);
  const shoulder: Vec2 = { x: shoulderX, y: shoulderY };

  // Hip sits along shoulder-ankle line in good form (~177°); sags badly in faulty form (~136°)
  const hipBase = lerpVec(ankle, shoulder, 0.52);
  const hipSagOffset = quality === 'good' ? 0.004 : 0.125 + 0.015 * c;
  const hip: Vec2 = { x: hipBase.x, y: hipBase.y + hipSagOffset };

  const kneeBase = lerpVec(ankle, hip, 0.52);
  const knee: Vec2 = { x: kneeBase.x, y: kneeBase.y + (quality === 'good' ? 0.002 : 0.035) };

  // 2-bone IK keeps hand planted on ground while elbow bends cleanly (~168° top -> ~78° bottom)
  const elbow = solveTwoBoneIK(shoulder, wrist, 0.155, 0.155, 1);

  const headDirX = shoulder.x - hip.x;
  const headDirY = shoulder.y - hip.y;
  const headLen = Math.hypot(headDirX, headDirY);
  const nose: Vec2 = {
    x: shoulder.x + (headDirX / headLen) * 0.085,
    y: shoulder.y + (headDirY / headLen) * 0.085 - 0.01,
  };

  // Slight 3/4 depth offset between left and right sides so skeleton looks dimensional
  return {
    nose,
    lShoulder: { x: shoulder.x - 0.012, y: shoulder.y - 0.008 },
    rShoulder: { x: shoulder.x + 0.012, y: shoulder.y + 0.008 },
    lElbow: { x: elbow.x - 0.012, y: elbow.y - 0.008 },
    rElbow: { x: elbow.x + 0.012, y: elbow.y + 0.008 },
    lWrist: { x: wrist.x - 0.012, y: wrist.y - 0.006 },
    rWrist: { x: wrist.x + 0.012, y: wrist.y + 0.006 },
    lHip: { x: hip.x - 0.008, y: hip.y - 0.006 },
    rHip: { x: hip.x + 0.008, y: hip.y + 0.006 },
    lKnee: { x: knee.x - 0.008, y: knee.y - 0.005 },
    rKnee: { x: knee.x + 0.008, y: knee.y + 0.005 },
    lAnkle: { x: ankle.x - 0.008, y: ankle.y - 0.005 },
    rAnkle: { x: ankle.x + 0.008, y: ankle.y + 0.005 },
  };
}

function simulatePlank(timeSec: number, quality: SimulatedFormQuality): CoreSkeleton {
  const breathe = Math.sin(timeSec * 2.2) * 0.003;
  const ankle: Vec2 = { x: 0.16, y: 0.74 };
  const shoulder: Vec2 = { x: 0.69, y: 0.54 + breathe };
  const elbow: Vec2 = { x: 0.70, y: 0.74 };
  const wrist: Vec2 = { x: 0.80, y: 0.745 };

  const hipBase = lerpVec(ankle, shoulder, 0.52);
  // Good plank: straight 177° line; Faulty plank: pronounced hip sag (~138°)
  const hipSag = quality === 'good' ? 0.003 : 0.125 + Math.sin(timeSec * 1.5) * 0.01;
  const hip: Vec2 = { x: hipBase.x, y: hipBase.y + hipSag };
  const kneeBase = lerpVec(ankle, hip, 0.52);
  const knee: Vec2 = { x: kneeBase.x, y: kneeBase.y + (quality === 'good' ? 0.002 : 0.03) };

  const nose: Vec2 = { x: shoulder.x + 0.08, y: shoulder.y - 0.025 };

  return {
    nose,
    lShoulder: { x: shoulder.x - 0.01, y: shoulder.y - 0.007 },
    rShoulder: { x: shoulder.x + 0.01, y: shoulder.y + 0.007 },
    lElbow: { x: elbow.x - 0.01, y: elbow.y - 0.005 },
    rElbow: { x: elbow.x + 0.01, y: elbow.y + 0.005 },
    lWrist: { x: wrist.x - 0.008, y: wrist.y - 0.004 },
    rWrist: { x: wrist.x + 0.008, y: wrist.y + 0.004 },
    lHip: { x: hip.x - 0.008, y: hip.y - 0.006 },
    rHip: { x: hip.x + 0.008, y: hip.y + 0.006 },
    lKnee: { x: knee.x - 0.008, y: knee.y - 0.005 },
    rKnee: { x: knee.x + 0.008, y: knee.y + 0.005 },
    lAnkle: { x: ankle.x - 0.008, y: ankle.y - 0.005 },
    rAnkle: { x: ankle.x + 0.008, y: ankle.y + 0.005 },
  };
}

function simulateSquats(timeSec: number, quality: SimulatedFormQuality): CoreSkeleton {
  const c = repWave(timeSec, 2.0); // 0 = standing, 1 = bottom
  // 3/4 side-profile athletic stance (facing right) so knee flexion angle is crisp & unmistakable
  const ankle: Vec2 = { x: 0.50, y: 0.87 };

  // Good squat: standing (~174°) -> deep parallel (~76°), upright torso (~14°)
  // Faulty squat: standing (~174°) -> shallow (~118°), excessive forward lean (~48°)
  const hip: Vec2 =
    quality === 'good'
      ? { x: lerp(0.495, 0.37, c), y: lerp(0.466, 0.67, c) }
      : { x: lerp(0.495, 0.435, c), y: lerp(0.466, 0.535, c) };

  // 2-bone IK from hip to ankle bends knee forward (+x)
  const knee = solveTwoBoneIK(hip, ankle, 0.203, 0.203, -1);

  const torsoLeanRad =
    quality === 'good' ? lerp(0.05, 0.24, c) : lerp(0.08, 0.84, c); // ~14° vs ~48°
  const torsoLen = 0.23;
  const shoulder: Vec2 = {
    x: hip.x + Math.sin(torsoLeanRad) * torsoLen,
    y: hip.y - Math.cos(torsoLeanRad) * torsoLen,
  };

  const nose: Vec2 = {
    x: shoulder.x + Math.sin(torsoLeanRad * 0.7) * 0.085,
    y: shoulder.y - Math.cos(torsoLeanRad * 0.7) * 0.085,
  };

  // Arms counterbalance forward at chest height (never overhead)
  const elbow: Vec2 = {
    x: shoulder.x + lerp(0.03, 0.11, c),
    y: shoulder.y + lerp(0.11, 0.04, c),
  };
  const wrist: Vec2 = {
    x: elbow.x + lerp(0.03, 0.10, c),
    y: elbow.y + lerp(0.09, -0.01, c),
  };

  // Slight left/right shoulder/leg offset for 3/4 depth
  return {
    nose,
    lShoulder: { x: shoulder.x - 0.025, y: shoulder.y - 0.005 },
    rShoulder: { x: shoulder.x + 0.025, y: shoulder.y + 0.005 },
    lElbow: { x: elbow.x - 0.02, y: elbow.y - 0.005 },
    rElbow: { x: elbow.x + 0.02, y: elbow.y + 0.005 },
    lWrist: { x: wrist.x - 0.018, y: wrist.y - 0.005 },
    rWrist: { x: wrist.x + 0.018, y: wrist.y + 0.005 },
    lHip: { x: hip.x - 0.02, y: hip.y - 0.004 },
    rHip: { x: hip.x + 0.02, y: hip.y + 0.004 },
    lKnee: { x: knee.x - 0.02, y: knee.y - 0.004 },
    rKnee: { x: knee.x + 0.02, y: knee.y + 0.004 },
    lAnkle: { x: ankle.x - 0.02, y: ankle.y },
    rAnkle: { x: ankle.x + 0.02, y: ankle.y },
  };
}

function simulateLunges(timeSec: number, quality: SimulatedFormQuality): CoreSkeleton {
  const c = repWave(timeSec, 2.2); // 0 = split stand, 1 = deep lunge bottom
  const frontAnkle: Vec2 = { x: 0.66, y: 0.87 };
  const backAnkle: Vec2 = { x: 0.30, y: 0.87 };

  const hip: Vec2 =
    quality === 'good'
      ? { x: lerp(0.49, 0.50, c), y: lerp(0.47, 0.67, c) }
      : { x: lerp(0.49, 0.52, c), y: lerp(0.47, 0.56, c) };

  // Front knee bends forward over front foot (~88° at bottom)
  const frontKnee = solveTwoBoneIK(hip, frontAnkle, 0.215, 0.215, -1);
  // Back knee drops down toward the floor (~88° at bottom, significantly lower y than front knee)
  const backKnee = solveTwoBoneIK(hip, backAnkle, 0.215, 0.215, -1);

  const torsoLeanRad = quality === 'good' ? lerp(0.03, 0.08, c) : lerp(0.08, 0.58, c); // ~4° vs ~33°
  const torsoLen = 0.23;
  const shoulder: Vec2 = {
    x: hip.x + Math.sin(torsoLeanRad) * torsoLen,
    y: hip.y - Math.cos(torsoLeanRad) * torsoLen,
  };
  const nose: Vec2 = { x: shoulder.x + 0.015, y: shoulder.y - 0.085 };

  // Hands on hips for balance
  const lElbow: Vec2 = { x: shoulder.x - 0.05, y: shoulder.y + 0.12 };
  const rElbow: Vec2 = { x: shoulder.x + 0.05, y: shoulder.y + 0.12 };
  const lWrist: Vec2 = { x: hip.x - 0.02, y: hip.y - 0.01 };
  const rWrist: Vec2 = { x: hip.x + 0.02, y: hip.y - 0.01 };

  return {
    nose,
    lShoulder: { x: shoulder.x - 0.022, y: shoulder.y },
    rShoulder: { x: shoulder.x + 0.022, y: shoulder.y },
    lElbow,
    rElbow,
    lWrist,
    rWrist,
    lHip: { x: hip.x - 0.015, y: hip.y },
    rHip: { x: hip.x + 0.015, y: hip.y },
    lKnee: backKnee,
    rKnee: frontKnee,
    lAnkle: backAnkle,
    rAnkle: frontAnkle,
  };
}

function simulateJumpingJacks(timeSec: number, quality: SimulatedFormQuality): CoreSkeleton {
  const c = repWave(timeSec, 1.3); // 0 = closed, 1 = open
  const bounceY = -0.025 * Math.sin(Math.PI * c);

  const shoulderY = 0.28 + bounceY;
  const hipY = 0.51 + bounceY;
  const ankleY = 0.86 + bounceY * 0.4;

  const lShoulder: Vec2 = { x: 0.42, y: shoulderY };
  const rShoulder: Vec2 = { x: 0.58, y: shoulderY };
  const lHip: Vec2 = { x: 0.44, y: hipY };
  const rHip: Vec2 = { x: 0.56, y: hipY };

  // Ankles spread wide in good form; barely move in faulty form
  const footSpread = quality === 'good' ? lerp(0.035, 0.185, c) : lerp(0.04, 0.075, c);
  const lAnkle: Vec2 = { x: 0.5 - footSpread, y: ankleY };
  const rAnkle: Vec2 = { x: 0.5 + footSpread, y: ankleY };
  const lKnee: Vec2 = lerpVec(lHip, lAnkle, 0.5);
  const rKnee: Vec2 = lerpVec(rHip, rAnkle, 0.5);

  // Arms arc cleanly from down by thighs (angle = +80° down) to overhead (-80° up)
  const armArcRad =
    quality === 'good'
      ? lerp(Math.PI * 0.44, -Math.PI * 0.43, c)
      : lerp(Math.PI * 0.44, Math.PI * 0.08, c); // Faulty: stops below shoulder height

  const upperArm = 0.135;
  const foreArm = 0.135;
  const lElbow: Vec2 = {
    x: lShoulder.x - Math.cos(armArcRad) * upperArm,
    y: lShoulder.y + Math.sin(armArcRad) * upperArm,
  };
  const rElbow: Vec2 = {
    x: rShoulder.x + Math.cos(armArcRad) * upperArm,
    y: rShoulder.y + Math.sin(armArcRad) * upperArm,
  };
  // Slight natural bend at top overhead
  const foreRad = armArcRad - (quality === 'good' ? 0.18 * c : 0.05);
  const lWrist: Vec2 = {
    x: lElbow.x - Math.cos(foreRad) * foreArm,
    y: lElbow.y + Math.sin(foreRad) * foreArm,
  };
  const rWrist: Vec2 = {
    x: rElbow.x + Math.cos(foreRad) * foreArm,
    y: rElbow.y + Math.sin(foreRad) * foreArm,
  };

  return {
    nose: { x: 0.5, y: shoulderY - 0.095 },
    lShoulder,
    rShoulder,
    lElbow,
    rElbow,
    lWrist,
    rWrist,
    lHip,
    rHip,
    lKnee,
    rKnee,
    lAnkle,
    rAnkle,
  };
}

function simulateBicepCurls(timeSec: number, quality: SimulatedFormQuality): CoreSkeleton {
  const c = repWave(timeSec, 1.8); // 0 = extended, 1 = curled
  // 3/4 side view facing right so elbow flexion (168° -> 40°) & elbow swing are crystal clear
  const ankle: Vec2 = { x: 0.48, y: 0.87 };
  const knee: Vec2 = { x: 0.49, y: 0.67 };
  const hip: Vec2 = { x: 0.48, y: 0.48 };

  // Good: upright torso (~2°). Faulty: leans torso back (~22°) for momentum
  const torsoLeanRad = quality === 'good' ? 0.03 : lerp(0.04, -0.38, c);
  const shoulder: Vec2 = {
    x: hip.x + Math.sin(torsoLeanRad) * 0.23,
    y: hip.y - Math.cos(torsoLeanRad) * 0.23,
  };
  const nose: Vec2 = { x: shoulder.x + 0.015, y: shoulder.y - 0.085 };

  // Upper arm: pinned vertical in good form (~6°); swings far forward in faulty form (~65°)
  const upperArmAngle =
    quality === 'good' ? lerp(0.06, 0.12, c) : lerp(0.12, 1.12, c);
  const upperLen = 0.155;
  const elbow: Vec2 = {
    x: shoulder.x + Math.sin(upperArmAngle) * upperLen,
    y: shoulder.y + Math.cos(upperArmAngle) * upperLen,
  };

  // Forearm flexion: 168° extended -> 40° contracted (good), or stops short at ~78° (faulty)
  const flexionDeg = quality === 'good' ? lerp(168, 40, c) : lerp(165, 78, c);
  // Direction from elbow back toward shoulder
  const backToShoulderRad = Math.atan2(shoulder.y - elbow.y, shoulder.x - elbow.x);
  // Rotate clockwise/forward (+x) by flexionDeg
  const foreAngle = backToShoulderRad + (flexionDeg * Math.PI) / 180;
  const foreLen = 0.145;
  const wrist: Vec2 = {
    x: elbow.x + Math.cos(foreAngle) * foreLen,
    y: elbow.y + Math.sin(foreAngle) * foreLen,
  };

  return {
    nose,
    lShoulder: { x: shoulder.x - 0.025, y: shoulder.y - 0.004 },
    rShoulder: { x: shoulder.x + 0.025, y: shoulder.y + 0.004 },
    lElbow: { x: elbow.x - 0.022, y: elbow.y - 0.004 },
    rElbow: { x: elbow.x + 0.022, y: elbow.y + 0.004 },
    lWrist: { x: wrist.x - 0.02, y: wrist.y - 0.004 },
    rWrist: { x: wrist.x + 0.02, y: wrist.y + 0.004 },
    lHip: { x: hip.x - 0.02, y: hip.y },
    rHip: { x: hip.x + 0.02, y: hip.y },
    lKnee: { x: knee.x - 0.02, y: knee.y },
    rKnee: { x: knee.x + 0.02, y: knee.y },
    lAnkle: { x: ankle.x - 0.02, y: ankle.y },
    rAnkle: { x: ankle.x + 0.02, y: ankle.y },
  };
}

function simulateShoulderPress(timeSec: number, quality: SimulatedFormQuality): CoreSkeleton {
  const c = repWave(timeSec, 2.0); // 0 = rack (~86°), 1 = overhead lockout (~172°)
  const hipY = 0.53;
  const lHip: Vec2 = { x: 0.44, y: hipY };
  const rHip: Vec2 = { x: 0.56, y: hipY };

  // Good: vertical spine (~1°). Faulty: arches/leans sideways/back (~24°)
  const leanOffsetX = quality === 'good' ? 0 : lerp(0.01, 0.105, c);
  const shoulderY = 0.30;
  const lShoulder: Vec2 = { x: 0.41 + leanOffsetX, y: shoulderY };
  const rShoulder: Vec2 = { x: 0.59 + leanOffsetX, y: shoulderY };
  const nose: Vec2 = { x: 0.5 + leanOffsetX, y: shoulderY - 0.09 };

  // Arms: rack -> overhead lockout
  // Good: wrists press high overhead (y = 0.05) with straight elbows (~172°)
  // Faulty: incomplete press (peaking ~132°)
  const t = quality === 'good' ? c : c * 0.55;

  const lElbow: Vec2 = {
    x: lerp(0.28, 0.39, t) + leanOffsetX,
    y: lerp(0.32, 0.175, t),
  };
  const rElbow: Vec2 = {
    x: lerp(0.72, 0.61, t) + leanOffsetX,
    y: lerp(0.32, 0.175, t),
  };
  const lWrist: Vec2 = {
    x: lerp(0.29, 0.41, t) + leanOffsetX,
    y: lerp(0.185, 0.045, t),
  };
  const rWrist: Vec2 = {
    x: lerp(0.71, 0.59, t) + leanOffsetX,
    y: lerp(0.185, 0.045, t),
  };

  return {
    nose,
    lShoulder,
    rShoulder,
    lElbow,
    rElbow,
    lWrist,
    rWrist,
    lHip,
    rHip,
    lKnee: { x: 0.44, y: 0.70 },
    rKnee: { x: 0.56, y: 0.70 },
    lAnkle: { x: 0.43, y: 0.87 },
    rAnkle: { x: 0.57, y: 0.87 },
  };
}

/**
 * Generates a realistic, smooth 33-keypoint MediaPipe NormalizedLandmark[] frame
 * at `timeSec` for any of the 7 VisionExerciseId exercises with 'good' or 'faulty' form.
 */
export function generateSimulatedPose(
  exercise: VisionExerciseId,
  timeSec: number,
  formQuality: SimulatedFormQuality = 'good'
): NormalizedLandmark[] {
  let core: CoreSkeleton;

  switch (exercise) {
    case 'pushups':
      core = simulatePushups(timeSec, formQuality);
      break;
    case 'squats':
      core = simulateSquats(timeSec, formQuality);
      break;
    case 'lunges':
      core = simulateLunges(timeSec, formQuality);
      break;
    case 'jumping_jacks':
      core = simulateJumpingJacks(timeSec, formQuality);
      break;
    case 'plank':
      core = simulatePlank(timeSec, formQuality);
      break;
    case 'bicep_curls':
      core = simulateBicepCurls(timeSec, formQuality);
      break;
    case 'shoulder_press':
      core = simulateShoulderPress(timeSec, formQuality);
      break;
  }

  return buildFull33Landmarks(core);
}
