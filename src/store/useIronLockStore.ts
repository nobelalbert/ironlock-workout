import { useCallback, useEffect, useState } from 'react';
import {
  BUILTIN_EXERCISES,
  DEFAULT_GUARDED_APPS,
  STARTER_ROUTINES,
  buildDefaultExchangeRates,
} from '../data/exerciseCatalog';
import type {
  AppTab,
  AchievementBadge,
  BossEncounter,
  ExchangeRateRule,
  ExerciseDefinition,
  GamificationState,
  GuardedApp,
  LockStrictness,
  LoggedSet,
  ScreenTimeVaultState,
  UserWorkoutPreferences,
  WorkoutRoutine,
  WorkoutSessionLog,
} from '../types/ironlock';

const STORAGE_KEY = 'ironlock_state_v1';

export interface IronLockAppState {
  activeTab: AppTab;
  exercises: ExerciseDefinition[];
  routines: WorkoutRoutine[];
  preferences: UserWorkoutPreferences;
  vault: ScreenTimeVaultState;
  gamification: GamificationState;
  logs: WorkoutSessionLog[];
  activeRoutineId: string | null;
  lastCelebration: string | null;
}

const DEFAULT_BADGES: AchievementBadge[] = [
  {
    id: 'first-unlock',
    title: 'Keymaster',
    description: 'Earn your first minute of screen time through verified reps.',
    icon: 'key',
    unlockedAt: null,
    progress: 0,
    target: 1,
  },
  {
    id: 'form-perfectionist',
    title: 'Form Sniper',
    description: 'Complete a set with 92%+ average AI form efficiency.',
    icon: 'target',
    unlockedAt: null,
    progress: 0,
    target: 92,
  },
  {
    id: 'streak-7',
    title: 'Unbreakable Week',
    description: 'Maintain a 7-day IronLock workout streak.',
    icon: 'flame',
    unlockedAt: null,
    progress: 0,
    target: 7,
  },
  {
    id: 'boss-slayer',
    title: 'Doomscroll Slayer',
    description: 'Defeat your first RPG Workout Boss.',
    icon: 'sword',
    unlockedAt: null,
    progress: 0,
    target: 1,
  },
  {
    id: 'rep-century',
    title: 'Century Club',
    description: 'Log 100 total reps across any exercises.',
    icon: 'trophy',
    unlockedAt: null,
    progress: 0,
    target: 100,
  },
];

const DEFAULT_BOSS: BossEncounter = {
  id: 'boss-1',
  name: 'The Doomscroll Golem',
  title: 'Lv.1 Feed Devourer',
  maxHp: 500,
  currentHp: 500,
  level: 1,
  rewardCoins: 150,
  rewardXp: 300,
  defeatedCount: 0,
  taunt: 'Just five more minutes of scrolling... you can skip today.',
};

const BOSS_ROSTER = [
  {
    name: 'The Doomscroll Golem',
    title: 'Feed Devourer',
    taunt: 'Just five more minutes of scrolling... you can skip today.',
  },
  {
    name: 'Sloth Leviathan',
    title: 'Lord of the Couch',
    taunt: 'Gravity is heavy today. Why bother standing up?',
  },
  {
    name: 'Algorithm Phantom',
    title: 'Infinite Feed Weaver',
    taunt: 'Your attention belongs to the feed, not the iron.',
  },
  {
    name: 'Burnout Hydra',
    title: 'Breaker of Streaks',
    taunt: 'Skip one day and your flame dies forever.',
  },
];

export function computeRankTitle(level: number): string {
  if (level >= 20) return 'Apex Sovereign';
  if (level >= 15) return 'Iron Titan';
  if (level >= 10) return 'Discipline Vanguard';
  if (level >= 6) return 'Steel Forged';
  if (level >= 3) return 'Kinetic Challenger';
  return 'Iron Initiate';
}

export function xpRequiredForLevel(level: number): number {
  return Math.round(180 * Math.pow(1.22, Math.max(0, level - 1)));
}

