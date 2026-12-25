import { Capacitor, registerPlugin } from '@capacitor/core';
import type { LockStrictness, ScreenTimeVaultState } from '../types/ironlock';

export type NativePlatform = 'tauri' | 'capacitor-android' | 'web';

export type NativeSyncStatus = 'synced' | 'simulated' | 'error';

export interface NativeSyncResult {
  status: NativeSyncStatus;
  platform: NativePlatform;
  timestamp: string;
  blockedCount: number;
  message: string;
}

export interface RunningBlockedAppsResult {
  status: 'ok' | 'simulated' | 'error';
  platform: NativePlatform;
  processes: string[];
  message: string;
}

export interface EnforceLockResult {
  status: 'enforced' | 'simulated' | 'error';
  platform: NativePlatform;
  activeBlockedProcesses: string[];
  message: string;
}

export interface AndroidPermissionsStatus {
  status: 'ok' | 'simulated' | 'error';
  platform: NativePlatform;
  usageStats: boolean;
  overlay: boolean;
  message: string;
}

export interface NativeActionResult {
  status: 'ok' | 'simulated' | 'error';
  platform: NativePlatform;
  message: string;
}

export interface TauriVaultSyncPayload {
  bankSeconds: number;
  lockEnabled: boolean;
  strictness: LockStrictness;
  blockedProcesses: string[];
}

export interface AndroidVaultSyncPayload {
  bankSeconds: number;
  lockEnabled: boolean;
  strictness: LockStrictness;
  blockedPackages: string[];
}

export interface ScreenLockPlugin {
  checkPermissions(): Promise<{ usageStats: boolean; overlay: boolean }>;
  requestUsageStatsPermission(): Promise<void>;
  requestOverlayPermission(): Promise<void>;
  syncVaultState(options: AndroidVaultSyncPayload): Promise<void>;
  startBlockerService(): Promise<void>;
  stopBlockerService(): Promise<void>;
}

interface WindowWithNativeGlobals extends Window {
  __TAURI_INTERNALS__?: unknown;
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
  };
}

let cachedScreenLockPlugin: ScreenLockPlugin | null = null;

function getScreenLockPlugin(): ScreenLockPlugin | null {
  if (cachedScreenLockPlugin) return cachedScreenLockPlugin;
  try {
    cachedScreenLockPlugin = registerPlugin<ScreenLockPlugin>('ScreenLock');
    return cachedScreenLockPlugin;
  } catch {
    return null;
  }
}

async function invokeTauri<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(command, args);
}

/**
 * Automatically detect whether IronLock is running inside Tauri (Windows PC),
 * Capacitor Native Android, or standard Web/PWA browser/test environments.
 */
export function detectNativePlatform(): NativePlatform {
  if (typeof window === 'undefined') {
    return 'web';
  }

  const win = window as WindowWithNativeGlobals;
  if (Boolean(win.__TAURI_INTERNALS__)) {
    return 'tauri';
  }

  try {
    if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
      return 'capacitor-android';
    }
  } catch {
    // Fallback to checking window.Capacitor directly
  }

  try {
    if (win.Capacitor?.isNativePlatform?.() && win.Capacitor?.getPlatform?.() === 'android') {
      return 'capacitor-android';
    }
  } catch {
    // Safe web fallback
  }

  return 'web';
}

export function getPlatformDisplayName(platform: NativePlatform = detectNativePlatform()): string {
  switch (platform) {
    case 'tauri':
      return 'Windows PC Native';
    case 'capacitor-android':
      return 'Android Native';
    case 'web':
    default:
      return 'Web / PWA Preview';
  }
}

export function extractBlockedTargets(vault: ScreenTimeVaultState): {
  blockedProcesses: string[];
  blockedPackages: string[];
} {
  const blockedProcesses: string[] = [];
  const blockedPackages: string[] = [];

  for (const app of vault.guardedApps) {
    if (!app.enabled) continue;
    if ((app.platform === 'windows' || app.platform === 'both') && app.processName?.trim()) {
      blockedProcesses.push(app.processName.trim());
    }
    if ((app.platform === 'android' || app.platform === 'both') && app.androidPackage?.trim()) {
      blockedPackages.push(app.androidPackage.trim());
    }
  }

  return { blockedProcesses, blockedPackages };
}

/**
 * Sync the current Screen-Time Vault state to the active native enforcement daemon
 * (Tauri Rust watchdog on PC or Capacitor Foreground Service on Android).
 */
