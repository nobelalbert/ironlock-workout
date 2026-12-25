import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Camera,
  CheckCircle2,
  Coins,
  Dumbbell,
  Flame,
  KeyRound,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Shield,
  ShieldAlert,
  Snowflake,
  Sparkles,
  Swords,
  Target,
  Timer,
  Trophy,
  Unlock,
  Zap,
} from 'lucide-react';
import type { IronLockStore } from '../store/useIronLockStore';
import { xpRequiredForLevel } from '../store/useIronLockStore';
import type { MuscleGroup, VisionExerciseId } from '../types/ironlock';
import { computeMuscleRecovery, recommendFreshMuscles } from '../engine/muscleRecovery';
import { generateCuratedRoutine } from '../engine/routineGenerator';
import { playRepChime, playTone, playUnlockFanfare } from '../utils/sound';
import { MuscleHeatmap } from './MuscleHeatmap';

export interface GamificationDashboardProps {
  store: IronLockStore;
  onStartVision: (exerciseId?: VisionExerciseId | 'auto') => void;
}

function formatClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function renderBadgeIcon(icon: string) {
  switch (icon) {
    case 'key':
      return <KeyRound className="h-4 w-4" />;
    case 'target':
      return <Target className="h-4 w-4" />;
    case 'flame':
      return <Flame className="h-4 w-4" />;
    case 'sword':
      return <Swords className="h-4 w-4" />;
    case 'trophy':
      return <Trophy className="h-4 w-4" />;
    default:
      return <Award className="h-4 w-4" />;
  }
}

