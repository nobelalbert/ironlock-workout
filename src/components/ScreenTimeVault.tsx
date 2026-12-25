import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Camera,
  CheckCircle2,
  Clock,
  Cpu,
  FastForward,
  Flame,
  Lock,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Square,
  Trash2,
  Unlock,
  Zap,
} from 'lucide-react';
import {
  PRESET_ECONOMY_PROFILES,
  applyEconomyProfile,
  calculateUnitsNeededForMinutes,
  describeExchangeRule,
  detectActiveEconomyProfile,
  formatCompactDuration,
  formatCountdown,
  getEffectiveRule,
  type EconomyProfileId,
} from '../engine/screenTimeVault';
import {
  nativeBridge,
  type AndroidPermissionsStatus,
  type NativePlatform,
} from '../services/nativeBridge';
import type { IronLockStore } from '../store/useIronLockStore';
import type {
  GuardedApp,
  LockStrictness,
  VisionExerciseId,
} from '../types/ironlock';
import { playTone } from '../utils/sound';

export interface ScreenTimeVaultProps {
  store: IronLockStore;
  onStartUnlockWorkout: (exerciseId?: VisionExerciseId | 'auto') => void;
}

const STRICTNESS_OPTIONS: {
  id: LockStrictness;
  label: string;
  tagline: string;
  description: string;
}[] = [
  {
    id: 'nudge',
    label: 'Gentle Nudge',
    tagline: 'Soft reminder',
    description: 'Highlights your empty bank and invites a quick unlock set without killing apps.',
  },
  {
    id: 'gate',
    label: 'Auto-Lock Gate',
    tagline: 'Recommended',
    description: 'Raises the full-screen IronLock Gate overlay the instant your Time Bank hits 00:00.',
  },
  {
    id: 'hardcore',
    label: 'Hardcore Kill',
    tagline: 'Zero mercy',
    description: 'Terminates blocked PC .exe processes and aggressively intercepts Android apps.',
  },
];

