import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Camera,
  Coins,
  Flame,
  LayoutDashboard,
  Lock,
  Monitor,
  ShieldAlert,
  Sliders,
  Smartphone,
  Sparkles,
  Unlock,
  X,
  Zap,
} from 'lucide-react';
import { AnalyticsView } from './components/AnalyticsView';
import { CurateLab } from './components/CurateLab';
import { GamificationDashboard } from './components/GamificationDashboard';
import { LockGateModal } from './components/LockGateModal';
import { ScreenTimeVault } from './components/ScreenTimeVault';
import { VisionCoach } from './components/VisionCoach';
import { ALL_VISION_EXERCISES } from './engine/poseEngine';
import { formatCountdown } from './engine/screenTimeVault';
import { nativeBridge } from './services/nativeBridge';
import { useIronLockStore } from './store/useIronLockStore';
import type { AppTab, VisionExerciseId } from './types/ironlock';

const NAV_ITEMS: { id: AppTab; label: string; shortLabel: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Command Hub', shortLabel: 'Hub', icon: LayoutDashboard },
  { id: 'vision', label: 'AI Vision Coach', shortLabel: 'Vision', icon: Camera },
  { id: 'vault', label: 'Screen-Time Vault', shortLabel: 'Vault', icon: Lock },
  { id: 'curate', label: 'Curate Lab', shortLabel: 'Curate', icon: Sliders },
  { id: 'analytics', label: 'Analytics & PRs', shortLabel: 'Stats', icon: BarChart3 },
];