export async function syncVaultState(vault: ScreenTimeVaultState): Promise<NativeSyncResult> {
  const platform = detectNativePlatform();
  const timestamp = new Date().toISOString();
  const { blockedProcesses, blockedPackages } = extractBlockedTargets(vault);

  if (platform === 'tauri') {
    const payload: TauriVaultSyncPayload = {
      bankSeconds: Math.max(0, Math.floor(vault.bankSeconds)),
      lockEnabled: vault.lockEnabled,
      strictness: vault.strictness,
      blockedProcesses,
    };
    try {
      // Send both nested `payload` (for struct parameter) and flat fields for command compatibility.
      await invokeTauri('sync_vault_state', {
        payload,
        ...payload,
      });
      return {
        status: 'synced',
        platform,
        timestamp,
        blockedCount: blockedProcesses.length,
        message: `Synced ${blockedProcesses.length} Windows process guard(s) to Rust watchdog.`,
      };
    } catch (err) {
      return {
        status: 'error',
        platform,
        timestamp,
        blockedCount: blockedProcesses.length,
        message: err instanceof Error ? err.message : 'Failed to sync with Tauri watchdog.',
      };
    }
  }

  if (platform === 'capacitor-android') {
    const plugin = getScreenLockPlugin();
    if (!plugin) {
      return {
        status: 'error',
        platform,
        timestamp,
        blockedCount: blockedPackages.length,
        message: 'Android ScreenLock plugin unavailable.',
      };
    }
    try {
      await plugin.syncVaultState({
        bankSeconds: Math.max(0, Math.floor(vault.bankSeconds)),
        lockEnabled: vault.lockEnabled,
        strictness: vault.strictness,
        blockedPackages,
      });
      return {
        status: 'synced',
        platform,
        timestamp,
        blockedCount: blockedPackages.length,
        message: `Synced ${blockedPackages.length} Android app guard(s) to Blocker Service.`,
      };
    } catch (err) {
      return {
        status: 'error',
        platform,
        timestamp,
        blockedCount: blockedPackages.length,
        message: err instanceof Error ? err.message : 'Failed to sync Android ScreenLock plugin.',
      };
    }
  }

  const totalEnabled = vault.guardedApps.filter((a) => a.enabled).length;
  return {
    status: 'simulated',
    platform,
    timestamp,
    blockedCount: totalEnabled,
    message: `Web preview: simulated vault sync (${totalEnabled} guarded apps armed).`,
  };
}

/**
 * Query currently running blocked Windows `.exe` processes via Tauri.
 */
export async function getRunningBlockedApps(): Promise<RunningBlockedAppsResult> {
  const platform = detectNativePlatform();

  if (platform === 'tauri') {
    try {
      const processes = await invokeTauri<string[]>('get_running_blocked_apps');
      const safeList = Array.isArray(processes) ? processes : [];
      return {
        status: 'ok',
        platform,
        processes: safeList,
        message:
          safeList.length > 0
            ? `Detected ${safeList.length} blocked app(s): ${safeList.join(', ')}`
            : 'No guarded Windows processes currently running.',
      };
    } catch (err) {
      return {
        status: 'error',
        platform,
        processes: [],
        message: err instanceof Error ? err.message : 'Unable to query running blocked apps.',
      };
    }
  }

  return {
    status: 'simulated',
    platform,
    processes: [],
    message:
      platform === 'capacitor-android'
        ? 'Android monitors foreground packages via UsageStatsManager.'
        : 'Web preview: process scanning runs natively in the Windows Tauri build.',
  };
}

/**
 * Trigger an immediate enforcement sweep on the Tauri Windows Rust blocker.
 */
export async function enforceLockNow(): Promise<EnforceLockResult> {
  const platform = detectNativePlatform();

  if (platform === 'tauri') {
    try {
      const res = await invokeTauri<{ activeBlockedProcesses?: string[]; active_blocked_processes?: string[]; message?: string } | string[] | null>(
        'enforce_lock_now'
      );
      let active: string[] = [];
      let message = 'Windows blocker check completed.';
      if (Array.isArray(res)) {
        active = res;
      } else if (res && typeof res === 'object') {
        active = res.activeBlockedProcesses ?? res.active_blocked_processes ?? [];
        if (res.message) message = res.message;
      }
      return {
        status: 'enforced',
        platform,
        activeBlockedProcesses: active,
        message,
      };
    } catch (err) {
      return {
        status: 'error',
        platform,
        activeBlockedProcesses: [],
        message: err instanceof Error ? err.message : 'Failed to trigger Windows blocker check.',
      };
    }
  }

  return {
    status: 'simulated',
    platform,
    activeBlockedProcesses: [],
    message: 'Web preview: simulated immediate lock enforcement check.',
  };
}

/**
 * Check Android Usage Stats & Display Over Other Apps permissions.
 */
