import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  Camera,
  CheckCircle2,
  Cpu,
  Flame,
  Gauge,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Timer,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import {
  ALL_VISION_EXERCISES,
  LANDMARK,
  PoseExerciseAnalyzer,
} from '../engine/poseEngine';
import {
  POSE_CONNECTIONS,
  generateSimulatedPose,
  type SimulatedFormQuality,
} from '../engine/poseSimulator';
import type { IronLockStore } from '../store/useIronLockStore';
import type {
  FormIssue,
  NormalizedLandmark,
  PoseAnalysisFrame,
  VisionExerciseId,
} from '../types/ironlock';
import {
  playFormAlertBeep,
  playRepChime,
  playUnlockFanfare,
  speakCue,
} from '../utils/sound';

export interface VisionCoachProps {
  store: IronLockStore;
  initialExercise?: VisionExerciseId | 'auto';
  onCloseGate?: () => void;
}

type InputSource = 'simulator' | 'camera';

const EXERCISE_LABELS: Record<VisionExerciseId, string> = {
  pushups: 'Push-Ups',
  squats: 'Squats',
  lunges: 'Lunges',
  jumping_jacks: 'Jumping Jacks',
  plank: 'Plank Hold',
  bicep_curls: 'Bicep Curls',
  shoulder_press: 'Shoulder Press',
};

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs.toString().padStart(2, '0')}s`;
}

function getScoreColorClasses(score: number, threshold: number): {
  text: string;
  stroke: string;
  bg: string;
  label: string;
} {
  if (score >= 90) {
    return {
      text: 'text-emerald-400',
      stroke: '#10b981',
      bg: 'bg-emerald-500/15 border-emerald-500/30',
      label: 'Optimal Form',
    };
  }
  if (score >= threshold) {
    return {
      text: 'text-amber-400',
      stroke: '#f59e0b',
      bg: 'bg-amber-500/15 border-amber-500/30',
      label: 'Good — Minor Tweaks',
    };
  }
  return {
    text: 'text-rose-400',
    stroke: '#f43f5e',
    bg: 'bg-rose-500/15 border-rose-500/30',
    label: 'Form Fault — No Credit',
  };
}

/** Draws color-coded MediaPipe skeleton + joint angle badges onto the HTML5 canvas */
function drawPoseOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  landmarks: NormalizedLandmark[],
  frame: PoseAnalysisFrame | null,
  isSimulator: boolean,
  mirrorX: boolean
): void {
  ctx.clearRect(0, 0, width, height);

  if (isSimulator) {
    // Sleek cyber-gym telemetry grid & floor horizon
    const grad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.45,
      20,
      width * 0.5,
      height * 0.5,
      width * 0.65
    );
    grad.addColorStop(0, '#111827');
    grad.addColorStop(1, '#070a10');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const gridStep = 36;
    for (let x = 0; x < width; x += gridStep) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += gridStep) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Ground plane
    const floorY = height * 0.89;
    ctx.strokeStyle = 'rgba(16, 185, 129, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(width * 0.08, floorY);
    ctx.lineTo(width * 0.92, floorY);
    ctx.stroke();
  }

  if (landmarks.length < 29) return;

  const faultJoints = new Set<number>();
  const warningJoints = new Set<number>();
  if (frame) {
    for (const issue of frame.issues) {
      for (const idx of issue.affectedJoints) {
        if (issue.severity === 'fault') {
          faultJoints.add(idx);
        } else if (issue.severity === 'warning') {
          warningJoints.add(idx);
        }
      }
    }
  }

  const toCanvas = (lm: NormalizedLandmark) => ({
    x: (mirrorX ? 1 - lm.x : lm.x) * width,
    y: lm.y * height,
  });

  // Draw skeleton bones
  for (const [aIdx, bIdx] of POSE_CONNECTIONS) {
    const a = landmarks[aIdx];
    const b = landmarks[bIdx];
    if (!a || !b) continue;
    if ((a.visibility ?? 1) < 0.25 || (b.visibility ?? 1) < 0.25) continue;

    const isFault = faultJoints.has(aIdx) || faultJoints.has(bIdx);
    const isWarn = !isFault && (warningJoints.has(aIdx) || warningJoints.has(bIdx));

    const pA = toCanvas(a);
    const pB = toCanvas(b);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = isFault ? 5 : isWarn ? 4 : 3.5;
    ctx.strokeStyle = isFault ? '#f43f5e' : isWarn ? '#f59e0b' : '#10b981';
    ctx.shadowBlur = isFault ? 14 : 8;
    ctx.shadowColor = isFault
      ? 'rgba(244, 63, 94, 0.85)'
      : isWarn
      ? 'rgba(245, 158, 11, 0.7)'
      : 'rgba(16, 185, 129, 0.65)';
    ctx.beginPath();
    ctx.moveTo(pA.x, pA.y);
    ctx.lineTo(pB.x, pB.y);
    ctx.stroke();
    ctx.restore();
  }

  // Draw keypoint nodes
  const majorJoints = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
  for (const idx of majorJoints) {
    const lm = landmarks[idx];
    if (!lm || (lm.visibility ?? 1) < 0.25) continue;
    const p = toCanvas(lm);
    const isFault = faultJoints.has(idx);
    const isWarn = !isFault && warningJoints.has(idx);

    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, idx === 0 ? 7 : isFault ? 6.5 : 5, 0, Math.PI * 2);
    ctx.fillStyle = isFault ? '#fb7185' : isWarn ? '#fbbf24' : '#34d399';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#090b10';
    ctx.stroke();
    ctx.restore();
  }

  // Draw floating joint angle badges near elbows, knees, and hips
  if (frame?.jointAngles) {
    const badges: Array<{ idx: number; label: string; value?: number; offsetX: number; offsetY: number }> = [
      { idx: LANDMARK.LEFT_ELBOW, label: 'ELB', value: frame.jointAngles.leftElbow, offsetX: 12, offsetY: -12 },
      { idx: LANDMARK.LEFT_HIP, label: 'HIP', value: frame.jointAngles.hipAlignment, offsetX: -54, offsetY: -14 },
      { idx: LANDMARK.LEFT_KNEE, label: 'KNEE', value: frame.jointAngles.leftKnee, offsetX: 12, offsetY: 14 },
    ];

    ctx.save();
    ctx.font = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (const badge of badges) {
      const lm = landmarks[badge.idx];
      if (!lm || badge.value === undefined || (lm.visibility ?? 1) < 0.35) continue;
      const p = toCanvas(lm);
      const text = `${badge.label} ${badge.value}°`;
      const textW = ctx.measureText(text).width;
      const bx = Math.max(8, Math.min(width - textW - 18, p.x + badge.offsetX));
      const by = Math.max(18, Math.min(height - 10, p.y + badge.offsetY));

      const isFault = faultJoints.has(badge.idx);
      ctx.fillStyle = isFault ? 'rgba(136, 19, 55, 0.88)' : 'rgba(9, 11, 16, 0.82)';
      ctx.strokeStyle = isFault ? 'rgba(244, 63, 94, 0.8)' : 'rgba(16, 185, 129, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx - 5, by - 12, textW + 10, 17, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isFault ? '#fda4af' : '#a7f3d0';
      ctx.fillText(text, bx, by);
    }
    ctx.restore();
  }
}

export const VisionCoach: React.FC<VisionCoachProps> = ({
  store,
  initialExercise = 'auto',
  onCloseGate,
}) => {
  const [inputSource, setInputSource] = useState<InputSource>('simulator');
  const [analyzerMode, setAnalyzerMode] = useState<VisionExerciseId | 'auto'>(initialExercise);
  const [simExercise, setSimExercise] = useState<VisionExerciseId>(
    initialExercise === 'auto' ? 'pushups' : initialExercise
  );
  const [simQuality, setSimQuality] = useState<SimulatedFormQuality>('good');
  const [simSpeed, setSimSpeed] = useState<number>(1);
  const [isRunning, setIsRunning] = useState<boolean>(true);
  const [autoCreditLive, setAutoCreditLive] = useState<boolean>(false);

  const [cameraStatus, setCameraStatus] = useState<'idle' | 'loading' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [analysisFrame, setAnalysisFrame] = useState<PoseAnalysisFrame | null>(null);
  const [bankBanner, setBankBanner] = useState<string | null>(null);
  const [rejectedFlash, setRejectedFlash] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const analyzerRef = useRef<PoseExerciseAnalyzer>(
    new PoseExerciseAnalyzer({
      mode: initialExercise,
      minFormScoreForCredit: store.state.vault.minFormScoreForCredit,
    })
  );

  // Track already auto-credited units in the current session to avoid double-banking
  const creditedUnitsRef = useRef<number>(0);
  const lastAlertBeepAtRef = useRef<number>(0);
  const simTimeRef = useRef<number>(0);

  // Keep refs to mutable state read inside rAF loop
  const stateRef = useRef({
    inputSource,
    simExercise,
    simQuality,
    simSpeed,
    isRunning,
    autoCreditLive,
    voiceEnabled: store.state.preferences.voiceCoachEnabled,
    soundEnabled: store.state.preferences.soundEffectsEnabled,
  });

  stateRef.current = {
    inputSource,
    simExercise,
    simQuality,
    simSpeed,
    isRunning,
    autoCreditLive,
    voiceEnabled: store.state.preferences.voiceCoachEnabled,
    soundEnabled: store.state.preferences.soundEffectsEnabled,
  };

  // Sync minFormScoreForCredit from vault settings
  useEffect(() => {
    analyzerRef.current.setMinFormScoreForCredit(store.state.vault.minFormScoreForCredit);
  }, [store.state.vault.minFormScoreForCredit]);

  // Sync analyzer mode when user switches Auto-Detect vs Manual
  const handleModeChange = useCallback((nextMode: VisionExerciseId | 'auto') => {
    setAnalyzerMode(nextMode);
    analyzerRef.current.setMode(nextMode);
    creditedUnitsRef.current = 0;
    if (nextMode !== 'auto') {
      setSimExercise(nextMode);
    }
    setAnalysisFrame(null);
  }, []);

  const handleResetSession = useCallback(() => {
    analyzerRef.current.reset();
    creditedUnitsRef.current = 0;
    simTimeRef.current = 0;
    setAnalysisFrame(null);
    setBankBanner(null);
  }, []);

  // Process a single pose frame, trigger audio/voice cues & optional auto-credit
  const processLandmarks = useCallback(
    (landmarks: NormalizedLandmark[], dt: number, isSim: boolean) => {
      const frame = analyzerRef.current.analyze(landmarks, dt);
      setAnalysisFrame(frame);

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          drawPoseOverlay(ctx, canvas.width, canvas.height, landmarks, frame, isSim, !isSim);
        }
      }

      const { soundEnabled, voiceEnabled, autoCreditLive: autoCredit } = stateRef.current;

      // Rep completion audio + voice feedback
      if (frame.repJustCompleted) {
        if (frame.repWasRejectedForForm) {
          setRejectedFlash(true);
          setTimeout(() => setRejectedFlash(false), 1200);
          if (soundEnabled) playFormAlertBeep();
          const fault = frame.issues.find((i) => i.severity === 'fault') ?? frame.issues[0];
          if (voiceEnabled && fault) {
            speakCue(`Rep rejected. ${fault.voiceCue}`, 1800);
          }
        } else {
          if (soundEnabled) playRepChime(frame.lastRepScore ?? frame.formScore);
          if (voiceEnabled && frame.validRepCount > 0 && frame.validRepCount % 5 === 0) {
            speakCue(`${frame.validRepCount} clean reps! Keep going!`, 2200);
          }
        }
      } else {
        // Real-time fault cue throttling
        const severeFault = frame.issues.find((i) => i.severity === 'fault');
        if (severeFault) {
          const now = Date.now();
          if (now - lastAlertBeepAtRef.current > 3200) {
            lastAlertBeepAtRef.current = now;
            if (soundEnabled) playFormAlertBeep();
            if (voiceEnabled) speakCue(severeFault.voiceCue, 3000);
          }
        }
      }

      // Optional live auto-crediting (banks each clean rep or every 5s of clean plank hold)
      if (autoCredit && frame.activeExercise) {
        const isPlank = frame.activeExercise === 'plank';
        const currentCleanUnits = isPlank ? Math.floor(frame.holdSeconds) : frame.validRepCount;
        const stepSize = isPlank ? 5 : 1;
        const uncredited = currentCleanUnits - creditedUnitsRef.current;

        if (uncredited >= stepSize) {
          const toBank = isPlank ? Math.floor(uncredited / 5) * 5 : uncredited;
          creditedUnitsRef.current += toBank;
          store.recordWorkoutSet({
            exerciseId: frame.activeExercise,
            units: toBank,
            formScore: frame.lastRepScore ?? frame.averageFormScore,
            verifiedByVision: true,
            routineName: 'AI Vision Live Auto-Credit',
          });
        }
      }
    },
    [store]
  );

  // Simulator animation loop
  useEffect(() => {
    if (inputSource !== 'simulator') return;

    let rafId = 0;
    let lastTimestamp = performance.now();

    const tick = (now: number) => {
      const rawDt = Math.min(0.05, Math.max(0.004, (now - lastTimestamp) / 1000));
      lastTimestamp = now;

      if (stateRef.current.isRunning) {
        const scaledDt = rawDt * stateRef.current.simSpeed;
        simTimeRef.current += scaledDt;
        const landmarks = generateSimulatedPose(
          stateRef.current.simExercise,
          simTimeRef.current,
          stateRef.current.simQuality
        );
        processLandmarks(landmarks, scaledDt, true);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [inputSource, processLandmarks]);

  // Live Camera + MediaPipe PoseLandmarker loop
  useEffect(() => {
    if (inputSource !== 'camera') {
      setCameraStatus('idle');
      setCameraError(null);
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let stream: MediaStream | null = null;
    let landmarker: {
      detectForVideo: (
        video: HTMLVideoElement,
        timestampMs: number
      ) => { landmarks?: NormalizedLandmark[][] };
      close?: () => void;
    } | null = null;

    const startCameraAI = async () => {
      setCameraStatus('loading');
      setCameraError(null);

      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            'Camera API is unavailable in this browser/context. Use HTTPS/localhost or switch to the Interactive AI Simulator.'
          );
        }

        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) throw new Error('Video surface failed to mount.');
        video.srcObject = stream;
        await video.play();

        const visionModule = await import('@mediapipe/tasks-vision');
        const vision = await visionModule.FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
        );

        const modelAssetPath =
          'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';

        try {
          landmarker = await visionModule.PoseLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath, delegate: 'GPU' },
            runningMode: 'VIDEO',
            numPoses: 1,
          });
        } catch {
          // Graceful fallback to CPU delegate if WebGL/GPU unavailable
          landmarker = await visionModule.PoseLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath, delegate: 'CPU' },
            runningMode: 'VIDEO',
            numPoses: 1,
          });
        }

        if (cancelled) {
          landmarker?.close?.();
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        setCameraStatus('active');

        let lastVideoTime = -1;
        let lastFrameMs = performance.now();

        const detectLoop = (nowMs: number) => {
          if (cancelled) return;
          const v = videoRef.current;
          if (v && landmarker && v.readyState >= 2 && stateRef.current.isRunning) {
            if (v.currentTime !== lastVideoTime) {
              const dt = Math.min(0.1, Math.max(0.01, (nowMs - lastFrameMs) / 1000));
              lastFrameMs = nowMs;
              lastVideoTime = v.currentTime;
              try {
                const res = landmarker.detectForVideo(v, nowMs);
                const pose = res.landmarks?.[0];
                if (pose && pose.length >= 29) {
                  processLandmarks(pose, dt, false);
                }
              } catch {
                // Skip transient frame errors cleanly
              }
            }
          }
          rafId = requestAnimationFrame(detectLoop);
        };

        rafId = requestAnimationFrame(detectLoop);
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Unable to initialize webcam or MediaPipe AI model.';
        setCameraError(msg);
        setCameraStatus('error');
      }
    };

    void startCameraAI();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      try {
        landmarker?.close?.();
      } catch {
        // ignore cleanup error
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [inputSource, processLandmarks]);

  const activeExercise: VisionExerciseId =
    analysisFrame?.activeExercise ?? (analyzerMode === 'auto' ? simExercise : analyzerMode);
  const isPlank = activeExercise === 'plank';

  const totalCleanUnits = isPlank
    ? Math.floor(analysisFrame?.holdSeconds ?? 0)
    : analysisFrame?.validRepCount ?? 0;
  const unbankedUnits = Math.max(0, totalCleanUnits - creditedUnitsRef.current);

  const exchangeRate = store.state.vault.exchangeRates[activeExercise] ?? {
    exerciseId: activeExercise,
    unitsRequired: 10,
    minutesRewarded: 1,
  };

  const previewScreenSeconds = useMemo(() => {
    if (unbankedUnits <= 0 || exchangeRate.unitsRequired <= 0) return 0;
    return Math.round(
      (unbankedUnits / exchangeRate.unitsRequired) * exchangeRate.minutesRewarded * 60
    );
  }, [unbankedUnits, exchangeRate]);

  const handleBankSet = useCallback(() => {
    if (unbankedUnits <= 0) return;
    const avgScore = analysisFrame?.averageFormScore ?? 90;
    const result = store.recordWorkoutSet({
      exerciseId: activeExercise,
      units: unbankedUnits,
      formScore: avgScore,
      verifiedByVision: true,
      routineName: inputSource === 'camera' ? 'Live Camera AI Vision' : 'AI Pose Simulator',
    });

    if (store.state.preferences.soundEffectsEnabled) {
      playUnlockFanfare();
    }
    if (store.state.preferences.voiceCoachEnabled) {
      speakCue(
        `Set banked! Earned ${formatDuration(result.screenSecondsEarned)} of screen time!`,
        1000
      );
    }

    setBankBanner(
      `Banked ${unbankedUnits} ${isPlank ? 'sec' : 'reps'} (${avgScore}% form) -> +${formatDuration(
        result.screenSecondsEarned
      )} screen time, +${result.xpEarned} XP, ${result.bossDamage} Boss DMG!`
    );

    analyzerRef.current.reset();
    creditedUnitsRef.current = 0;
    setAnalysisFrame(null);

    if (onCloseGate && result.screenSecondsEarned > 0) {
      setTimeout(() => onCloseGate(), 900);
    }
  }, [
    unbankedUnits,
    analysisFrame,
    store,
    activeExercise,
    inputSource,
    isPlank,
    onCloseGate,
  ]);

  const formScore = analysisFrame?.formScore ?? 100;
  const threshold = store.state.vault.minFormScoreForCredit;
  const scoreStyle = getScoreColorClasses(formScore, threshold);
  const issues: FormIssue[] = analysisFrame?.issues ?? [];
  const rejectedCount = Math.max(
    0,
    (analysisFrame?.repCount ?? 0) - (analysisFrame?.validRepCount ?? 0)
  );

  // Circular gauge math
  const gaugeRadius = 42;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const gaugeOffset = gaugeCircumference * (1 - Math.max(0, Math.min(100, formScore)) / 100);

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-3.5 backdrop-blur">
        <div className="flex flex-wrap items-center gap-2">
          {/* Source Toggle */}
          <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950 p-1">
            <button
              type="button"
              onClick={() => {
                setInputSource('simulator');
                handleResetSession();
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                inputSource === 'simulator'
                  ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              Interactive AI Simulator
            </button>
            <button
              type="button"
              onClick={() => {
                setInputSource('camera');
                handleResetSession();
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                inputSource === 'camera'
                  ? 'bg-emerald-500 text-zinc-950 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Camera className="h-3.5 w-3.5" />
              Live Camera AI
            </button>
          </div>

          {/* Analyzer Target Mode */}
          <select
            aria-label="Exercise Detection Mode"
            value={analyzerMode}
            onChange={(e) => handleModeChange(e.target.value as VisionExerciseId | 'auto')}
            className="rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-100 focus:border-emerald-500 focus:outline-none"
          >
            <option value="auto">Auto-Detect Exercise (AI)</option>
            {ALL_VISION_EXERCISES.map((id) => (
              <option key={id} value={id}>
                Target: {EXERCISE_LABELS[id]}
              </option>
            ))}
          </select>
        </div>

        {/* Audio, Voice & Auto-Credit Toggles */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              store.updatePreferences({
                voiceCoachEnabled: !store.state.preferences.voiceCoachEnabled,
              })
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
              store.state.preferences.voiceCoachEnabled
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {store.state.preferences.voiceCoachEnabled ? (
              <Volume2 className="h-3.5 w-3.5" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" />
            )}
            Voice Coach
          </button>

          <button
            type="button"
            onClick={() =>
              store.updatePreferences({
                soundEffectsEnabled: !store.state.preferences.soundEffectsEnabled,
              })
            }
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
              store.state.preferences.soundEffectsEnabled
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            SFX
          </button>

          <button
            type="button"
            onClick={() => setAutoCreditLive((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
              autoCreditLive
                ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
            }`}
            title="Automatically credit screen time after every clean rep or 5s clean plank"
          >
            <Zap className="h-3.5 w-3.5" />
            Auto-Credit: {autoCreditLive ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {/* Bank Confirmation Banner */}
      {bankBanner && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-sm text-emerald-200">
          <div className="flex items-center gap-2.5">
            <Award className="h-5 w-5 shrink-0 text-emerald-400" />
            <span className="font-medium">{bankBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setBankBanner(null)}
            className="text-xs font-semibold text-emerald-300 hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Split Grid: Viewport + Real-Time Telemetry HUD */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Live Video / Skeleton Canvas */}
        <div className="space-y-3 lg:col-span-8">
          <div className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl">
            {/* Aspect-ratio viewport */}
            <div className="relative aspect-[16/10] w-full bg-[#070a10]">
              {/* Hidden/underlying video element for Camera mode */}
              <video
                ref={videoRef}
                playsInline
                muted
                className={`absolute inset-0 h-full w-full -scale-x-100 object-cover ${
                  inputSource === 'camera' && cameraStatus === 'active'
                    ? 'opacity-90'
                    : 'pointer-events-none opacity-0'
                }`}
              />

              {/* HTML5 Skeleton Overlay Canvas */}
              <canvas
                ref={canvasRef}
                width={760}
                height={475}
                className="relative z-10 h-full w-full object-contain"
              />

              {/* Top-left Auto-Detected Exercise Badge + Confidence */}
              <div className="absolute left-3 top-3 z-20 flex flex-col gap-1.5 rounded-xl border border-zinc-800/90 bg-zinc-950/85 px-3 py-2 backdrop-blur-md">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    {analyzerMode === 'auto' ? 'AI Auto-Detected' : 'Locked Target'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-white">
                    {analysisFrame?.activeExercise
                      ? EXERCISE_LABELS[analysisFrame.activeExercise]
                      : 'Detecting movement...'}
                  </span>
                  {analysisFrame && (
                    <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                      {Math.round(analysisFrame.detectionConfidence * 100)}%
                    </span>
                  )}
                </div>
                <div className="h-1 w-36 overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-200"
                    style={{
                      width: `${Math.round((analysisFrame?.detectionConfidence ?? 0) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              {/* Top-right Phase Pill */}
              <div className="absolute right-3 top-3 z-20 flex items-center gap-2">
                <span className="rounded-xl border border-zinc-800 bg-zinc-950/85 px-2.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-zinc-300 backdrop-blur">
                  Phase: {analysisFrame?.phase ?? 'IDLE'}
                </span>
                {rejectedFlash && (
                  <span className="animate-bounce rounded-xl border border-rose-500/60 bg-rose-500/20 px-2.5 py-1 text-xs font-bold text-rose-200">
                    REP REJECTED (LOW FORM)
                  </span>
                )}
              </div>

              {/* Camera Loading / Error Overlay */}
              {inputSource === 'camera' && cameraStatus === 'loading' && (
                <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-zinc-950/90 p-6 text-center backdrop-blur">
                  <RefreshCw className="h-8 w-8 animate-spin text-emerald-400" />
                  <p className="text-sm font-semibold text-white">
                    Loading MediaPipe PoseLandmarker AI & Webcam...
                  </p>
                  <p className="max-w-sm text-xs text-zinc-400">
                    Grant camera permission when prompted. All pose inference runs locally on your
                    device.
                  </p>
                </div>
              )}

              {inputSource === 'camera' && cameraStatus === 'error' && (
                <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 bg-zinc-950/95 p-6 text-center backdrop-blur">
                  <ShieldAlert className="h-10 w-10 text-rose-400" />
                  <p className="text-base font-bold text-white">Camera / Vision AI Unavailable</p>
                  <p className="max-w-md text-xs text-zinc-400">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setInputSource('simulator');
                      handleResetSession();
                    }}
                    className="mt-1 inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400"
                  >
                    <Cpu className="h-4 w-4" />
                    Switch to Interactive AI Simulator
                  </button>
                </div>
              )}

              {/* Bottom Controls Overlay */}
              <div className="absolute bottom-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsRunning((r) => !r)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950/85 px-3 py-1.5 text-xs font-semibold text-zinc-100 backdrop-blur transition hover:border-emerald-500/60"
                  >
                    {isRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {isRunning ? 'Pause' : 'Resume'}
                  </button>
                  <button
                    type="button"
                    onClick={handleResetSession}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950/85 px-3 py-1.5 text-xs font-semibold text-zinc-300 backdrop-blur transition hover:border-zinc-500 hover:text-white"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Reset
                  </button>
                </div>

                {/* Legend */}
                <div className="hidden items-center gap-3 rounded-xl border border-zinc-800/80 bg-zinc-950/80 px-3 py-1.5 text-[11px] text-zinc-400 backdrop-blur sm:flex">
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" /> Optimal
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-amber-400" /> Warning
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-rose-500" /> Form Fault
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Interactive Simulator Deck */}
          {inputSource === 'simulator' && (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                    Interactive AI Simulator Deck
                  </h3>
                  <p className="text-xs text-zinc-400">
                    Test live Auto-Recognition & Form Correction without a webcam — toggle Good vs
                    Faulty form to watch joints turn crimson and low-form reps get rejected!
                  </p>
                </div>

                {/* Good vs Faulty Form Toggle */}
                <div className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950 p-1">
                  <button
                    type="button"
                    onClick={() => setSimQuality('good')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      simQuality === 'good'
                        ? 'bg-emerald-500 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Good Form (95%+)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimQuality('faulty')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      simQuality === 'faulty'
                        ? 'bg-rose-500 text-white'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Faulty Form (Alert)
                  </button>
                </div>
              </div>

              {/* Exercise Selector Pills + Playback Speed */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {ALL_VISION_EXERCISES.map((ex) => (
                    <button
                      key={ex}
                      type="button"
                      onClick={() => {
                        setSimExercise(ex);
                        if (analyzerMode !== 'auto') {
                          handleModeChange(ex);
                        }
                      }}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        simExercise === ex
                          ? 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      {EXERCISE_LABELS[ex]}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 text-xs text-zinc-400">
                  <span>Speed:</span>
                  {[0.75, 1, 1.5].map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setSimSpeed(spd)}
                      className={`rounded-lg px-2 py-1 font-mono text-[11px] font-semibold transition ${
                        simSpeed === spd
                          ? 'bg-zinc-700 text-white'
                          : 'bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Huge Rep/Hold Counter, Form Gauge, Alerts & Screen-Time Banking */}
        <div className="flex flex-col gap-4 lg:col-span-4">
          {/* Primary Counter + Form Efficiency Gauge */}
          <div className="grid grid-cols-2 gap-3">
            {/* Rep Counter / Hold Timer Card */}
            <div className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  {isPlank ? 'Clean Hold' : 'Valid Reps'}
                </span>
                {isPlank ? (
                  <Timer className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Activity className="h-4 w-4 text-emerald-400" />
                )}
              </div>

              <div className="my-2">
                <div className="font-mono text-5xl font-black tracking-tight text-white">
                  {isPlank
                    ? `${(analysisFrame?.holdSeconds ?? 0).toFixed(1)}s`
                    : analysisFrame?.validRepCount ?? 0}
                </div>
                {!isPlank && rejectedCount > 0 && (
                  <p className="mt-1 text-[11px] font-semibold text-rose-400">
                    {rejectedCount} rejected (&lt;{threshold}% form)
                  </p>
                )}
                {isPlank && (
                  <p className="mt-1 text-[11px] text-zinc-400">
                    {formScore >= threshold ? 'Timer active' : 'Paused — fix alignment'}
                  </p>
                )}
              </div>

              <div className="text-[11px] text-zinc-500">
                Rate: {exchangeRate.unitsRequired} {isPlank ? 's' : 'reps'} ={' '}
                {exchangeRate.minutesRewarded}m screen
              </div>
            </div>

            {/* Form Efficiency Gauge Card */}
            <div className="flex flex-col items-center justify-between rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
              <div className="flex w-full items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  Form Score
                </span>
                <Gauge className={`h-4 w-4 ${scoreStyle.text}`} />
              </div>

              <div className="relative my-1 flex items-center justify-center">
                <svg className="h-24 w-24 -rotate-90" viewBox="0 0 100 100">
                  <circle
                    cx="50"
                    cy="50"
                    r={gaugeRadius}
                    fill="none"
                    stroke="#1f2937"
                    strokeWidth="9"
                  />
                  <circle
                    cx="50"
                    cy="50"
                    r={gaugeRadius}
                    fill="none"
                    stroke={scoreStyle.stroke}
                    strokeWidth="9"
                    strokeLinecap="round"
                    strokeDasharray={gaugeCircumference}
                    strokeDashoffset={gaugeOffset}
                    className="transition-all duration-150"
                  />
                </svg>
                <div className="absolute flex flex-col items-center">
                  <span className={`font-mono text-2xl font-black ${scoreStyle.text}`}>
                    {formScore}%
                  </span>
                  <span className="text-[10px] text-zinc-500">
                    Avg {analysisFrame?.averageFormScore ?? 100}%
                  </span>
                </div>
              </div>

              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${scoreStyle.bg} ${scoreStyle.text}`}>
                {scoreStyle.label}
              </span>
            </div>
          </div>

          {/* Live Screen-Time Unlock Preview & Bank Button */}
          <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-950/40 via-zinc-900/90 to-zinc-950 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                Session Unlock Preview
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-300">
                <Flame className="h-3 w-3" />
                {store.state.gamification.comboMultiplier.toFixed(2)}x Combo
              </span>
            </div>

            <div className="mt-2 flex items-baseline justify-between">
              <div>
                <div className="font-mono text-3xl font-black text-emerald-300">
                  +{formatDuration(previewScreenSeconds)}
                </div>
                <p className="text-xs text-zinc-400">
                  {unbankedUnits} clean {isPlank ? 'sec' : 'reps'} ready to bank
                  {autoCreditLive && creditedUnitsRef.current > 0
                    ? ` (${creditedUnitsRef.current} auto-credited)`
                    : ''}
                </p>
              </div>
              <div className="text-right text-xs text-zinc-400">
                <div>Vault Bank</div>
                <div className="font-mono text-sm font-bold text-white">
                  {formatDuration(store.state.vault.bankSeconds)}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={unbankedUnits <= 0}
              onClick={handleBankSet}
              className={`mt-3 flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold transition ${
                unbankedUnits > 0
                  ? 'animate-pulse-glow bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                  : 'cursor-not-allowed border border-zinc-800 bg-zinc-900 text-zinc-500'
              }`}
            >
              <CheckCircle2 className="h-4 w-4" />
              {unbankedUnits > 0
                ? `Bank & Complete Set (+${formatDuration(previewScreenSeconds)})`
                : `Complete clean ${isPlank ? 'hold seconds' : 'reps'} to earn time`}
            </button>
          </div>

          {/* Live Form Correction Alert Cards */}
          <div className="flex-1 rounded-2xl border border-zinc-800 bg-zinc-900/80 p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                Real-Time Form Diagnostics
              </h3>
              <span className="font-mono text-[11px] text-zinc-500">
                Min credit: {threshold}%
              </span>
            </div>

            {issues.length === 0 ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
                <div>
                  <p className="text-xs font-bold text-emerald-300">Textbook Biomechanics</p>
                  <p className="mt-0.5 text-xs text-zinc-400">
                    Joint alignment and range of motion are locked in. Keep driving clean reps for
                    full screen-time &amp; XP multipliers.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {issues.map((issue) => {
                  const isFault = issue.severity === 'fault';
                  return (
                    <div
                      key={issue.code}
                      className={`flex items-start gap-2.5 rounded-xl border p-3 ${
                        isFault
                          ? 'border-rose-500/40 bg-rose-500/15'
                          : 'border-amber-500/35 bg-amber-500/10'
                      }`}
                    >
                      <AlertTriangle
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          isFault ? 'text-rose-400' : 'text-amber-400'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-extrabold uppercase tracking-wider ${
                              isFault ? 'text-rose-300' : 'text-amber-300'
                            }`}
                          >
                            {isFault ? 'Form Fault' : 'Coaching Cue'}
                          </span>
                          <span className="font-mono text-[10px] text-zinc-500">{issue.code}</span>
                        </div>
                        <p className="mt-0.5 text-xs font-medium text-zinc-100">{issue.message}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Live Joint Angles Mini Grid */}
            {analysisFrame?.jointAngles && Object.keys(analysisFrame.jointAngles).length > 0 && (
              <div className="mt-3 grid grid-cols-3 gap-1.5 border-t border-zinc-800 pt-3">
                <div className="rounded-lg bg-zinc-950 px-2 py-1.5 text-center">
                  <div className="text-[10px] text-zinc-500">Elbow</div>
                  <div className="font-mono text-xs font-bold text-zinc-200">
                    {analysisFrame.jointAngles.leftElbow}°
                  </div>
                </div>
                <div className="rounded-lg bg-zinc-950 px-2 py-1.5 text-center">
                  <div className="text-[10px] text-zinc-500">Knee</div>
                  <div className="font-mono text-xs font-bold text-zinc-200">
                    {analysisFrame.jointAngles.leftKnee}°
                  </div>
                </div>
                <div className="rounded-lg bg-zinc-950 px-2 py-1.5 text-center">
                  <div className="text-[10px] text-zinc-500">Hip Line</div>
                  <div className="font-mono text-xs font-bold text-zinc-200">
                    {analysisFrame.jointAngles.hipAlignment}°
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
