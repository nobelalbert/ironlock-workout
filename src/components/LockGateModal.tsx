import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Dumbbell,
  Flame,
  Lock,
  ShieldAlert,
  Sparkles,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  calculateUnitsNeededForMinutes,
  describeExchangeRule,
  formatCountdown,
  getEffectiveRule,
} from '../engine/screenTimeVault';
import type { IronLockStore } from '../store/useIronLockStore';
import type { VisionExerciseId } from '../types/ironlock';
import { playFormAlertBeep, playUnlockFanfare } from '../utils/sound';

export interface LockGateModalProps {
  store: IronLockStore;
  onEarnWithVision: (exerciseId?: VisionExerciseId | 'auto') => void;
}

const QUICK_UNLOCK_EXERCISES: VisionExerciseId[] = ['pushups', 'squats', 'plank'];

export function LockGateModal({ store, onEarnWithVision }: LockGateModalProps) {
  const { vault, exercises, gamification, preferences } = store.state;
  const [confirmEmergency, setConfirmEmergency] = useState(false);

  const isLocked = vault.isGateLocked;

  useEffect(() => {
    if (!isLocked) {
      setConfirmEmergency(false);
      return;
    }
    if (preferences.soundEffectsEnabled) {
      playFormAlertBeep();
    }
  }, [isLocked, preferences.soundEffectsEnabled]);

  if (!isLocked) return null;

  const interceptedApp = vault.guardedApps.find((a) => a.id === vault.activeGuardedAppId) ?? null;
  const appDisplayName = interceptedApp?.name ?? 'Guarded App';
  const appIdentifier =
    interceptedApp?.processName ?? interceptedApp?.androidPackage ?? 'Screen-Time Gate';

  const pushupExercise =
    exercises.find((e) => e.id === 'pushups') ?? {
      id: 'pushups',
      name: 'Push-Ups',
      defaultUnitsPerMinute: 10,
      trackingMode: 'reps' as const,
    };
  const pushupRule = getEffectiveRule(pushupExercise, vault.exchangeRates);
  const pushupsFor1Min = calculateUnitsNeededForMinutes(1, pushupRule);
  const pushupsFor5Min = calculateUnitsNeededForMinutes(5, pushupRule);

  const strictnessMeta =
    vault.strictness === 'hardcore'
      ? { label: 'Hardcore Kill', badgeClass: 'bg-rose-500/20 text-rose-300 border-rose-500/40' }
      : vault.strictness === 'gate'
        ? { label: 'Auto-Lock Gate', badgeClass: 'bg-amber-500/20 text-amber-300 border-amber-500/40' }
        : { label: 'Gentle Nudge', badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };

  const handleEarnVision = (exerciseId: VisionExerciseId | 'auto') => {
    store.setActiveGuardedApp(null);
    onEarnWithVision(exerciseId);
  };

  const handleCloseAppReturnDashboard = () => {
    store.setActiveGuardedApp(null);
    store.setActiveTab('dashboard');
  };

  const handleEmergencyPass = () => {
    if (vault.emergencyPassesRemaining <= 0) return;
    if (!confirmEmergency) {
      setConfirmEmergency(true);
      return;
    }
    store.useEmergencyPass();
    if (preferences.soundEffectsEnabled) {
      playUnlockFanfare();
    }
    setConfirmEmergency(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ironlock-gate-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#05070c]/95 p-4 backdrop-blur-xl"
    >
      {/* Ambient crimson & emerald spotlight backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute left-1/2 top-1/4 h-96 w-96 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-600/20 blur-3xl" />
        <div className="absolute bottom-0 left-1/2 h-72 w-96 -translate-x-1/2 rounded-full bg-emerald-500/10 blur-3xl" />
      </div>

      <div className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-rose-500/35 bg-[#0c1018]/95 shadow-2xl shadow-rose-950/50">
        {/* Top Danger Stripe */}
        <div className="flex items-center justify-between border-b border-rose-500/25 bg-rose-500/10 px-6 py-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-rose-300">
            <ShieldAlert className="h-4 w-4 text-rose-400" />
            IronLock Interception Active
          </div>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${strictnessMeta.badgeClass}`}
          >
            {strictnessMeta.label}
          </span>
        </div>

        <div className="p-6 sm:p-8">
          {/* Lock Icon & Intercepted App Title */}
          <div className="flex flex-col items-center text-center">
            <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-2xl border border-rose-500/40 bg-rose-500/15 shadow-lg shadow-rose-500/20">
              <Lock className="h-10 w-10 text-rose-400" />
            </div>

            <h2
              id="ironlock-gate-title"
              className="text-2xl font-black tracking-tight text-white sm:text-3xl"
            >
              {appDisplayName} Locked
            </h2>
            <p className="mt-1 text-sm font-medium text-rose-300/90">
              {formatCountdown(vault.bankSeconds)} Screen Time Remaining
            </p>
            <span className="mt-2 rounded-lg border border-slate-800 bg-slate-900/80 px-2.5 py-1 font-mono text-xs text-slate-400">
              {appIdentifier}
            </span>
          </div>

          {/* Clock + Exchange Preview */}
          <div className="mt-6 grid grid-cols-2 gap-3">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 text-center">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Time Bank
              </div>
              <div className="mt-1 font-mono text-3xl font-black tabular-nums text-rose-400">
                {formatCountdown(vault.bankSeconds)}
              </div>
            </div>
            <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/5 p-4 text-center">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300/80">
                Unlock Rate
              </div>
              <div className="mt-1 text-lg font-extrabold text-emerald-300">
                {pushupsFor1Min} Push-Ups
              </div>
              <div className="text-xs text-slate-400">
                → +1:00 • {pushupsFor5Min} for +5:00
              </div>
            </div>
          </div>

          {/* Primary Vision CTA */}
          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={() => handleEarnVision('auto')}
              className="animate-pulse-glow flex w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 px-6 py-4 text-slate-950 shadow-lg shadow-emerald-500/25 transition hover:brightness-110 active:scale-[0.99]"
            >
              <span className="flex items-center gap-2 text-base font-black tracking-tight sm:text-lg">
                <Camera className="h-5 w-5" />
                Open AI Vision Coach &amp; Earn Screen Time
              </span>
              <span className="text-xs font-bold text-slate-900/80">
                Do {pushupsFor1Min} Push-Ups → Unlock +1:00 (min {vault.minFormScoreForCredit}% AI form)
              </span>
            </button>

            {/* Instant Push-Ups Verification & Close App Row */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleEarnVision('pushups')}
                className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm font-bold text-emerald-200 transition hover:bg-emerald-500/20"
              >
                <Zap className="h-4 w-4 text-emerald-400" />
                Quick {pushupsFor1Min} Push-Ups Verification
              </button>

              <button
                type="button"
                onClick={handleCloseAppReturnDashboard}
                className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-3 text-sm font-semibold text-slate-200 transition hover:border-slate-600 hover:bg-slate-800"
              >
                <XCircle className="h-4 w-4 text-slate-400" />
                Close App &amp; Return to Dashboard
              </button>
            </div>
          </div>

          {/* Quick Alternative Vision Unlocks */}
          <div className="mt-5">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <Dumbbell className="h-3.5 w-3.5 text-emerald-400" />
              Or Unlock With Another AI Exercise
            </div>
            <div className="grid grid-cols-3 gap-2">
              {QUICK_UNLOCK_EXERCISES.map((exId) => {
                const ex = exercises.find((e) => e.id === exId);
                if (!ex) return null;
                const rule = getEffectiveRule(ex, vault.exchangeRates);
                return (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => handleEarnVision(exId)}
                    className="flex cursor-pointer flex-col items-start rounded-xl border border-slate-800 bg-slate-900/70 p-2.5 text-left transition hover:border-emerald-500/40 hover:bg-slate-900"
                  >
                    <span className="text-xs font-bold text-slate-100">{ex.name}</span>
                    <span className="mt-0.5 text-[11px] text-emerald-400">
                      {describeExchangeRule(rule, ex).replace(' screen time', '')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Secondary Emergency Pass */}
          <div className="mt-6 rounded-2xl border border-amber-500/25 bg-amber-500/5 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                  Emergency Pass (+5:00)
                  <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                    {vault.emergencyPassesRemaining} left today
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Penalty: resets your{' '}
                  <span className="font-semibold text-amber-300">
                    {gamification.comboMultiplier.toFixed(2)}x Combo Multiplier
                  </span>{' '}
                  to 1.0x and consumes your daily pass.
                </p>
              </div>

              <button
                type="button"
                disabled={vault.emergencyPassesRemaining <= 0}
                onClick={handleEmergencyPass}
                className={`shrink-0 rounded-xl px-4 py-2.5 text-xs font-bold transition ${
                  vault.emergencyPassesRemaining <= 0
                    ? 'cursor-not-allowed border border-slate-800 bg-slate-900 text-slate-500'
                    : confirmEmergency
                      ? 'cursor-pointer border border-rose-500/60 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                      : 'cursor-pointer border border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                }`}
              >
                {vault.emergencyPassesRemaining <= 0
                  ? 'No Passes Left'
                  : confirmEmergency
                    ? 'Confirm Break Combo (+5m)'
                    : 'Emergency Pass (+5 min)'}
              </button>
            </div>
          </div>

          {/* Streak Motivation Footer */}
          <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
            <span className="flex items-center gap-1.5">
              <Flame className="h-3.5 w-3.5 text-amber-400" />
              {gamification.streakDays}-day streak active
            </span>
            <span className="flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              Earn clean reps to deal Boss damage
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