export const GamificationDashboard: React.FC<GamificationDashboardProps> = ({
  store,
  onStartVision,
}) => {
  const { state } = store;
  const { gamification, vault, exercises, routines, logs, preferences } = state;
  const { boss } = gamification;

  // Quick Logger state
  const [selectedExerciseId, setSelectedExerciseId] = useState<string>(
    exercises[0]?.id ?? 'pushups'
  );
  const [unitsInput, setUnitsInput] = useState<number>(12);
  const [weightInput, setWeightInput] = useState<number>(0);

  // Boss shake + strike feedback
  const [bossShaking, setBossShaking] = useState(false);
  const [lastStrikeFeedback, setLastStrikeFeedback] = useState<{
    damage: number;
    xp: number;
    screenSec: number;
    bossDefeated: boolean;
    pr: boolean;
  } | null>(null);

  // Hevy-style Rest Timer
  const [restPreset, setRestPreset] = useState<number>(60);
  const [restRemaining, setRestRemaining] = useState<number>(0);
  const [restRunning, setRestRunning] = useState<boolean>(false);
  const quickLogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!restRunning) return;
    if (restRemaining <= 0) {
      setRestRunning(false);
      if (preferences.soundEffectsEnabled) {
        playRepChime(95);
      }
      return;
    }
    const timer = window.setInterval(() => {
      setRestRemaining((prev) => {
        if (prev <= 1) {
          setRestRunning(false);
          if (preferences.soundEffectsEnabled) {
            playRepChime(95);
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [restRunning, restRemaining, preferences.soundEffectsEnabled]);

  const selectedExercise = useMemo(
    () => exercises.find((e) => e.id === selectedExerciseId) ?? exercises[0],
    [exercises, selectedExerciseId]
  );

  // Muscle Recovery Snapshots
  const recoverySnapshots = useMemo(
    () => computeMuscleRecovery(logs, exercises),
    [logs, exercises]
  );
  const freshMuscles = useMemo(
    () => recommendFreshMuscles(recoverySnapshots, 3),
    [recoverySnapshots]
  );

  // Next Recommended Routine (active routine or smart recovery-aware fallback)
  const recommendedRoutine = useMemo(() => {
    const active = routines.find((r) => r.id === state.activeRoutineId);
    if (active) return active;
    return generateCuratedRoutine(preferences, exercises, recoverySnapshots);
  }, [routines, state.activeRoutineId, preferences, exercises, recoverySnapshots]);

  // Derived metrics
  const pushupRule = vault.exchangeRates['pushups'] ?? {
    exerciseId: 'pushups',
    unitsRequired: 10,
    minutesRewarded: 1,
  };
  const xpForNextLevel = xpRequiredForLevel(gamification.level);
  const levelProgressPct = Math.min(
    100,
    Math.round((gamification.xp / Math.max(1, xpForNextLevel)) * 100)
  );
  const dailyXpPct = Math.min(
    100,
    Math.round((gamification.todayXp / Math.max(1, gamification.dailyGoalXp)) * 100)
  );
  const bossHpPct = Math.max(
    0,
    Math.min(100, Math.round((boss.currentHp / Math.max(1, boss.maxHp)) * 100))
  );

  const todayIso = new Date().toISOString().slice(0, 10);
  const trainedToday = gamification.lastWorkoutDate === todayIso;

  // Ring geometry
  const ringRadius = 34;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - dailyXpPct / 100);

  const handleExerciseSelect = (id: string) => {
    setSelectedExerciseId(id);
    const def = exercises.find((e) => e.id === id);
    if (def) {
      setUnitsInput(def.trackingMode === 'hold_seconds' ? 30 : Math.max(8, def.defaultUnitsPerMinute));
    }
  };

  const handleQuickStrike = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExercise) return;

    const result = store.recordWorkoutSet({
      exerciseId: selectedExercise.id,
      units: Math.max(1, unitsInput),
      formScore: 88,
      weightKg: Math.max(0, weightInput),
      verifiedByVision: false,
      routineName: 'Boss Strike Quick Log',
    });

    setLastStrikeFeedback({
      damage: result.bossDamage,
      xp: result.xpEarned,
      screenSec: result.screenSecondsEarned,
      bossDefeated: result.bossDefeated,
      pr: result.isPersonalRecord,
    });

    // Trigger boss hit shake animation
    setBossShaking(false);
    window.requestAnimationFrame(() => {
      setBossShaking(true);
    });
    window.setTimeout(() => setBossShaking(false), 420);

    // Start rest timer automatically for Hevy-style flow
    setRestRemaining(restPreset);
    setRestRunning(true);

    if (preferences.soundEffectsEnabled) {
      if (result.bossDefeated || result.isPersonalRecord) {
        playUnlockFanfare();
      } else {
        playRepChime(88);
      }
    }
  };

  const handleBuyFreeze = () => {
    if (gamification.coins < 100) return;
    store.buyStreakFreeze();
    if (preferences.soundEffectsEnabled) {
      playTone(660, 110, 'triangle', 0.14);
      window.setTimeout(() => playTone(880, 140, 'triangle', 0.14), 90);
    }
  };

  const handleHeatmapLaunch = (exerciseId: string) => {
    const def = exercises.find((e) => e.id === exerciseId);
    if (def?.visionSupported) {
      onStartVision(def.id as VisionExerciseId);
    } else {
      handleExerciseSelect(exerciseId);
      quickLogRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const handleHeatmapSelectMuscle = (muscle: MuscleGroup) => {
    store.updatePreferences({
      focusMuscles: Array.from(new Set([muscle, ...preferences.focusMuscles])).slice(0, 4),
    });
    store.setActiveTab('curate');
  };

  const startRest = (seconds: number) => {
    setRestPreset(seconds);
    setRestRemaining(seconds);
    setRestRunning(true);
  };

  return (
    <div className="space-y-5">
      {/* TOP ROW: Streak Hero Banner + Screen-Time Vault Quick Widget */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Hero Streak Flame & Loss Aversion Banner */}
        <div className="xl:col-span-8 relative overflow-hidden rounded-2xl border border-amber-500/30 bg-gradient-to-br from-slate-950 via-slate-900/95 to-amber-950/30 p-5 shadow-xl">
          <div className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-amber-500/10 blur-3xl" />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            {/* Left: Flame + Streak + Loss Aversion */}
            <div className="flex items-start gap-4">
              <div className="relative flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-500/25 to-orange-600/25 border border-amber-400/40 shadow-[0_0_25px_rgba(245,158,11,0.22)]">
                <Flame className="h-9 w-9 text-amber-400 drop-shadow-[0_0_10px_rgba(251,191,36,0.75)]" />
                <span className="absolute -bottom-2 -right-2 rounded-full bg-amber-500 px-2 py-0.5 text-xs font-black text-slate-950 shadow">
                  {gamification.streakDays}d
                </span>
              </div>

              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold text-white tracking-tight">
                    {gamification.streakDays}-Day Iron Streak
                  </h2>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 px-2.5 py-0.5 text-xs font-extrabold text-emerald-300">
                    <Zap className="h-3.5 w-3.5" />
                    {gamification.comboMultiplier.toFixed(2)}x COMBO
                  </span>
                </div>

                <p className="mt-1 text-xs sm:text-sm text-slate-300">
                  {trainedToday ? (
                    <span className="text-emerald-300 font-medium">
                      Flame secured today! Keep logging verified reps to stack combo XP.
                    </span>
                  ) : (
                    <span className="text-amber-300 font-medium">
                      Don&apos;t lose your {gamification.streakDays}-day flame — log 1 set today to lock it in!
                    </span>
                  )}
                </p>

                {/* Coins, Freezes & Buy Button */}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900/90 border border-slate-700/80 px-2.5 py-1 text-xs font-bold text-amber-300">
                    <Coins className="h-3.5 w-3.5 text-amber-400" />
                    {gamification.coins} IronCoins
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900/90 border border-sky-500/30 px-2.5 py-1 text-xs font-bold text-sky-300">
                    <Snowflake className="h-3.5 w-3.5 text-sky-400" />
                    {gamification.streakFreezes} Freeze{gamification.streakFreezes === 1 ? '' : 's'}
                  </span>
                  <button
                    type="button"
                    onClick={handleBuyFreeze}
                    disabled={gamification.coins < 100}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold transition-all border ${
                      gamification.coins >= 100
                        ? 'bg-sky-500/20 hover:bg-sky-500/30 border-sky-400/50 text-sky-200 cursor-pointer'
                        : 'bg-slate-900/60 border-slate-800 text-slate-500 cursor-not-allowed'
                    }`}
                  >
                    <Snowflake className="h-3.5 w-3.5" />
                    Buy Freeze (100 Coins)
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Daily XP Ring + Rank */}
            <div className="flex items-center gap-4 rounded-xl border border-slate-800/80 bg-slate-950/75 px-4 py-3 shrink-0">
              <div className="relative h-20 w-20">
                <svg className="h-20 w-20 -rotate-90" viewBox="0 0 84 84">
                  <circle
                    cx="42"
                    cy="42"
                    r={ringRadius}
                    fill="none"
                    stroke="#1e293b"
                    strokeWidth="7"
                  />
                  <circle
                    cx="42"
                    cy="42"
                    r={ringRadius}
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    className="transition-all duration-500"
                  />
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-sm font-black text-white">{dailyXpPct}%</span>
                  <span className="text-[9px] font-bold uppercase text-slate-400">Daily XP</span>
                </div>
              </div>

              <div className="min-w-[125px]">
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  Lv.{gamification.level} • {gamification.rankTitle}
                </div>
                <div className="mt-1 text-xs font-semibold text-slate-200">
                  {gamification.todayXp} / {gamification.dailyGoalXp} XP today
                </div>
                <div className="mt-2">
                  <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                    <span>Level Progress</span>
                    <span>
                      {gamification.xp}/{xpForNextLevel}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-300 transition-all duration-500"
                      style={{ width: `${levelProgressPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Screen-Time Vault Quick Widget */}
        <div className="xl:col-span-4 flex flex-col justify-between rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-slate-950 via-slate-900/95 to-emerald-950/35 p-5 shadow-xl animate-pulse-glow">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {vault.isGateLocked ? (
                <ShieldAlert className="h-5 w-5 text-red-400" />
              ) : vault.lockEnabled ? (
                <Lock className="h-5 w-5 text-emerald-400" />
              ) : (
                <Unlock className="h-5 w-5 text-slate-400" />
              )}
              <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Screen-Time Vault
              </span>
            </div>

            <button
              type="button"
              onClick={() => store.setActiveTab('vault')}
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border cursor-pointer transition-colors ${
                vault.isGateLocked
                  ? 'bg-red-500/20 border-red-500/50 text-red-300'
                  : vault.lockEnabled
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
            >
              {vault.isGateLocked
                ? 'GATE LOCKED'
                : vault.lockEnabled
                ? `Armed • ${vault.strictness}`
                : 'Paused'}
            </button>
          </div>

          <div className="my-3 flex items-baseline justify-between">
            <div>
              <div className="font-mono text-4xl font-black tracking-tight text-white tabular-nums">
                {formatClock(vault.bankSeconds)}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Earned {Math.round(vault.earnedTodaySeconds / 60)}m • Spent{' '}
                {Math.round(vault.spentTodaySeconds / 60)}m today
              </p>
            </div>
            <div className="text-right text-[11px] text-slate-400">
              <div>{vault.guardedApps.filter((a) => a.enabled).length} apps guarded</div>
              <div className="text-emerald-400 font-semibold">
                ≥{vault.minFormScoreForCredit}% form gate
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => onStartVision('pushups')}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs sm:text-sm py-2.5 px-3.5 shadow-[0_0_20px_rgba(16,185,129,0.35)] transition-all cursor-pointer"
            >
              <Camera className="h-4 w-4" />
              Earn +{pushupRule.minutesRewarded} Min ({pushupRule.unitsRequired} Push-Ups)
            </button>
            <button
              type="button"
              onClick={() => onStartVision('auto')}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-bold text-xs py-2 px-3 transition-colors cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              Auto-Detect Vision Coach
            </button>
          </div>
        </div>
      </div>

      {/* MIDDLE ROW: Habitica RPG Boss Battle Card + Hevy-Style Quick Set Logger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* RPG Boss Encounter Card */}
        <div
          className={`lg:col-span-7 relative overflow-hidden rounded-2xl border border-red-500/30 bg-gradient-to-br from-slate-950 via-slate-900/95 to-red-950/30 p-5 shadow-xl ${
            bossShaking ? 'animate-boss-hit' : ''
          }`}
        >
          <div className="pointer-events-none absolute -right-10 -bottom-10 h-44 w-44 rounded-full bg-red-500/10 blur-3xl" />

          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-red-500/30 to-amber-500/20 border border-red-500/40 text-red-400 shadow-[0_0_20px_rgba(239,68,68,0.25)]">
                <Swords className="h-7 w-7" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-red-500/20 border border-red-500/40 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-red-300">
                    Boss Raid • {boss.title}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400">
                    Slain: {boss.defeatedCount}
                  </span>
                </div>
                <h3 className="text-lg sm:text-xl font-black text-white mt-0.5">
                  {boss.name}
                </h3>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span className="rounded-lg bg-slate-900/90 border border-amber-500/30 px-2.5 py-1 font-bold text-amber-300">
                Bounty: +{boss.rewardCoins} Coins
              </span>
              <span className="rounded-lg bg-slate-900/90 border border-emerald-500/30 px-2.5 py-1 font-bold text-emerald-300">
                +{boss.rewardXp} XP
              </span>
            </div>
          </div>

          <p className="mt-3 rounded-xl border border-slate-800/80 bg-slate-950/70 px-3.5 py-2.5 text-xs sm:text-sm italic text-slate-300">
            &ldquo;{boss.taunt}&rdquo;
          </p>

          {/* Boss HP Bar */}
          <div className="mt-4">
            <div className="flex items-center justify-between text-xs font-bold mb-1.5">
              <span className="text-red-300 uppercase tracking-wider">Boss Health</span>
              <span className="font-mono text-white">
                {boss.currentHp.toLocaleString()} / {boss.maxHp.toLocaleString()} HP ({bossHpPct}%)
              </span>
            </div>
            <div className="h-4 w-full overflow-hidden rounded-full bg-slate-900 border border-slate-800 p-0.5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-red-600 via-rose-500 to-amber-500 shadow-[0_0_16px_rgba(239,68,68,0.65)] transition-all duration-300"
                style={{ width: `${bossHpPct}%` }}
              />
            </div>
          </div>

          {/* Last Strike Feedback Toast */}
          {lastStrikeFeedback && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200">
              <span>
                {lastStrikeFeedback.bossDefeated
                  ? 'BOSS VANQUISHED! Massive bounty claimed & new titan spawned!'
                  : `CRITICAL STRIKE! Dealt -${lastStrikeFeedback.damage} HP to ${boss.name}`}
              </span>
              <span className="flex items-center gap-2 font-mono text-[11px]">
                <span className="text-emerald-300">+{lastStrikeFeedback.xp} XP</span>
                <span className="text-amber-300">
                  +{Math.round(lastStrikeFeedback.screenSec)}s Vault
                </span>
                {lastStrikeFeedback.pr && (
                  <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                    NEW PR!
                  </span>
                )}
              </span>
            </div>
          )}

          {/* Athlete RPG Stat Pills */}
          <div className="mt-4 pt-3.5 border-t border-slate-800/80">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Athlete RPG Stats • {gamification.rankTitle} (Lv.{gamification.level})
              </span>
              <span className="text-[11px] text-slate-400">
                Best Streak: {gamification.bestStreakDays}d
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { label: 'STR', value: gamification.attributes.strength, color: 'text-red-400 border-red-500/30 bg-red-500/10' },
                { label: 'END', value: gamification.attributes.endurance, color: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10' },
                { label: 'AGI', value: gamification.attributes.agility, color: 'text-sky-400 border-sky-500/30 bg-sky-500/10' },
                { label: 'CORE', value: gamification.attributes.core, color: 'text-amber-400 border-amber-500/30 bg-amber-500/10' },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 ${stat.color}`}
                >
                  <span className="text-xs font-black tracking-wider">{stat.label}</span>
                  <span className="font-mono text-base font-black text-white">{stat.value}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Hevy-Style Frictionless Quick Log Set to Strike Boss */}
        <div
          ref={quickLogRef}
          className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-slate-800/90 bg-slate-950/80 p-5 shadow-xl"
        >
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-400">
                  <Dumbbell className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-white">
                    Quick Log Set to Strike Boss
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Hevy-style 1-tap set logger • Deals Boss DMG + banks Vault time
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleQuickStrike} className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                  Exercise
                </label>
                <select
                  value={selectedExerciseId}
                  onChange={(e) => handleExerciseSelect(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold text-white focus:border-emerald-500 focus:outline-none"
                >
                  {exercises.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name} ({ex.trackingMode === 'hold_seconds' ? 'Hold sec' : 'Reps'})
                      {ex.visionSupported ? ' • AI Cam' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                    {selectedExercise?.trackingMode === 'hold_seconds' ? 'Hold Seconds' : 'Reps Completed'}
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setUnitsInput((v) => Math.max(1, v - 5))}
                      className="rounded-lg bg-slate-800 hover:bg-slate-700 px-2 py-2 text-xs font-bold text-slate-200 cursor-pointer"
                    >
                      -5
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={unitsInput}
                      onChange={(e) => setUnitsInput(Math.max(1, Number(e.target.value) || 1))}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-center font-mono text-sm font-bold text-white focus:border-emerald-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setUnitsInput((v) => Math.min(500, v + 5))}
                      className="rounded-lg bg-slate-800 hover:bg-slate-700 px-2 py-2 text-xs font-bold text-slate-200 cursor-pointer"
                    >
                      +5
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                    Weight (kg, optional)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    step={2.5}
                    value={weightInput}
                    onChange={(e) => setWeightInput(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 font-mono text-sm font-bold text-white focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              {/* Estimated Strike Preview */}
              {selectedExercise && (
                <div className="flex items-center justify-between rounded-xl bg-slate-900/75 border border-slate-800 px-3 py-2 text-[11px] text-slate-300">
                  <span>
                    Est. Strike:{' '}
                    <strong className="text-red-400">
                      -{Math.round(unitsInput * selectedExercise.bossDamagePerUnit * 1.1)} HP
                    </strong>
                  </span>
                  <span>
                    XP:{' '}
                    <strong className="text-emerald-400">
                      +
                      {Math.round(
                        unitsInput *
                          selectedExercise.xpPerUnit *
                          1.1 *
                          gamification.comboMultiplier
                      )}
                    </strong>
                  </span>
                </div>
              )}

              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-red-500 to-amber-500 hover:from-red-400 hover:to-amber-400 text-slate-950 font-black text-sm py-2.5 px-4 shadow-lg transition-all cursor-pointer"
              >
                <Swords className="h-4 w-4" />
                Log Set &amp; Strike Boss
              </button>
            </form>
          </div>

          {/* Embedded Rest Timer */}
          <div className="mt-4 pt-3 border-t border-slate-800/80">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Timer className="h-4 w-4 text-emerald-400" />
                <span className="text-xs font-bold text-slate-300">Rest Timer</span>
                <span
                  className={`font-mono text-sm font-black tabular-nums ${
                    restRunning ? 'text-emerald-400' : 'text-slate-200'
                  }`}
                >
                  {formatClock(restRemaining)}
                </span>
              </div>

              <div className="flex items-center gap-1">
                {[30, 60, 90].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => startRest(sec)}
                    className={`rounded-md px-2 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                      restPreset === sec && restRunning
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => {
                    if (restRemaining === 0) setRestRemaining(restPreset);
                    setRestRunning((r) => !r);
                  }}
                  aria-label={restRunning ? 'Pause rest timer' : 'Start rest timer'}
                  className="rounded-md bg-slate-800 hover:bg-slate-700 p-1.5 text-slate-200 cursor-pointer"
                >
                  {restRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRestRunning(false);
                    setRestRemaining(0);
                  }}
                  aria-label="Reset rest timer"
                  className="rounded-md bg-slate-800 hover:bg-slate-700 p-1.5 text-slate-400 hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* BOTTOM ROW: Muscle Recovery Heatmap + Next Recommended Routine & Achievement Badges */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-7">
          <MuscleHeatmap
            snapshots={recoverySnapshots}
            exercises={exercises}
            onSelectMuscle={handleHeatmapSelectMuscle}
            onLaunchExercise={handleHeatmapLaunch}
          />
        </div>

        <div className="xl:col-span-5 flex flex-col gap-5">
          {/* Next Recommended Routine */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-950/75 p-4 sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  <Sparkles className="h-3.5 w-3.5" /> Next Recommended Split
                </span>
                <h3 className="text-base font-extrabold text-white mt-0.5">
                  {recommendedRoutine.name}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {recommendedRoutine.estimatedMinutes} min • {recommendedRoutine.difficulty} • Fresh focus:{' '}
                  {freshMuscles.join(', ')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => store.setActiveTab('curate')}
                className="shrink-0 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2.5 py-1.5 text-xs font-bold text-slate-200 cursor-pointer"
              >
                Customize
              </button>
            </div>

            <div className="mt-3 space-y-1.5">
              {recommendedRoutine.exercises.slice(0, 4).map((item) => {
                const def = exercises.find((e) => e.id === item.exerciseId);
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-900/60 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-slate-100">
                        {def?.name ?? item.exerciseId}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {item.sets} sets × {item.targetUnits}
                        {def?.trackingMode === 'hold_seconds' ? 's hold' : ' reps'} • {item.restSeconds}s rest
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleHeatmapLaunch(item.exerciseId)}
                      className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 px-2.5 py-1 text-[11px] font-bold text-emerald-300 cursor-pointer"
                    >
                      {def?.visionSupported ? <Camera className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      Start
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Achievement Badges Grid */}
          <div className="rounded-2xl border border-slate-800/90 bg-slate-950/75 p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Shield className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-extrabold text-white">Achievement Badges</h3>
              </div>
              <span className="text-xs font-semibold text-slate-400">
                {gamification.badges.filter((b) => Boolean(b.unlockedAt)).length} /{' '}
                {gamification.badges.length} Unlocked
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {gamification.badges.map((badge) => {
                const unlocked = Boolean(badge.unlockedAt);
                const pct = Math.min(
                  100,
                  Math.round((badge.progress / Math.max(1, badge.target)) * 100)
                );
                return (
                  <div
                    key={badge.id}
                    className={`rounded-xl border p-3 transition-all ${
                      unlocked
                        ? 'border-amber-400/45 bg-amber-500/10 shadow-[0_0_16px_rgba(245,158,11,0.12)]'
                        : 'border-slate-800 bg-slate-900/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            unlocked
                              ? 'bg-amber-400/20 text-amber-300'
                              : 'bg-slate-800 text-slate-500'
                          }`}
                        >
                          {renderBadgeIcon(badge.icon)}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-slate-100">
                            {badge.title}
                          </div>
                          <div className="text-[10px] text-slate-400 line-clamp-1">
                            {badge.description}
                          </div>
                        </div>
                      </div>
                      {unlocked && (
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-amber-400" />
                      )}
                    </div>

                    <div className="mt-2">
                      <div className="flex justify-between text-[10px] text-slate-400 mb-0.5">
                        <span>{unlocked ? 'Unlocked' : 'Progress'}</span>
                        <span className="font-mono">
                          {Math.min(badge.progress, badge.target)}/{badge.target}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full rounded-full transition-all ${
                            unlocked ? 'bg-amber-400' : 'bg-emerald-500/75'
                          }`}
                          style={{ width: `${unlocked ? 100 : pct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