export function createInitialState(): IronLockAppState {
  return {
    activeTab: 'dashboard',
    exercises: BUILTIN_EXERCISES,
    routines: STARTER_ROUTINES,
    preferences: {
      goal: 'calisthenics',
      difficulty: 'intermediate',
      availableEquipment: ['bodyweight', 'dumbbells'],
      sessionMinutes: 20,
      focusMuscles: ['chest', 'quads', 'core'],
      excludedExercises: [],
      voiceCoachEnabled: true,
      soundEffectsEnabled: true,
    },
    vault: {
      bankSeconds: 180, // Start with 3:00 starter bank so user sees live countdown immediately
      earnedTodaySeconds: 180,
      spentTodaySeconds: 0,
      lockEnabled: true,
      strictness: 'gate',
      minFormScoreForCredit: 70,
      dailyCapMinutes: 120,
      guardedApps: DEFAULT_GUARDED_APPS,
      activeGuardedAppId: null,
      isGateLocked: false,
      exchangeRates: buildDefaultExchangeRates(BUILTIN_EXERCISES),
      emergencyPassesRemaining: 1,
    },
    gamification: {
      xp: 60,
      level: 1,
      rankTitle: computeRankTitle(1),
      coins: 80,
      streakDays: 1,
      bestStreakDays: 1,
      streakFreezes: 1,
      lastWorkoutDate: null,
      dailyGoalXp: 250,
      todayXp: 60,
      attributes: {
        strength: 12,
        endurance: 10,
        agility: 10,
        core: 11,
      },
      boss: DEFAULT_BOSS,
      badges: DEFAULT_BADGES,
      comboMultiplier: 1.0,
    },
    logs: [],
    activeRoutineId: STARTER_ROUTINES[0].id,
    lastCelebration: null,
  };
}

function loadPersistedState(): IronLockAppState {
  if (typeof window === 'undefined') return createInitialState();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<IronLockAppState>;
    const initial = createInitialState();
    return {
      ...initial,
      ...parsed,
      vault: {
        ...initial.vault,
        ...(parsed.vault ?? {}),
        exchangeRates: {
          ...initial.vault.exchangeRates,
          ...(parsed.vault?.exchangeRates ?? {}),
        },
      },
      gamification: {
        ...initial.gamification,
        ...(parsed.gamification ?? {}),
      },
      preferences: {
        ...initial.preferences,
        ...(parsed.preferences ?? {}),
      },
    };
  } catch {
    return createInitialState();
  }
}

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface RecordWorkoutInput {
  exerciseId: string;
  units: number; // reps or hold seconds
  formScore: number; // 0..100
  weightKg?: number;
  verifiedByVision?: boolean;
  routineName?: string;
}

export interface RecordWorkoutResult {
  screenSecondsEarned: number;
  xpEarned: number;
  bossDamage: number;
  bossDefeated: boolean;
  isPersonalRecord: boolean;
  rejectedForLowForm: boolean;
}