export function ScreenTimeVault({ store, onStartUnlockWorkout }: ScreenTimeVaultProps) {
  const { vault, exercises, preferences } = store.state;
  const platform: NativePlatform = useMemo(() => nativeBridge.detectNativePlatform(), []);
  const platformLabel = nativeBridge.getPlatformDisplayName(platform);

  // Sync & native bridge UI state
  const [syncMessage, setSyncMessage] = useState<string>('Ready to sync with native enforcer.');
  const [syncStatus, setSyncStatus] = useState<'idle' | 'synced' | 'simulated' | 'error'>('idle');
  const [isSyncing, setIsSyncing] = useState(false);
  const [runningProcesses, setRunningProcesses] = useState<string[]>([]);
  const [androidPerms, setAndroidPerms] = useState<AndroidPermissionsStatus | null>(null);
  const [androidServiceActive, setAndroidServiceActive] = useState(false);

  // Custom app form state
  const [showAddAppForm, setShowAddAppForm] = useState(false);
  const [newAppName, setNewAppName] = useState('');
  const [newAppPlatform, setNewAppPlatform] = useState<GuardedApp['platform']>('both');
  const [newAppCategory, setNewAppCategory] = useState<GuardedApp['category']>('social');
  const [newAppProcess, setNewAppProcess] = useState('');
  const [newAppPackage, setNewAppPackage] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  // Exercise filter in exchange rate table
  const [showAllExercises, setShowAllExercises] = useState(false);

  // Real-time 1-second countdown while simulating an open guarded app
  useEffect(() => {
    if (!vault.activeGuardedAppId || vault.isGateLocked) return;
    const timer = window.setInterval(() => {
      store.consumeScreenSeconds(1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [vault.activeGuardedAppId, vault.isGateLocked, store.consumeScreenSeconds]);

  // Initial Android permissions probe + auto-sync when lock policy changes
  useEffect(() => {
    let cancelled = false;
    void nativeBridge.checkAndroidPermissions().then((res) => {
      if (!cancelled) setAndroidPerms(res);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const blockedTargets = useMemo(() => nativeBridge.extractBlockedTargets(vault), [vault]);

  useEffect(() => {
    let cancelled = false;
    void nativeBridge.syncVaultState(vault).then((res) => {
      if (cancelled) return;
      setSyncStatus(res.status);
      setSyncMessage(res.message);
    });
    return () => {
      cancelled = true;
    };
  }, [
    vault.lockEnabled,
    vault.strictness,
    vault.guardedApps,
    vault.isGateLocked,
    // Re-sync when bank crosses 0 or changes meaningfully
    vault.bankSeconds === 0,
  ]);

  const activeGuardedApp = vault.guardedApps.find((a) => a.id === vault.activeGuardedAppId) ?? null;
  const activeProfileId = useMemo(
    () => detectActiveEconomyProfile(vault.exchangeRates, exercises),
    [vault.exchangeRates, exercises]
  );

  const pushupExercise =
    exercises.find((e) => e.id === 'pushups') ?? exercises[0];
  const pushupRule = getEffectiveRule(pushupExercise, vault.exchangeRates);
  const pushupsFor5Min = calculateUnitsNeededForMinutes(5, pushupRule);

  const dailyCapSeconds = vault.dailyCapMinutes > 0 ? vault.dailyCapMinutes * 60 : 0;
  const dailyCapPercent =
    dailyCapSeconds > 0
      ? Math.min(100, Math.round((vault.earnedTodaySeconds / dailyCapSeconds) * 100))
      : 0;

  const sortedExercises = useMemo(() => {
    const ordered = [...exercises].sort((a, b) => {
      if (a.id === 'pushups') return -1;
      if (b.id === 'pushups') return 1;
      if (a.visionSupported !== b.visionSupported) return a.visionSupported ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    return showAllExercises ? ordered : ordered.slice(0, 7);
  }, [exercises, showAllExercises]);

  const handleApplyProfile = (profileId: EconomyProfileId) => {
    const profile = PRESET_ECONOMY_PROFILES.find((p) => p.id === profileId);
    if (!profile) return;
    const nextRates = applyEconomyProfile(profileId, exercises);
    for (const rule of Object.values(nextRates)) {
      store.setExchangeRate(rule);
    }
    store.updateVaultSettings({
      minFormScoreForCredit: profile.recommendedMinFormScore,
      dailyCapMinutes: profile.recommendedDailyCapMinutes,
    });
    if (preferences.soundEffectsEnabled) {
      playTone(660, 100, 'triangle', 0.12);
    }
  };

  const handleManualSync = async () => {
    setIsSyncing(true);
    const res = await nativeBridge.syncVaultState(vault);
    setSyncStatus(res.status);
    setSyncMessage(res.message);
    setIsSyncing(false);
  };

  const handleScanProcesses = async () => {
    setIsSyncing(true);
    const res = await nativeBridge.getRunningBlockedApps();
    setRunningProcesses(res.processes);
    setSyncMessage(res.message);
    setSyncStatus(res.status === 'ok' ? 'synced' : res.status);
    setIsSyncing(false);
  };

  const handleEnforceLockNow = async () => {
    setIsSyncing(true);
    const res = await nativeBridge.enforceLockNow();
    setRunningProcesses(res.activeBlockedProcesses);
    setSyncMessage(res.message);
    setSyncStatus(res.status === 'enforced' ? 'synced' : res.status);
    setIsSyncing(false);
  };

  const handleRequestAndroidPermission = async (kind: 'usage' | 'overlay') => {
    const res =
      kind === 'usage'
        ? await nativeBridge.requestUsageStatsPermission()
        : await nativeBridge.requestOverlayPermission();
    setSyncMessage(res.message);
    const refreshed = await nativeBridge.checkAndroidPermissions();
    setAndroidPerms(refreshed);
  };

  const handleToggleAndroidService = async () => {
    const res = androidServiceActive
      ? await nativeBridge.stopAndroidBlockerService()
      : await nativeBridge.startAndroidBlockerService();
    setAndroidServiceActive(!androidServiceActive);
    setSyncMessage(res.message);
  };

  const handleAddGuardedApp = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newAppName.trim();
    const trimmedProcess = newAppProcess.trim();
    const trimmedPackage = newAppPackage.trim();

    if (!trimmedName) {
      setFormError('Enter an app name (e.g., Valorant, X / Twitter).');
      return;
    }
    if ((newAppPlatform === 'windows' || newAppPlatform === 'both') && !trimmedProcess) {
      setFormError('Enter a Windows executable name (e.g., valorant.exe).');
      return;
    }
    if ((newAppPlatform === 'android' || newAppPlatform === 'both') && !trimmedPackage) {
      setFormError('Enter an Android package ID (e.g., com.twitter.android).');
      return;
    }

    store.addGuardedApp({
      name: trimmedName,
      platform: newAppPlatform,
      category: newAppCategory,
      processName:
        newAppPlatform === 'windows' || newAppPlatform === 'both' ? trimmedProcess : undefined,
      androidPackage:
        newAppPlatform === 'android' || newAppPlatform === 'both' ? trimmedPackage : undefined,
      enabled: true,
    });

    setNewAppName('');
    setNewAppProcess('');
    setNewAppPackage('');
    setFormError(null);
    setShowAddAppForm(false);
    if (preferences.soundEffectsEnabled) {
      playTone(740, 100, 'triangle', 0.12);
    }
  };

  const handleToggleSimulateApp = (app: GuardedApp) => {
    if (vault.activeGuardedAppId === app.id) {
      store.setActiveGuardedApp(null);
    } else {
      if (!app.enabled) {
        store.toggleGuardedApp(app.id);
      }
      store.setActiveGuardedApp(app.id);
      if (preferences.soundEffectsEnabled) {
        playTone(440, 90, 'sine', 0.1);
      }
    }
  };

  const handleFastForwardDrain = (seconds: number) => {
    if (!vault.activeGuardedAppId) return;
    store.consumeScreenSeconds(seconds);
  };

  return (
    <div className="space-y-6">
      {/* 1. LIVE TIME BANK VAULT HERO CARD */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-800 bg-[#0d111a] p-6 shadow-xl sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-emerald-500/10 blur-3xl"
        />

        <div className="relative grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: Giant Clock + Status + Primary CTA */}
          <div className="flex flex-col justify-between lg:col-span-7">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-bold text-emerald-300">
                  <Shield className="h-3.5 w-3.5" />
                  Screen-Time Lock Vault
                </span>

                {activeGuardedApp ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-300">
                    <span className="h-2 w-2 animate-ping rounded-full bg-amber-400" />
                    Draining: {activeGuardedApp.name}
                  </span>
                ) : vault.lockEnabled ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-slate-900 px-3 py-1 text-xs font-semibold text-slate-300">
                    <Lock className="h-3 w-3 text-emerald-400" />
                    Guard Armed ({vault.guardedApps.filter((a) => a.enabled).length} apps)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-3 py-1 text-xs font-semibold text-slate-400">
                    <Unlock className="h-3 w-3 text-slate-500" />
                    Master Lock Paused
                  </span>
                )}
              </div>

              {/* Giant Tabular Digital Clock */}
              <div className="mt-5 flex flex-wrap items-end gap-4">
                <div
                  className={`font-mono text-6xl font-black tracking-tight tabular-nums sm:text-7xl ${
                    vault.bankSeconds <= 0
                      ? 'text-rose-400'
                      : vault.bankSeconds <= 30 || activeGuardedApp
                        ? 'text-amber-300'
                        : 'text-white'
                  }`}
                >
                  {formatCountdown(vault.bankSeconds)}
                </div>
                <div className="pb-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Available Screen Time
                  </div>
                  <div className="text-xs text-emerald-400">
                    {pushupRule.unitsRequired} Push-Ups = +{pushupRule.minutesRewarded} min
                  </div>
                </div>
              </div>

              {/* Earned vs Spent Today Stats */}
              <div className="mt-5 grid grid-cols-3 gap-3">
                <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-3.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Earned Today
                  </div>
                  <div className="mt-1 font-mono text-lg font-extrabold tabular-nums text-emerald-400">
                    +{formatCompactDuration(vault.earnedTodaySeconds)}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-3.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Spent Today
                  </div>
                  <div className="mt-1 font-mono text-lg font-extrabold tabular-nums text-amber-300">
                    -{formatCompactDuration(vault.spentTodaySeconds)}
                  </div>
                </div>
                <div className="rounded-2xl border border-slate-800/90 bg-slate-900/70 p-3.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Daily Cap
                  </div>
                  <div className="mt-1 font-mono text-lg font-extrabold tabular-nums text-slate-200">
                    {vault.dailyCapMinutes === 0 ? '∞' : `${vault.dailyCapMinutes}m`}
                  </div>
                </div>
              </div>

              {vault.dailyCapMinutes > 0 && (
                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-[11px] text-slate-400">
                    <span>Daily Earn Cap Usage</span>
                    <span className="font-mono">{dailyCapPercent}%</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-amber-400 transition-all duration-300"
                      style={{ width: `${dailyCapPercent}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Active Simulation Strip OR Earn CTA */}
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onStartUnlockWorkout('auto')}
                className="inline-flex cursor-pointer items-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 px-5 py-3 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110"
              >
                <Camera className="h-4 w-4" />
                Earn Time with AI Vision Coach
              </button>

              {activeGuardedApp && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      handleFastForwardDrain(Math.max(1, vault.bankSeconds - 3))
                    }
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-2xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 text-xs font-bold text-amber-200 transition hover:bg-amber-500/25"
                    title="Jump bank to 00:03 so you can watch the Lock Gate trigger live"
                  >
                    <FastForward className="h-3.5 w-3.5" />
                    Test Lock (00:03)
                  </button>
                  <button
                    type="button"
                    onClick={() => store.setActiveGuardedApp(null)}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-2xl border border-slate-700 bg-slate-800 px-4 py-3 text-xs font-bold text-slate-200 transition hover:bg-slate-700"
                  >
                    <Square className="h-3.5 w-3.5" />
                    Stop Sim
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Right: Master Toggle, Strictness, Anti-Cheat Form Gate, Daily Cap */}
          <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5 lg:col-span-5">
            {/* Master Lock Toggle */}
            <div className="flex items-center justify-between border-b border-slate-800 pb-4">
              <div>
                <div className="text-sm font-bold text-white">Master App Lock</div>
                <div className="text-xs text-slate-400">
                  {vault.lockEnabled
                    ? 'Blocking enforced when bank hits 00:00'
                    : 'All guarded apps unlocked'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={vault.lockEnabled}
                onClick={() =>
                  store.updateVaultSettings({ lockEnabled: !vault.lockEnabled })
                }
                className={`relative inline-flex h-8 w-14 cursor-pointer items-center rounded-full border transition ${
                  vault.lockEnabled
                    ? 'border-emerald-400/50 bg-emerald-500'
                    : 'border-slate-700 bg-slate-800'
                }`}
              >
                <span
                  className={`inline-block h-6 w-6 transform rounded-full bg-white shadow transition ${
                    vault.lockEnabled ? 'translate-x-7' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Strictness Selector */}
            <div>
              <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                Enforcement Strictness
              </div>
              <div className="grid grid-cols-3 gap-2">
                {STRICTNESS_OPTIONS.map((opt) => {
                  const active = vault.strictness === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => store.setStrictness(opt.id)}
                      className={`cursor-pointer rounded-xl border p-2.5 text-left transition ${
                        active
                          ? opt.id === 'hardcore'
                            ? 'border-rose-500/60 bg-rose-500/15 text-rose-200'
                            : opt.id === 'gate'
                              ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200'
                              : 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                          : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      <div className="text-xs font-bold leading-tight">{opt.label}</div>
                      <div className="mt-0.5 text-[10px] opacity-75">{opt.tagline}</div>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-slate-400">
                {STRICTNESS_OPTIONS.find((o) => o.id === vault.strictness)?.description}
              </p>
            </div>

            {/* Anti-Cheat Minimum AI Form Quality Gate */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">
                  Min AI Form Quality Gate
                </span>
                <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono font-bold text-emerald-300">
                  {vault.minFormScoreForCredit}%
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={95}
                step={5}
                value={vault.minFormScoreForCredit}
                onChange={(e) =>
                  store.updateVaultSettings({
                    minFormScoreForCredit: Number(e.target.value),
                  })
                }
                aria-label="Minimum AI Form Quality Gate"
                className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-emerald-500"
              />
              <p className="text-[11px] text-slate-400">
                Anti-cheat gate: AI-tracked reps below {vault.minFormScoreForCredit}% form earn 0s.
              </p>
            </div>

            {/* Daily Earn Cap Slider */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">Daily Earn Cap</span>
                <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-mono font-bold text-amber-300">
                  {vault.dailyCapMinutes === 0 ? 'Unlimited' : `${vault.dailyCapMinutes} min`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={240}
                step={15}
                value={vault.dailyCapMinutes}
                onChange={(e) =>
                  store.updateVaultSettings({
                    dailyCapMinutes: Number(e.target.value),
                  })
                }
                aria-label="Daily Earn Cap in Minutes"
                className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-amber-400"
              />
              <div className="flex justify-between text-[10px] text-slate-500">
                <span>Unlimited (0)</span>
                <span>120m</span>
                <span>240m</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. ADJUSTABLE EXERCISE-TO-SCREEN-TIME EXCHANGE RATES */}
      <section className="rounded-3xl border border-slate-800 bg-[#0d111a] p-6 shadow-xl">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-black text-white">
              <Sliders className="h-5 w-5 text-emerald-400" />
              Exercise-to-Screen-Time Exchange Rates
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Tune exact rep or hold-time costs per exercise. Flagship default:{' '}
              <span className="font-bold text-emerald-300">
                10 Push-Ups = 1 Minute Screen Time
              </span>
              .
            </p>
          </div>

          {/* Preset Economy Profiles */}
          <div className="flex flex-wrap items-center gap-2">
            {PRESET_ECONOMY_PROFILES.map((profile) => {
              const isSelected = activeProfileId === profile.id;
              return (
                <button
                  key={profile.id}
                  type="button"
                  onClick={() => handleApplyProfile(profile.id)}
                  className={`cursor-pointer rounded-xl border px-3 py-2 text-left transition ${
                    isSelected
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-200 shadow-sm shadow-emerald-500/10'
                      : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    <span>{profile.name}</span>
                    <span className="rounded bg-slate-950/80 px-1.5 py-0.5 font-mono text-[10px] text-emerald-400">
                      {profile.badge}
                    </span>
                  </div>
                </button>
              );
            })}
            {!activeProfileId && (
              <span className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-300">
                Custom Rates
              </span>
            )}
          </div>
        </div>

        {/* Flagship Push-Ups Spotlight Bar */}
        <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-emerald-500/30 bg-gradient-to-r from-emerald-500/10 via-slate-900/80 to-slate-900/80 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
              <Flame className="h-5 w-5" />
            </div>
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                Flagship Exchange Benchmark
              </div>
              <div className="text-sm font-black text-white sm:text-base">
                {pushupRule.unitsRequired} Push-Ups = {pushupRule.minutesRewarded}{' '}
                {pushupRule.minutesRewarded === 1 ? 'Minute' : 'Minutes'} Screen Time
                <span className="ml-2 text-xs font-medium text-slate-400">
                  ({pushupsFor5Min} reps for +5:00)
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onStartUnlockWorkout('pushups')}
            className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-emerald-500/20 px-4 py-2 text-xs font-bold text-emerald-200 ring-1 ring-emerald-500/40 transition hover:bg-emerald-500/30"
          >
            <Zap className="h-3.5 w-3.5" />
            Do Push-Ups Now
          </button>
        </div>

        {/* Per-Exercise Adjustable Controls */}
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {sortedExercises.map((ex) => {
            const rule = getEffectiveRule(ex, vault.exchangeRates);
            const isHold = ex.trackingMode === 'hold_seconds';
            const maxUnits = isHold ? 120 : 50;
            const unitStep = isHold ? 5 : 1;
            const isPushups = ex.id === 'pushups';

            return (
              <div
                key={ex.id}
                className={`rounded-2xl border p-4 transition ${
                  isPushups
                    ? 'border-emerald-500/35 bg-slate-900/90'
                    : 'border-slate-800/90 bg-slate-900/50 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-white">{ex.name}</span>
                      {ex.visionSupported && (
                        <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          AI Vision
                        </span>
                      )}
                      {isPushups && (
                        <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          Flagship
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-xs font-medium text-emerald-400">
                      {describeExchangeRule(rule, ex)}
                    </div>
                  </div>

                  {ex.visionSupported && (
                    <button
                      type="button"
                      onClick={() => onStartUnlockWorkout(ex.id as VisionExerciseId)}
                      className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800/90 px-2.5 py-1 text-[11px] font-bold text-slate-200 transition hover:border-emerald-500/50 hover:text-emerald-300"
                    >
                      Unlock
                    </button>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-12 items-center gap-3">
                  {/* Units Required Stepper + Slider */}
                  <div className="col-span-7 space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>{isHold ? 'Hold Seconds' : 'Reps Required'}</span>
                      <span className="font-mono font-bold text-slate-200">
                        {rule.unitsRequired}
                        {isHold ? 's' : ''}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Decrease ${ex.name} required units`}
                        onClick={() =>
                          store.setExchangeRate({
                            ...rule,
                            unitsRequired: Math.max(1, rule.unitsRequired - unitStep),
                          })
                        }
                        className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-xs font-bold text-slate-200 hover:border-emerald-500/50"
                      >
                        -
                      </button>
                      <input
                        type="range"
                        min={1}
                        max={maxUnits}
                        step={unitStep}
                        value={Math.min(maxUnits, rule.unitsRequired)}
                        onChange={(e) =>
                          store.setExchangeRate({
                            ...rule,
                            unitsRequired: Math.max(1, Number(e.target.value)),
                          })
                        }
                        aria-label={`${ex.name} units required`}
                        className="h-1.5 w-full cursor-pointer appearance-none rounded-lg bg-slate-800 accent-emerald-500"
                      />
                      <button
                        type="button"
                        aria-label={`Increase ${ex.name} required units`}
                        onClick={() =>
                          store.setExchangeRate({
                            ...rule,
                            unitsRequired: Math.min(200, rule.unitsRequired + unitStep),
                          })
                        }
                        className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-xs font-bold text-slate-200 hover:border-emerald-500/50"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  {/* Minutes Rewarded Stepper */}
                  <div className="col-span-5 space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Reward</span>
                      <span className="font-mono font-bold text-amber-300">
                        {rule.minutesRewarded} min
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1 rounded-xl border border-slate-800 bg-slate-950/70 p-1">
                      <button
                        type="button"
                        aria-label={`Decrease ${ex.name} minutes rewarded`}
                        onClick={() =>
                          store.setExchangeRate({
                            ...rule,
                            minutesRewarded: Math.max(1, rule.minutesRewarded - 1),
                          })
                        }
                        className="flex h-6 w-7 cursor-pointer items-center justify-center rounded-md bg-slate-800 text-xs font-bold text-slate-200 hover:bg-slate-700"
                      >
                        -
                      </button>
                      <span className="font-mono text-xs font-bold text-white">
                        {rule.minutesRewarded}m
                      </span>
                      <button
                        type="button"
                        aria-label={`Increase ${ex.name} minutes rewarded`}
                        onClick={() =>
                          store.setExchangeRate({
                            ...rule,
                            minutesRewarded: Math.min(15, rule.minutesRewarded + 1),
                          })
                        }
                        className="flex h-6 w-7 cursor-pointer items-center justify-center rounded-md bg-slate-800 text-xs font-bold text-slate-200 hover:bg-slate-700"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {exercises.length > 7 && (
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              onClick={() => setShowAllExercises((prev) => !prev)}
              className="cursor-pointer rounded-xl border border-slate-800 bg-slate-900 px-4 py-2 text-xs font-semibold text-slate-300 transition hover:border-slate-700 hover:text-white"
            >
              {showAllExercises
                ? 'Show Vision-Priority Exercises'
                : `Show All ${exercises.length} Exercises`}
            </button>
          </div>
        )}
      </section>

      {/* 3. GUARDED APPS MANAGER (PC + ANDROID) + LIVE SIMULATOR */}
      <section className="rounded-3xl border border-slate-800 bg-[#0d111a] p-6 shadow-xl">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-black text-white">
              <Lock className="h-5 w-5 text-amber-400" />
              Guarded Apps Manager (PC + Android)
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Toggle apps to guard or click <span className="font-semibold text-amber-300">Test / Launch App</span> to watch your Time Bank drain live and trigger the Lock Gate at 00:00.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowAddAppForm((prev) => !prev)}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/25"
          >
            <Plus className="h-4 w-4" />
            {showAddAppForm ? 'Cancel' : 'Add Custom App'}
          </button>
        </div>

        {/* Add Custom Guarded App Form */}
        {showAddAppForm && (
          <form
            onSubmit={handleAddGuardedApp}
            className="mt-4 rounded-2xl border border-emerald-500/30 bg-slate-900/80 p-4"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-300">
                  App Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. Valorant, X / Twitter"
                  value={newAppName}
                  onChange={(e) => setNewAppName(e.target.value)}
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-300">
                  Platform
                </label>
                <select
                  value={newAppPlatform}
                  onChange={(e) =>
                    setNewAppPlatform(e.target.value as GuardedApp['platform'])
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                >
                  <option value="both">PC + Android</option>
                  <option value="windows">Windows PC Only</option>
                  <option value="android">Android Only</option>
                </select>
              </div>

              {(newAppPlatform === 'windows' || newAppPlatform === 'both') && (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-300">
                    Windows Process (.exe)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. valorant.exe"
                    value={newAppProcess}
                    onChange={(e) => setNewAppProcess(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              )}

              {(newAppPlatform === 'android' || newAppPlatform === 'both') && (
                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-300">
                    Android Package ID
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. com.twitter.android"
                    value={newAppPackage}
                    onChange={(e) => setNewAppPackage(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-300">
                  Category
                </label>
                <select
                  value={newAppCategory}
                  onChange={(e) =>
                    setNewAppCategory(e.target.value as GuardedApp['category'])
                  }
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-emerald-500 focus:outline-none"
                >
                  <option value="social">Social Media</option>
                  <option value="gaming">Gaming</option>
                  <option value="video">Video / Streaming</option>
                  <option value="browser">Browser</option>
                  <option value="custom">Custom</option>
                </select>
              </div>
            </div>

            {formError && (
              <p className="mt-2 text-xs font-semibold text-rose-400">{formError}</p>
            )}

            <div className="mt-3 flex justify-end">
              <button
                type="submit"
                className="cursor-pointer rounded-xl bg-emerald-500 px-4 py-2 text-xs font-black text-slate-950 transition hover:bg-emerald-400"
              >
                Add Guarded App
              </button>
            </div>
          </form>
        )}

        {/* Active Live Simulator Banner */}
        {activeGuardedApp && (
          <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
                <Activity className="h-5 w-5 animate-pulse" />
              </div>
              <div>
                <div className="text-sm font-black text-amber-200">
                  Simulating Active App: {activeGuardedApp.name}
                </div>
                <div className="text-xs text-amber-100/80">
                  Bank draining live: <span className="font-mono font-bold">{formatCountdown(vault.bankSeconds)}</span> remaining
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleFastForwardDrain(30)}
                className="cursor-pointer rounded-xl border border-amber-500/40 bg-slate-900/80 px-3 py-1.5 text-xs font-bold text-amber-200 hover:bg-slate-900"
              >
                -30s
              </button>
              <button
                type="button"
                onClick={() => handleFastForwardDrain(vault.bankSeconds)}
                className="cursor-pointer rounded-xl border border-rose-500/50 bg-rose-500/20 px-3 py-1.5 text-xs font-bold text-rose-200 hover:bg-rose-500/30"
              >
                Trigger Lock Now (00:00)
              </button>
              <button
                type="button"
                onClick={() => store.setActiveGuardedApp(null)}
                className="cursor-pointer rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
              >
                Close App
              </button>
            </div>
          </div>
        )}

        {/* Guarded Apps Grid */}
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
          {vault.guardedApps.map((app) => {
            const isRunningSim = vault.activeGuardedAppId === app.id;
            return (
              <div
                key={app.id}
                className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                  isRunningSim
                    ? 'border-amber-500/60 bg-amber-500/10'
                    : app.enabled
                      ? 'border-slate-800 bg-slate-900/70'
                      : 'border-slate-800/60 bg-slate-950/60 opacity-75'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-white">{app.name}</span>
                        <span className="rounded-md border border-slate-700 bg-slate-800/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-300">
                          {app.platform === 'both'
                            ? 'PC + Android'
                            : app.platform === 'windows'
                              ? 'PC'
                              : 'Android'}
                        </span>
                      </div>
                      <div className="mt-1 space-y-0.5 font-mono text-[11px] text-slate-400">
                        {app.processName && (
                          <div className="flex items-center gap-1">
                            <Monitor className="h-3 w-3 text-sky-400" />
                            {app.processName}
                          </div>
                        )}
                        {app.androidPackage && (
                          <div className="flex items-center gap-1 truncate">
                            <Smartphone className="h-3 w-3 text-emerald-400" />
                            <span className="truncate">{app.androidPackage}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Guard Enable Switch */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={app.enabled}
                      aria-label={`Toggle guard for ${app.name}`}
                      onClick={() => store.toggleGuardedApp(app.id)}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition ${
                        app.enabled
                          ? 'border-emerald-400/50 bg-emerald-500'
                          : 'border-slate-700 bg-slate-800'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                          app.enabled ? 'translate-x-5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400">
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      Used today: {formatCompactDuration(app.dailyUsedSeconds)}
                    </span>
                    <span className="capitalize text-slate-500">{app.category}</span>
                  </div>
                </div>

                {/* Live Simulator + Remove Buttons */}
                <div className="mt-3 flex items-center gap-2 border-t border-slate-800/80 pt-3">
                  <button
                    type="button"
                    onClick={() => handleToggleSimulateApp(app)}
                    className={`flex flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
                      isRunningSim
                        ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                        : 'border border-slate-700 bg-slate-800/90 text-slate-200 hover:border-amber-500/50 hover:text-amber-200'
                    }`}
                  >
                    {isRunningSim ? (
                      <>
                        <Square className="h-3.5 w-3.5" />
                        Stop {app.name}
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        Simulate Opening {app.name}
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    aria-label={`Remove ${app.name}`}
                    onClick={() => store.removeGuardedApp(app.id)}
                    className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-800 bg-slate-900 text-slate-500 transition hover:border-rose-500/40 hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. PLATFORM ENFORCEMENT STATUS PANEL (TAURI PC + CAPACITOR ANDROID + WEB) */}
      <section className="rounded-3xl border border-slate-800 bg-[#0d111a] p-6 shadow-xl">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-black text-white">
              <Cpu className="h-5 w-5 text-sky-400" />
              Platform Enforcement Status
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Cross-platform native bridge connecting this Vault to Windows Tauri Rust and Android Capacitor Kotlin services.
            </p>
          </div>

          <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3.5 py-1.5 text-xs font-bold text-sky-300">
            {platform === 'tauri' ? (
              <Monitor className="h-3.5 w-3.5" />
            ) : platform === 'capacitor-android' ? (
              <Smartphone className="h-3.5 w-3.5" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            Detected: {platformLabel}
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Windows PC Tauri Watchdog Panel */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Monitor className="h-4 w-4 text-sky-400" />
                Windows PC Rust Watchdog (Tauri)
              </div>
              <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                {blockedTargets.blockedProcesses.length} .exe armed
              </span>
            </div>

            <p className="mt-1.5 text-xs text-slate-400">
              Syncs time bank &amp; blocked executables to the local Rust background monitor for instant process scanning or hardcore termination.
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isSyncing}
                onClick={handleManualSync}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-sky-500/20 px-3 py-2 text-xs font-bold text-sky-200 ring-1 ring-sky-500/40 transition hover:bg-sky-500/30 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                Sync Now
              </button>
              <button
                type="button"
                disabled={isSyncing}
                onClick={handleScanProcesses}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-200 transition hover:border-slate-600"
              >
                Scan Running Apps
              </button>
              <button
                type="button"
                disabled={isSyncing}
                onClick={handleEnforceLockNow}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-200 transition hover:bg-rose-500/25"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                Enforce Now
              </button>
            </div>

            {runningProcesses.length > 0 && (
              <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                Detected running: <span className="font-mono font-bold">{runningProcesses.join(', ')}</span>
              </div>
            )}
          </div>

          {/* Android Capacitor Native Panel */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Smartphone className="h-4 w-4 text-emerald-400" />
                Android Blocker Service (Capacitor)
              </div>
              <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                {blockedTargets.blockedPackages.length} pkgs armed
              </span>
            </div>

            <p className="mt-1.5 text-xs text-slate-400">
              Requires Usage Access &amp; Display Over Other Apps permissions on Android to intercept guarded apps in real time.
            </p>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleRequestAndroidPermission('usage')}
                className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-700 bg-slate-800/90 px-3 py-2 text-xs font-bold text-slate-200 transition hover:border-emerald-500/50"
              >
                <span>Usage Access</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] ${
                    androidPerms?.usageStats
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {androidPerms?.usageStats ? 'Granted' : 'Enable'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => handleRequestAndroidPermission('overlay')}
                className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-700 bg-slate-800/90 px-3 py-2 text-xs font-bold text-slate-200 transition hover:border-emerald-500/50"
              >
                <span>Display Over Apps</span>
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] ${
                    androidPerms?.overlay
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  {androidPerms?.overlay ? 'Granted' : 'Enable'}
                </span>
              </button>
            </div>

            <div className="mt-2.5 flex items-center justify-between">
              <button
                type="button"
                onClick={handleToggleAndroidService}
                className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  androidServiceActive
                    ? 'border border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                    : 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                }`}
              >
                {androidServiceActive ? 'Stop Blocker Service' : 'Start Blocker Service'}
              </button>
              <span className="text-[11px] text-slate-500">
                {platform === 'capacitor-android' ? 'Live Android Bridge' : 'Simulated in Web'}
              </span>
            </div>
          </div>
        </div>

        {/* Live Bridge Status Readout */}
        <div className="mt-4 flex items-center justify-between rounded-xl border border-slate-800/90 bg-slate-950/70 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 text-slate-300">
            <CheckCircle2
              className={`h-4 w-4 ${
                syncStatus === 'error'
                  ? 'text-rose-400'
                  : syncStatus === 'synced'
                    ? 'text-emerald-400'
                    : 'text-sky-400'
              }`}
            />
            <span>{syncMessage}</span>
          </div>
          <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">
            {syncStatus}
          </span>
        </div>
      </section>
    </div>
  );
}