export default function App() {
  const store = useIronLockStore();
  const { state, setActiveTab, clearCelebration, consumeScreenSeconds } = store;
  const [visionTarget, setVisionTarget] = useState<VisionExerciseId | 'auto'>('auto');
  const [platform] = useState(() => nativeBridge.detectNativePlatform());

  const openVisionCoach = useCallback(
    (exerciseId?: VisionExerciseId | 'auto') => {
      setVisionTarget(exerciseId ?? 'auto');
      setActiveTab('vision');
    },
    [setActiveTab]
  );

  const handleLaunchExerciseFromCurate = useCallback(
    (exerciseId: string) => {
      const isVision = (ALL_VISION_EXERCISES as readonly string[]).includes(exerciseId);
      if (isVision) {
        openVisionCoach(exerciseId as VisionExerciseId);
      } else {
        setActiveTab('dashboard');
      }
    },
    [openVisionCoach, setActiveTab]
  );

  // Handle deep-link from Android BlockerActivity (?open_vision=true)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('open_vision') === 'true' || window.location.hash === '#vision') {
      setActiveTab('vision');
    }
  }, [setActiveTab]);

  // Listen for native Tauri lock-triggered events when running on PC desktop
  useEffect(() => {
    if (platform !== 'tauri') return;
    let unlisten: (() => void) | undefined;
    let active = true;
    import('@tauri-apps/api/event')
      .then(({ listen }) =>
        listen('ironlock://lock-triggered', () => {
          if (!active) return;
          const firstEnabled = state.vault.guardedApps.find((a) => a.enabled);
          if (firstEnabled) {
            store.setActiveGuardedApp(firstEnabled.id);
          }
        })
      )
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {
        // Ignore outside Tauri runtime
      });
    return () => {
      active = false;
      if (unlisten) unlisten();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform]);

  // Sync Screen-Time Vault state to native Windows Tauri / Android Capacitor bridge
  useEffect(() => {
    void nativeBridge.syncVaultState(state.vault);
  }, [
    state.vault.bankSeconds,
    state.vault.lockEnabled,
    state.vault.strictness,
    state.vault.guardedApps,
  ]);

  // Background bank countdown when a guarded app is running on non-Vault tabs
  // (ScreenTimeVault runs its own 1s timer while mounted on the 'vault' tab)
  useEffect(() => {
    if (!state.vault.activeGuardedAppId || state.vault.isGateLocked) return;
    if (state.activeTab === 'vault') return;

    const timer = window.setInterval(() => {
      consumeScreenSeconds(1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    state.vault.activeGuardedAppId,
    state.vault.isGateLocked,
    state.activeTab,
    consumeScreenSeconds,
  ]);

  // Auto-dismiss celebration toast after 4.5s
  useEffect(() => {
    if (!state.lastCelebration) return;
    const timeout = window.setTimeout(() => clearCelebration(), 4500);
    return () => window.clearTimeout(timeout);
  }, [state.lastCelebration, clearCelebration]);

  const activeGuardedApp = state.vault.guardedApps.find(
    (a) => a.id === state.vault.activeGuardedAppId
  );
  const isBankLow = state.vault.bankSeconds <= 60;
  const isBankEmpty = state.vault.bankSeconds <= 0;

  return (
    <div className="min-h-screen bg-[#090b10] text-zinc-100 flex flex-col lg:flex-row">
      {/* Desktop Left Navigation Rail */}
      <aside className="hidden lg:flex lg:flex-col lg:w-68 xl:w-72 shrink-0 border-r border-zinc-800/80 bg-[#0c1018]/90 backdrop-blur-xl sticky top-0 h-screen">
        <div className="p-5 border-b border-zinc-800/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500/20 to-amber-500/20 border border-emerald-500/40 flex items-center justify-center shadow-lg shadow-emerald-500/10">
              <Lock className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <h1 className="text-lg font-black tracking-wider text-white leading-none">
                IRON<span className="text-emerald-400">LOCK</span>
              </h1>
              <p className="text-[11px] text-zinc-400 mt-1 font-medium">
                Earn Your Screen. Master Your Form.
              </p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-300">
              {platform === 'tauri' ? (
                <Monitor className="w-3.5 h-3.5 text-emerald-400" />
              ) : platform === 'capacitor-android' ? (
                <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Zap className="w-3.5 h-3.5 text-amber-400" />
              )}
              {nativeBridge.getPlatformDisplayName(platform)}
            </span>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-3 space-y-1.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = state.activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 shadow-sm shadow-emerald-500/10'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/60 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-emerald-400' : 'text-zinc-500'}`} />
                <span>{item.label}</span>
                {item.id === 'vault' && state.vault.lockEnabled && (
                  <span
                    className={`ml-auto text-[11px] font-mono px-2 py-0.5 rounded-md ${
                      isBankEmpty
                        ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                        : isBankLow
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                    }`}
                  >
                    {formatCountdown(state.vault.bankSeconds)}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Compact Vault & Athlete Card */}
        <div className="p-4 border-t border-zinc-800/80 space-y-3">
          <div className="rounded-xl bg-zinc-900/90 border border-zinc-800 p-3.5">
            <div className="flex items-center justify-between text-xs text-zinc-400 mb-1">
              <span className="font-medium flex items-center gap-1.5">
                {state.vault.lockEnabled ? (
                  <Lock className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Unlock className="w-3.5 h-3.5 text-zinc-500" />
                )}
                Screen-Time Bank
              </span>
              <span className="uppercase text-[10px] font-bold tracking-wider text-zinc-500">
                {state.vault.strictness}
              </span>
            </div>
            <div
              className={`text-2xl font-black font-mono tracking-tight ${
                isBankEmpty
                  ? 'text-rose-400'
                  : isBankLow
                    ? 'text-amber-400'
                    : 'text-emerald-400'
              }`}
            >
              {formatCountdown(state.vault.bankSeconds)}
            </div>
            {activeGuardedApp && (
              <div className="mt-1.5 text-[11px] text-amber-300 flex items-center gap-1.5 animate-pulse">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Draining: {activeGuardedApp.name}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => openVisionCoach('pushups')}
              className="mt-3 w-full py-2 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              Earn Time with AI Vision
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 lg:pb-0">
        {/* Top Status Header */}
        <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-[#090b10]/85 backdrop-blur-xl px-4 sm:px-6 py-3">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 lg:hidden">
              <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center">
                <Lock className="w-4 h-4 text-emerald-400" />
              </div>
              <span className="font-black tracking-wider text-base text-white">
                IRON<span className="text-emerald-400">LOCK</span>
              </span>
            </div>

            <div className="hidden lg:flex items-center gap-2 text-sm text-zinc-400">
              <span className="font-semibold text-zinc-200">
                {NAV_ITEMS.find((n) => n.id === state.activeTab)?.label}
              </span>
              <span>•</span>
              <span className="text-xs text-zinc-500">
                Lv.{state.gamification.level} {state.gamification.rankTitle}
              </span>
            </div>

            {/* Live Dopamine & Vault Status Pills */}
            <div className="flex items-center gap-2 sm:gap-3">
              <button
                type="button"
                onClick={() => setActiveTab('vault')}
                className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-bold font-mono border transition-all cursor-pointer ${
                  isBankEmpty
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 animate-pulse'
                    : activeGuardedApp
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
                }`}
                title="Screen-Time Vault Balance"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{formatCountdown(state.vault.bankSeconds)}</span>
              </button>

              <div
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-orange-500/15 border border-orange-500/35 text-orange-300 text-xs font-bold"
                title="Active Workout Streak"
              >
                <Flame className="w-3.5 h-3.5 text-orange-400 fill-orange-400/40" />
                <span>{state.gamification.streakDays}d</span>
              </div>

              <div
                className="hidden sm:flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-bold"
                title="IronCoins"
              >
                <Coins className="w-3.5 h-3.5 text-amber-400" />
                <span>{state.gamification.coins}</span>
              </div>

              {state.activeTab !== 'vision' && (
                <button
                  type="button"
                  onClick={() => openVisionCoach('auto')}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-extrabold transition-colors cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Live AI Coach
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Celebration / Unlock Toast */}
        {state.lastCelebration && (
          <div className="fixed top-16 right-4 z-50 max-w-sm animate-bounce">
            <div className="flex items-center gap-3 px-4 py-3 rounded-xl bg-emerald-950/95 border border-emerald-400/50 text-emerald-100 shadow-2xl shadow-emerald-500/20 backdrop-blur-md">
              <Sparkles className="w-5 h-5 text-amber-400 shrink-0" />
              <p className="text-xs sm:text-sm font-semibold leading-snug">
                {state.lastCelebration}
              </p>
              <button
                type="button"
                onClick={clearCelebration}
                aria-label="Dismiss notification"
                className="p-1 text-emerald-300/70 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Active View */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6">
          {state.activeTab === 'dashboard' && (
            <GamificationDashboard store={store} onStartVision={openVisionCoach} />
          )}
          {state.activeTab === 'vision' && (
            <VisionCoach
              store={store}
              initialExercise={visionTarget}
              onCloseGate={() => setActiveTab('vault')}
            />
          )}
          {state.activeTab === 'vault' && (
            <ScreenTimeVault store={store} onStartUnlockWorkout={openVisionCoach} />
          )}
          {state.activeTab === 'curate' && (
            <CurateLab store={store} onLaunchExercise={handleLaunchExerciseFromCurate} />
          )}
          {state.activeTab === 'analytics' && <AnalyticsView store={store} />}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar (Android / Responsive PWA) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 border-t border-zinc-800/90 bg-[#0b0f17]/95 backdrop-blur-xl px-2 py-1.5">
        <div className="grid grid-cols-5 gap-1 max-w-lg mx-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = state.activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center py-1.5 rounded-xl text-[10px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'text-emerald-400 bg-emerald-500/10'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5" />
                <span>{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Global Lock Gate Modal (hidden while actively earning inside Vision Coach) */}
      {state.activeTab !== 'vision' && (
        <LockGateModal store={store} onEarnWithVision={openVisionCoach} />
      )}
    </div>
  );
}