export function useIronLockStore() {
  const [state, setState] = useState<IronLockAppState>(loadPersistedState);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage quota or private mode
    }
  }, [state]);

  const setActiveTab = useCallback((tab: AppTab) => {
    setState((prev) => ({ ...prev, activeTab: tab }));
  }, []);

  const clearCelebration = useCallback(() => {
    setState((prev) => ({ ...prev, lastCelebration: null }));
  }, []);

  const recordWorkoutSet = useCallback(
    (input: RecordWorkoutInput): RecordWorkoutResult => {
      let result: RecordWorkoutResult = {
        screenSecondsEarned: 0,
        xpEarned: 0,
        bossDamage: 0,
        bossDefeated: false,
        isPersonalRecord: false,
        rejectedForLowForm: false,
      };

      setState((prev) => {
        const ex =
          prev.exercises.find((e) => e.id === input.exerciseId) ?? prev.exercises[0];
        const safeUnits = Math.max(1, Math.round(input.units));
        const safeForm = Math.max(0, Math.min(100, Math.round(input.formScore)));
        const rate = prev.vault.exchangeRates[ex.id] ?? {
          exerciseId: ex.id,
          unitsRequired: ex.defaultUnitsPerMinute,
          minutesRewarded: 1,
        };

        const rejectedForLowForm =
          Boolean(input.verifiedByVision) && safeForm < prev.vault.minFormScoreForCredit;

        const formMultiplier = safeForm >= 92 ? 1.25 : safeForm >= 80 ? 1.1 : 1.0;

        // Calculate screen time earned
        let screenSecondsEarned = 0;
        if (!rejectedForLowForm && rate.unitsRequired > 0) {
          const rawSeconds = Math.round(
            (safeUnits / rate.unitsRequired) * rate.minutesRewarded * 60
          );
          if (prev.vault.dailyCapMinutes > 0) {
            const capSeconds = prev.vault.dailyCapMinutes * 60;
            const remainingCap = Math.max(0, capSeconds - prev.vault.earnedTodaySeconds);
            screenSecondsEarned = Math.min(rawSeconds, remainingCap);
          } else {
            screenSecondsEarned = rawSeconds;
          }
        }

        // Personal Record check
        const priorMax = prev.logs
          .filter((l) => l.exerciseId === ex.id)
          .reduce((max, l) => Math.max(max, l.totalUnits), 0);
        const isPersonalRecord = priorMax > 0 && safeUnits > priorMax;

        // Gamification XP, Coins, Boss Damage, Streak
        const xpEarned = Math.round(
          safeUnits * ex.xpPerUnit * formMultiplier * prev.gamification.comboMultiplier
        );
        const coinsEarned = Math.max(2, Math.round(xpEarned * 0.25));
        const bossDamage = Math.round(safeUnits * ex.bossDamagePerUnit * formMultiplier);

        let nextXp = prev.gamification.xp + xpEarned;
        let nextLevel = prev.gamification.level;
        while (nextXp >= xpRequiredForLevel(nextLevel)) {
          nextXp -= xpRequiredForLevel(nextLevel);
          nextLevel += 1;
        }

        // Boss progression
        let nextBoss = { ...prev.gamification.boss };
        let bossDefeated = false;
        let bonusCoins = 0;
        if (nextBoss.currentHp - bossDamage <= 0) {
          bossDefeated = true;
          bonusCoins = nextBoss.rewardCoins;
          const nextDefeated = nextBoss.defeatedCount + 1;
          const nextBossLevel = nextBoss.level + 1;
          const template = BOSS_ROSTER[nextDefeated % BOSS_ROSTER.length];
          const newMaxHp = Math.round(500 * Math.pow(1.35, nextBossLevel - 1));
          nextBoss = {
            id: `boss-${nextBossLevel}`,
            name: template.name,
            title: `Lv.${nextBossLevel} ${template.title}`,
            maxHp: newMaxHp,
            currentHp: newMaxHp,
            level: nextBossLevel,
            rewardCoins: Math.round(150 * nextBossLevel),
            rewardXp: Math.round(300 * nextBossLevel),
            defeatedCount: nextDefeated,
            taunt: template.taunt,
          };
        } else {
          nextBoss.currentHp = Math.max(0, nextBoss.currentHp - bossDamage);
        }

        // Streak update
        const today = todayKey();
        let nextStreak = prev.gamification.streakDays;
        if (prev.gamification.lastWorkoutDate !== today) {
          if (prev.gamification.lastWorkoutDate) {
            const diffDays = Math.round(
              (new Date(today).getTime() -
                new Date(prev.gamification.lastWorkoutDate).getTime()) /
                86_400_000
            );
            nextStreak = diffDays <= 1 ? prev.gamification.streakDays + 1 : 1;
          } else {
            nextStreak = Math.max(1, prev.gamification.streakDays);
          }
        }

        // Attribute growth based on muscle category
        const attrs = { ...prev.gamification.attributes };
        if (ex.category === 'push' || ex.category === 'pull') attrs.strength += 1;
        if (ex.category === 'legs' || ex.category === 'cardio') attrs.agility += 1;
        if (ex.category === 'core') attrs.core += 1;
        attrs.endurance += 1;

        const nowIso = new Date().toISOString();
        const loggedSet: LoggedSet = {
          setNumber: 1,
          units: safeUnits,
          weightKg: input.weightKg ?? 0,
          formScore: safeForm,
          verifiedByVision: Boolean(input.verifiedByVision),
          completedAt: nowIso,
        };

        const newLog: WorkoutSessionLog = {
          id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          date: nowIso,
          routineName: input.routineName ?? 'Quick Iron Session',
          exerciseId: ex.id,
          exerciseName: ex.name,
          sets: [loggedSet],
          totalUnits: safeUnits,
          avgFormScore: safeForm,
          xpEarned,
          screenSecondsEarned,
          bossDamageDealt: bossDamage,
          isPersonalRecord,
        };

        const nextLogs = [newLog, ...prev.logs].slice(0, 200);
        const totalRepsEver = nextLogs.reduce((sum, l) => sum + l.totalUnits, 0);

        const nextBadges = prev.gamification.badges.map((b) => {
          if (b.unlockedAt) return b;
          let progress = b.progress;
          if (b.id === 'first-unlock' && screenSecondsEarned >= 60) progress = 1;
          if (b.id === 'form-perfectionist') progress = Math.max(progress, safeForm);
          if (b.id === 'streak-7') progress = nextStreak;
          if (b.id === 'boss-slayer') progress = nextBoss.defeatedCount;
          if (b.id === 'rep-century') progress = totalRepsEver;
          const unlockedAt = progress >= b.target ? nowIso : null;
          return { ...b, progress, unlockedAt };
        });

        const nextBankSeconds = prev.vault.bankSeconds + screenSecondsEarned;

        result = {
          screenSecondsEarned,
          xpEarned,
          bossDamage,
          bossDefeated,
          isPersonalRecord,
          rejectedForLowForm,
        };

        let celebration: string | null = null;
        if (bossDefeated) {
          celebration = `BOSS DEFEATED! +${bonusCoins} IronCoins & next titan unlocked!`;
        } else if (isPersonalRecord) {
          celebration = `NEW PERSONAL RECORD on ${ex.name}: ${safeUnits}!`;
        } else if (screenSecondsEarned >= 60) {
          celebration = `+${Math.round(screenSecondsEarned / 60)}m screen time banked (${safeForm}% form)!`;
        }

        return {
          ...prev,
          logs: nextLogs,
          lastCelebration: celebration ?? prev.lastCelebration,
          vault: {
            ...prev.vault,
            bankSeconds: nextBankSeconds,
            earnedTodaySeconds: prev.vault.earnedTodaySeconds + screenSecondsEarned,
            isGateLocked: nextBankSeconds > 0 ? false : prev.vault.isGateLocked,
          },
          gamification: {
            ...prev.gamification,
            xp: nextXp,
            level: nextLevel,
            rankTitle: computeRankTitle(nextLevel),
            coins: prev.gamification.coins + coinsEarned + bonusCoins,
            streakDays: nextStreak,
            bestStreakDays: Math.max(prev.gamification.bestStreakDays, nextStreak),
            lastWorkoutDate: today,
            todayXp: prev.gamification.todayXp + xpEarned,
            attributes: attrs,
            boss: nextBoss,
            badges: nextBadges,
            comboMultiplier: Math.min(2.5, Number((prev.gamification.comboMultiplier + 0.05).toFixed(2))),
          },
        };
      });

      return result;
    },
    []
  );

  // Vault controls
  const setExchangeRate = useCallback((rule: ExchangeRateRule) => {
    setState((prev) => ({
      ...prev,
      vault: {
        ...prev.vault,
        exchangeRates: {
          ...prev.vault.exchangeRates,
          [rule.exerciseId]: rule,
        },
      },
    }));
  }, []);

  const updateVaultSettings = useCallback(
    (patch: Partial<Pick<ScreenTimeVaultState, 'lockEnabled' | 'strictness' | 'minFormScoreForCredit' | 'dailyCapMinutes'>>) => {
      setState((prev) => ({
        ...prev,
        vault: { ...prev.vault, ...patch },
      }));
    },
    []
  );

  const toggleGuardedApp = useCallback((appId: string) => {
    setState((prev) => ({
      ...prev,
      vault: {
        ...prev.vault,
        guardedApps: prev.vault.guardedApps.map((a) =>
          a.id === appId ? { ...a, enabled: !a.enabled } : a
        ),
      },
    }));
  }, []);

  const addGuardedApp = useCallback((app: Omit<GuardedApp, 'id' | 'dailyUsedSeconds'>) => {
    setState((prev) => ({
      ...prev,
      vault: {
        ...prev.vault,
        guardedApps: [
          ...prev.vault.guardedApps,
          {
            ...app,
            id: `app-${Date.now()}`,
            dailyUsedSeconds: 0,
          },
        ],
      },
    }));
  }, []);

  const removeGuardedApp = useCallback((appId: string) => {
    setState((prev) => ({
      ...prev,
      vault: {
        ...prev.vault,
        guardedApps: prev.vault.guardedApps.filter((a) => a.id !== appId),
        activeGuardedAppId:
          prev.vault.activeGuardedAppId === appId ? null : prev.vault.activeGuardedAppId,
      },
    }));
  }, []);

  const setActiveGuardedApp = useCallback((appId: string | null) => {
    setState((prev) => {
      if (!appId) {
        return {
          ...prev,
          vault: { ...prev.vault, activeGuardedAppId: null, isGateLocked: false },
        };
      }
      const needsLock = prev.vault.lockEnabled && prev.vault.bankSeconds <= 0;
      return {
        ...prev,
        vault: {
          ...prev.vault,
          activeGuardedAppId: appId,
          isGateLocked: needsLock,
        },
      };
    });
  }, []);

  const consumeScreenSeconds = useCallback((seconds: number) => {
    setState((prev) => {
      if (!prev.vault.activeGuardedAppId) return prev;
      const nextBank = Math.max(0, prev.vault.bankSeconds - seconds);
      const locked = prev.vault.lockEnabled && nextBank <= 0;
      return {
        ...prev,
        vault: {
          ...prev.vault,
          bankSeconds: nextBank,
          spentTodaySeconds: prev.vault.spentTodaySeconds + seconds,
          isGateLocked: locked,
          guardedApps: prev.vault.guardedApps.map((a) =>
            a.id === prev.vault.activeGuardedAppId
              ? { ...a, dailyUsedSeconds: a.dailyUsedSeconds + seconds }
              : a
          ),
        },
      };
    });
  }, []);

  const useEmergencyPass = useCallback(() => {
    setState((prev) => {
      if (prev.vault.emergencyPassesRemaining <= 0) return prev;
      return {
        ...prev,
        vault: {
          ...prev.vault,
          bankSeconds: prev.vault.bankSeconds + 300, // 5 min emergency unlock
          isGateLocked: false,
          emergencyPassesRemaining: prev.vault.emergencyPassesRemaining - 1,
        },
        gamification: {
          ...prev.gamification,
          comboMultiplier: 1.0, // Penalty: resets combo multiplier
        },
        lastCelebration: 'Emergency Pass used (+5 min). Combo multiplier reset to 1.0x.',
      };
    });
  }, []);

  const buyStreakFreeze = useCallback(() => {
    setState((prev) => {
      const cost = 100;
      if (prev.gamification.coins < cost) return prev;
      return {
        ...prev,
        gamification: {
          ...prev.gamification,
          coins: prev.gamification.coins - cost,
          streakFreezes: prev.gamification.streakFreezes + 1,
        },
        lastCelebration: 'Purchased Streak Freeze (-100 IronCoins)!',
      };
    });
  }, []);

  // Custom Workout Curation controls
  const updatePreferences = useCallback((patch: Partial<UserWorkoutPreferences>) => {
    setState((prev) => ({
      ...prev,
      preferences: { ...prev.preferences, ...patch },
    }));
  }, []);

  const addCustomExercise = useCallback((exercise: ExerciseDefinition) => {
    setState((prev) => ({
      ...prev,
      exercises: [...prev.exercises, { ...exercise, isCustom: true }],
      vault: {
        ...prev.vault,
        exchangeRates: {
          ...prev.vault.exchangeRates,
          [exercise.id]: {
            exerciseId: exercise.id,
            unitsRequired: exercise.defaultUnitsPerMinute,
            minutesRewarded: 1,
          },
        },
      },
    }));
  }, []);

  const saveRoutine = useCallback((routine: WorkoutRoutine) => {
    setState((prev) => {
      const exists = prev.routines.some((r) => r.id === routine.id);
      const nextRoutines = exists
        ? prev.routines.map((r) => (r.id === routine.id ? routine : r))
        : [routine, ...prev.routines];
      return {
        ...prev,
        routines: nextRoutines,
        activeRoutineId: routine.id,
      };
    });
  }, []);

  const deleteRoutine = useCallback((routineId: string) => {
    setState((prev) => ({
      ...prev,
      routines: prev.routines.filter((r) => r.id !== routineId),
      activeRoutineId:
        prev.activeRoutineId === routineId ? prev.routines[0]?.id ?? null : prev.activeRoutineId,
    }));
  }, []);

  const setActiveRoutineId = useCallback((routineId: string | null) => {
    setState((prev) => ({ ...prev, activeRoutineId: routineId }));
  }, []);

  const setStrictness = useCallback((strictness: LockStrictness) => {
    updateVaultSettings({ strictness });
  }, [updateVaultSettings]);

  return {
    state,
    setActiveTab,
    clearCelebration,
    recordWorkoutSet,
    setExchangeRate,
    updateVaultSettings,
    setStrictness,
    toggleGuardedApp,
    addGuardedApp,
    removeGuardedApp,
    setActiveGuardedApp,
    consumeScreenSeconds,
    useEmergencyPass,
    buyStreakFreeze,
    updatePreferences,
    addCustomExercise,
    saveRoutine,
    deleteRoutine,
    setActiveRoutineId,
  };
}

export type IronLockStore = ReturnType<typeof useIronLockStore>;
