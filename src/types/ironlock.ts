export type MuscleGroup =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'biceps'
  | 'triceps'
  | 'core'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'calves'
  | 'full_body';

export type EquipmentType =
  | 'bodyweight'
  | 'dumbbells'
  | 'barbell'
  | 'pullup_bar'
  | 'bands'
  | 'kettlebell'
  | 'bench';

export type FitnessGoal =
  | 'hypertrophy'
  | 'strength'
  | 'fat_loss'
  | 'calisthenics'
  | 'endurance';

export type DifficultyLevel = 'beginner' | 'intermediate' | 'advanced';

export type VisionExerciseId =
  | 'pushups'
  | 'squats'
  | 'lunges'
  | 'jumping_jacks'
  | 'plank'
  | 'bicep_curls'
  | 'shoulder_press';

export type ExerciseId = VisionExerciseId | string;

export type TrackingMode = 'reps' | 'hold_seconds';

export interface ExerciseDefinition {
  id: ExerciseId;
  name: string;
  category: 'push' | 'pull' | 'legs' | 'core' | 'cardio' | 'custom';
  primaryMuscles: MuscleGroup[];
  secondaryMuscles: MuscleGroup[];
  equipment: EquipmentType[];
  difficulty: DifficultyLevel;
  trackingMode: TrackingMode;
  visionSupported: boolean;
  /** Default units (reps or hold seconds) required to earn 1 minute of screen time */
  defaultUnitsPerMinute: number;
  /** Base XP earned per clean rep or per 5s of clean hold */
  xpPerUnit: number;
  /** Base Boss damage dealt per clean rep or per 5s of clean hold */
  bossDamagePerUnit: number;
  formTips: string[];
  description: string;
  isCustom?: boolean;
}

export interface NormalizedLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export type FormSeverity = 'optimal' | 'warning' | 'fault';

export interface FormIssue {
  code: string;
  message: string;
  voiceCue: string;
  severity: FormSeverity;
  /** MediaPipe landmark indices involved so UI can color offending bones */
  affectedJoints: number[];
}

export type RepPhase = 'IDLE' | 'READY' | 'ECCENTRIC' | 'BOTTOM' | 'CONCENTRIC' | 'HOLDING';

export interface PoseAnalysisFrame {
  detectedExercise: VisionExerciseId | null;
  detectionConfidence: number; // 0..1
  activeExercise: VisionExerciseId | null;
  phase: RepPhase;
  repCount: number;
  validRepCount: number;
  holdSeconds: number;
  formScore: number; // 0..100
  averageFormScore: number; // 0..100
  jointAngles: Record<string, number>;
  issues: FormIssue[];
  repJustCompleted: boolean;
  repWasRejectedForForm: boolean;
  lastRepScore: number | null;
}

export type LockStrictness = 'nudge' | 'gate' | 'hardcore';

export interface GuardedApp {
  id: string;
  name: string;
  platform: 'windows' | 'android' | 'both';
  /** Windows executable name e.g. discord.exe */
  processName?: string;
  /** Android package ID e.g. com.zhiliaoapp.musically */
  androidPackage?: string;
  category: 'social' | 'gaming' | 'video' | 'browser' | 'custom';
  enabled: boolean;
  dailyUsedSeconds: number;
}

export interface ExchangeRateRule {
  exerciseId: ExerciseId;
  /** How many reps (or hold seconds) are needed to earn `minutesRewarded` */
  unitsRequired: number;
  /** Screen-time minutes awarded when `unitsRequired` are completed */
  minutesRewarded: number;
}

export interface ScreenTimeVaultState {
  /** Remaining earned screen time in seconds */
  bankSeconds: number;
  /** Total earned today in seconds */
  earnedTodaySeconds: number;
  /** Total spent today in seconds */
  spentTodaySeconds: number;
  /** Whether app blocking enforcement is active */
  lockEnabled: boolean;
  strictness: LockStrictness;
  /** Minimum AI form efficiency (0-100) for a rep to unlock screen time */
  minFormScoreForCredit: number;
  /** Daily max earn cap (0 = unlimited) */
  dailyCapMinutes: number;
  /** Guarded apps across PC & Android */
  guardedApps: GuardedApp[];
  /** Currently active guarded app (simulated or detected by native bridge) */
  activeGuardedAppId: string | null;
  /** Whether the Lock Gate modal is currently intercepting the user */
  isGateLocked: boolean;
  /** Adjustable rep-to-minute rates per exercise */
  exchangeRates: Record<string, ExchangeRateRule>;
  /** Emergency unlock passes left today */
  emergencyPassesRemaining: number;
}

export interface AthleteAttributes {
  strength: number;
  endurance: number;
  agility: number;
  core: number;
}

export interface BossEncounter {
  id: string;
  name: string;
  title: string;
  maxHp: number;
  currentHp: number;
  level: number;
  rewardCoins: number;
  rewardXp: number;
  defeatedCount: number;
  taunt: string;
}

export interface AchievementBadge {
  id: string;
  title: string;
  description: string;
  icon: string;
  unlockedAt: string | null;
  progress: number;
  target: number;
}

export interface GamificationState {
  xp: number;
  level: number;
  rankTitle: string;
  coins: number;
  streakDays: number;
  bestStreakDays: number;
  streakFreezes: number;
  lastWorkoutDate: string | null; // YYYY-MM-DD
  dailyGoalXp: number;
  todayXp: number;
  attributes: AthleteAttributes;
  boss: BossEncounter;
  badges: AchievementBadge[];
  comboMultiplier: number;
}

export interface RoutineExerciseItem {
  id: string;
  exerciseId: ExerciseId;
  sets: number;
  targetUnits: number; // reps or seconds
  restSeconds: number;
  targetWeightKg?: number;
  notes?: string;
}

export interface WorkoutRoutine {
  id: string;
  name: string;
  description: string;
  goal: FitnessGoal;
  difficulty: DifficultyLevel;
  estimatedMinutes: number;
  exercises: RoutineExerciseItem[];
  isUserCurated: boolean;
  createdAt: string;
}

export interface UserWorkoutPreferences {
  goal: FitnessGoal;
  difficulty: DifficultyLevel;
  availableEquipment: EquipmentType[];
  sessionMinutes: number;
  focusMuscles: MuscleGroup[];
  excludedExercises: ExerciseId[];
  voiceCoachEnabled: boolean;
  soundEffectsEnabled: boolean;
}

export interface LoggedSet {
  setNumber: number;
  units: number; // reps or seconds
  weightKg: number;
  formScore: number; // 0-100
  verifiedByVision: boolean;
  completedAt: string;
}

export interface WorkoutSessionLog {
  id: string;
  date: string; // ISO
  routineName: string;
  exerciseId: ExerciseId;
  exerciseName: string;
  sets: LoggedSet[];
  totalUnits: number;
  avgFormScore: number;
  xpEarned: number;
  screenSecondsEarned: number;
  bossDamageDealt: number;
  isPersonalRecord: boolean;
}

export interface MuscleRecoverySnapshot {
  muscle: MuscleGroup;
  recoveryPercent: number; // 0 = completely fatigued, 100 = fully recovered
  lastTrainedHoursAgo: number | null;
  status: 'fresh' | 'recovering' | 'fatigued';
}

export type AppTab = 'dashboard' | 'vision' | 'vault' | 'curate' | 'analytics';
