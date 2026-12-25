import { describe, expect, it } from 'vitest';
import { BUILTIN_EXERCISES } from '../data/exerciseCatalog';
import { createInitialState } from '../store/useIronLockStore';
import type { ExchangeRateRule } from '../types/ironlock';
import {
  PRESET_ECONOMY_PROFILES,
  applyEconomyProfile,
  calculateEarnedSeconds,
  calculateUnitsNeededForMinutes,
  describeExchangeRule,
  detectActiveEconomyProfile,
  formatCountdown,
} from './screenTimeVault';
import { nativeBridge } from '../services/nativeBridge';

describe('screenTimeVault engine', () => {
  const defaultPushupRule: ExchangeRateRule = {
    exerciseId: 'pushups',
    unitsRequired: 10,
    minutesRewarded: 1,
  };

  const customGenerousPushupRule: ExchangeRateRule = {
    exerciseId: 'pushups',
    unitsRequired: 5,
    minutesRewarded: 2,
  };

  const plankRule: ExchangeRateRule = {
    exerciseId: 'plank',
    unitsRequired: 30,
    minutesRewarded: 1,
  };

  describe('calculateEarnedSeconds', () => {
    it('awards 60 seconds for 10 push-ups under the default 10:1 exchange rule', () => {
      const result = calculateEarnedSeconds(
        10,
        defaultPushupRule,
        92,
        70,
        true,
        120,
        0
      );
      expect(result).toEqual({
        secondsEarned: 60,
        rejectedForForm: false,
        capped: false,
      });
    });

    it('awards 120 seconds for 5 push-ups under a custom 5 pushups = 2 min rule', () => {
      const result = calculateEarnedSeconds(
        5,
        customGenerousPushupRule,
        88,
        70,
        true,
        120,
        0
      );
      expect(result).toEqual({
        secondsEarned: 120,
        rejectedForForm: false,
        capped: false,
      });
    });

    it('rejects credit for low form when verifiedByVision is true and formScore < minFormScore', () => {
      const result = calculateEarnedSeconds(
        20,
        defaultPushupRule,
        58,
        70,
        true,
        120,
        0
      );
      expect(result).toEqual({
        secondsEarned: 0,
        rejectedForForm: true,
        capped: false,
      });
    });

    it('accepts credit when formScore meets minFormScore exactly', () => {
      const result = calculateEarnedSeconds(
        10,
        defaultPushupRule,
        70,
        70,
        true,
        120,
        0
      );
      expect(result).toEqual({
        secondsEarned: 60,
        rejectedForForm: false,
        capped: false,
      });
    });

    it('does not reject manual (non-vision) logs for low form score', () => {
      const result = calculateEarnedSeconds(
        10,
        defaultPushupRule,
        50,
        70,
        false,
        120,
        0
      );
      expect(result).toEqual({
        secondsEarned: 60,
        rejectedForForm: false,
        capped: false,
      });
    });

    it('clamps earned seconds when approaching the daily earn cap', () => {
      // Cap = 10 min (600s), already earned 570s -> only 30s remaining
      const result = calculateEarnedSeconds(
        10,
        defaultPushupRule,
        95,
        70,
        true,
        10,
        570
      );
      expect(result).toEqual({
        secondsEarned: 30,
        rejectedForForm: false,
        capped: true,
      });
    });

    it('returns 0 seconds with capped=true when daily cap is already exhausted', () => {
      const result = calculateEarnedSeconds(
        10,
        defaultPushupRule,
        95,
        70,
        true,
        10,
        600
      );
      expect(result).toEqual({
        secondsEarned: 0,
        rejectedForForm: false,
        capped: true,
      });
    });

    it('allows unlimited earning when dailyCapMinutes is 0', () => {
      const result = calculateEarnedSeconds(
        50,
        defaultPushupRule,
        90,
        70,
        true,
        0,
        10_000
      );
      expect(result).toEqual({
        secondsEarned: 300,
        rejectedForForm: false,
        capped: false,
      });
    });
  });

  describe('calculateUnitsNeededForMinutes', () => {
    it('returns 50 push-ups for 5 minutes at 10 push-ups = 1 min', () => {
      expect(calculateUnitsNeededForMinutes(5, defaultPushupRule)).toBe(50);
    });

    it('handles custom multi-minute rules and rounds up partial reps', () => {
      // 5 pushups = 2 min -> 2 min needs 5, 1 min needs ceil(2.5) = 3, 5 min needs ceil(12.5) = 13
      expect(calculateUnitsNeededForMinutes(2, customGenerousPushupRule)).toBe(5);
      expect(calculateUnitsNeededForMinutes(1, customGenerousPushupRule)).toBe(3);
      expect(calculateUnitsNeededForMinutes(5, customGenerousPushupRule)).toBe(13);
    });

    it('handles hold-second rules like 30s plank = 1 min', () => {
      expect(calculateUnitsNeededForMinutes(3, plankRule)).toBe(90);
    });

    it('returns 0 for non-positive targets', () => {
      expect(calculateUnitsNeededForMinutes(0, defaultPushupRule)).toBe(0);
      expect(calculateUnitsNeededForMinutes(-5, defaultPushupRule)).toBe(0);
    });
  });

  describe('formatCountdown', () => {
    it('formats seconds under 1 hour as MM:SS', () => {
      expect(formatCountdown(0)).toBe('00:00');
      expect(formatCountdown(5)).toBe('00:05');
      expect(formatCountdown(65)).toBe('01:05');
      expect(formatCountdown(180)).toBe('03:00');
      expect(formatCountdown(3599)).toBe('59:59');
    });

    it('formats durations of 1 hour or longer as Hh MMm', () => {
      expect(formatCountdown(3600)).toBe('1h 00m');
      expect(formatCountdown(5400)).toBe('1h 30m');
      expect(formatCountdown(7265)).toBe('2h 01m');
    });

    it('clamps negative or NaN values cleanly to 00:00', () => {
      expect(formatCountdown(-42)).toBe('00:00');
      expect(formatCountdown(Number.NaN)).toBe('00:00');
    });
  });

  describe('describeExchangeRule', () => {
    it('formats rep-based and hold-based rules cleanly', () => {
      expect(describeExchangeRule(defaultPushupRule, { trackingMode: 'reps' })).toBe(
        '10 reps → 1 min screen time'
      );
      expect(describeExchangeRule(plankRule, { trackingMode: 'hold_seconds' })).toBe(
        '30s hold → 1 min screen time'
      );
    });
  });

  describe('PRESET_ECONOMY_PROFILES', () => {
    it('provides Casual (5/min), Standard (10/min), and Monk Mode (20/min) push-up rates', () => {
      expect(PRESET_ECONOMY_PROFILES.map((p) => p.id)).toEqual([
        'casual',
        'standard',
        'monk',
      ]);

      const casual = applyEconomyProfile('casual', BUILTIN_EXERCISES);
      const standard = applyEconomyProfile('standard', BUILTIN_EXERCISES);
      const monk = applyEconomyProfile('monk', BUILTIN_EXERCISES);

      expect(casual.pushups.unitsRequired).toBe(5);
      expect(standard.pushups.unitsRequired).toBe(10);
      expect(monk.pushups.unitsRequired).toBe(20);

      expect(detectActiveEconomyProfile(casual, BUILTIN_EXERCISES)).toBe('casual');
      expect(detectActiveEconomyProfile(standard, BUILTIN_EXERCISES)).toBe('standard');
      expect(detectActiveEconomyProfile(monk, BUILTIN_EXERCISES)).toBe('monk');
    });
  });

  describe('nativeBridge safe web fallback', () => {
    it('detects web environment and simulates native calls without crashing', async () => {
      expect(nativeBridge.detectNativePlatform()).toBe('web');

      const initialVault = createInitialState().vault;
      const syncRes = await nativeBridge.syncVaultState(initialVault);
      expect(syncRes.status).toBe('simulated');
      expect(syncRes.platform).toBe('web');

      const runningRes = await nativeBridge.getRunningBlockedApps();
      expect(runningRes.status).toBe('simulated');
      expect(runningRes.processes).toEqual([]);

      const enforceRes = await nativeBridge.enforceLockNow();
      expect(enforceRes.status).toBe('simulated');

      const permsRes = await nativeBridge.checkAndroidPermissions();
      expect(permsRes.status).toBe('simulated');
    });
  });
});