export async function checkAndroidPermissions(): Promise<AndroidPermissionsStatus> {
  const platform = detectNativePlatform();

  if (platform === 'capacitor-android') {
    const plugin = getScreenLockPlugin();
    if (!plugin) {
      return {
        status: 'error',
        platform,
        usageStats: false,
        overlay: false,
        message: 'ScreenLock Capacitor plugin not registered.',
      };
    }
    try {
      const result = await plugin.checkPermissions();
      return {
        status: 'ok',
        platform,
        usageStats: Boolean(result?.usageStats),
        overlay: Boolean(result?.overlay),
        message:
          result?.usageStats && result?.overlay
            ? 'All Android enforcement permissions granted.'
            : 'Grant Usage Access & Overlay permissions to intercept apps.',
      };
    } catch (err) {
      return {
        status: 'error',
        platform,
        usageStats: false,
        overlay: false,
        message: err instanceof Error ? err.message : 'Could not inspect Android permissions.',
      };
    }
  }

  return {
    status: 'simulated',
    platform,
    usageStats: false,
    overlay: false,
    message:
      platform === 'tauri'
        ? 'Android permissions not required on Windows PC.'
        : 'Web preview: Android permissions apply on the native APK build.',
  };
}

export async function requestUsageStatsPermission(): Promise<NativeActionResult> {
  const platform = detectNativePlatform();

  if (platform === 'capacitor-android') {
    const plugin = getScreenLockPlugin();
    if (!plugin) {
      return { status: 'error', platform, message: 'ScreenLock plugin unavailable.' };
    }
    try {
      await plugin.requestUsageStatsPermission();
      return {
        status: 'ok',
        platform,
        message: 'Opened Android Usage Access settings.',
      };
    } catch (err) {
      return {
        status: 'error',
        platform,
        message: err instanceof Error ? err.message : 'Failed to open Usage Access settings.',
      };
    }
  }

  return {
    status: 'simulated',
    platform,
    message: 'Web preview: opens Android Usage Access settings on native APK.',
  };
}

export async function requestOverlayPermission(): Promise<NativeActionResult> {
  const platform = detectNativePlatform();

  if (platform === 'capacitor-android') {
    const plugin = getScreenLockPlugin();
    if (!plugin) {
      return { status: 'error', platform, message: 'ScreenLock plugin unavailable.' };
    }
    try {
      await plugin.requestOverlayPermission();
      return {
        status: 'ok',
        platform,
        message: 'Opened Display Over Other Apps settings.',
      };
    } catch (err) {
      return {
        status: 'error',
        platform,
        message: err instanceof Error ? err.message : 'Failed to open Overlay settings.',
      };
    }
  }

  return {
    status: 'simulated',
    platform,
    message: 'Web preview: opens Android Display Over Other Apps settings on native APK.',
  };
}

export async function startAndroidBlockerService(): Promise<NativeActionResult> {
  const platform = detectNativePlatform();

  if (platform === 'capacitor-android') {
    const plugin = getScreenLockPlugin();
    if (!plugin) {
      return { status: 'error', platform, message: 'ScreenLock plugin unavailable.' };
    }
    try {
      await plugin.startBlockerService();
      return {
        status: 'ok',
        platform,
        message: 'Android foreground blocker service started.',
      };
    } catch (err) {
      return {
        status: 'error',
        platform,
        message: err instanceof Error ? err.message : 'Failed to start blocker service.',
      };
    }
  }

  return {
    status: 'simulated',
    platform,
    message: 'Web preview: simulated Android foreground blocker start.',
  };
}

export async function stopAndroidBlockerService(): Promise<NativeActionResult> {
  const platform = detectNativePlatform();

  if (platform === 'capacitor-android') {
    const plugin = getScreenLockPlugin();
    if (!plugin) {
      return { status: 'error', platform, message: 'ScreenLock plugin unavailable.' };
    }
    try {
      await plugin.stopBlockerService();
      return {
        status: 'ok',
        platform,
        message: 'Android foreground blocker service stopped.',
      };
    } catch (err) {
      return {
        status: 'error',
        platform,
        message: err instanceof Error ? err.message : 'Failed to stop blocker service.',
      };
    }
  }

  return {
    status: 'simulated',
    platform,
    message: 'Web preview: simulated Android foreground blocker stop.',
  };
}

export const nativeBridge = {
  detectNativePlatform,
  getPlatformDisplayName,
  extractBlockedTargets,
  syncVaultState,
  getRunningBlockedApps,
  enforceLockNow,
  checkAndroidPermissions,
  requestUsageStatsPermission,
  requestOverlayPermission,
  startAndroidBlockerService,
  stopAndroidBlockerService,
};
