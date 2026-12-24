import { describe, expect, it } from 'vitest';
import type { ProfileApplyResult } from '@shared/rpc';
import {
  ANDROID17_ROOT_ONLY_UNINSTALL_MARKER,
  formatProfileApplyFeedback,
  isAndroid17OrNewer,
  translateProfileError,
} from '../profileFeedback';

function makeResult(overrides: Partial<ProfileApplyResult>): ProfileApplyResult {
  return {
    snapshotId: 'snap_1',
    appliedCount: 0,
    failedCount: 0,
    miuiSecurityBlocked: false,
    results: [],
    ...overrides,
  };
}

describe('profileFeedback', () => {
  it('detects Android 17+ from sdkInt or release string', () => {
    expect(isAndroid17OrNewer({ sdkInt: 36, release: '16' })).toBe(false);
    expect(isAndroid17OrNewer({ sdkInt: 37, release: '17' })).toBe(true);
    expect(isAndroid17OrNewer({ sdkInt: 0, release: '17' })).toBe(true);
    expect(isAndroid17OrNewer({ sdkInt: 36, release: '17.0' })).toBe(true);
    expect(isAndroid17OrNewer({ sdkInt: 0, release: '16' })).toBe(false);
    expect(isAndroid17OrNewer({ sdkInt: 0, release: '-' })).toBe(false);
    expect(isAndroid17OrNewer(null)).toBe(false);
    expect(isAndroid17OrNewer(undefined)).toBe(false);
  });

  it('translates Android 17 root-only uninstall error cleanly', () => {
    const translated = translateProfileError(`Failure [${ANDROID17_ROOT_ONLY_UNINSTALL_MARKER}]`);
    expect(translated).toContain('Android 17 membatasi uninstall aplikasi sistem tanpa root');
    expect(translated).toContain('Bekukan');
    expect(translateProfileError('Some other error')).toBe('Some other error');
    expect(translateProfileError('   ')).toBeNull();
    expect(translateProfileError(null)).toBeNull();
  });

  it('formats miuiSecurityBlocked as error without fallback', () => {
    const fb = formatProfileApplyFeedback(
      'Debloat',
      makeResult({ miuiSecurityBlocked: true, failedCount: 1 }),
    );
    expect(fb.kind).toBe('err');
    expect(fb.hasFallback).toBe(false);
    expect(fb.text).toContain('USB debugging (Security settings)');
  });

  it('formats all-failed raw Android 17 error using translation', () => {
    const fb = formatProfileApplyFeedback(
      'Uninstall',
      makeResult({
        appliedCount: 0,
        failedCount: 1,
        results: [
          {
            index: 0,
            type: 'uninstall_package',
            target: 'uninstall com.google.android.apps.youtube.music',
            success: false,
            error: 'Failure [only root can delete system app for a particular user]',
          },
        ],
      }),
    );
    expect(fb.kind).toBe('err');
    expect(fb.hasFallback).toBe(false);
    expect(fb.text).toContain('Android 17 membatasi uninstall aplikasi sistem tanpa root');
  });

  it('formats all-succeeded uninstall fallback honestly', () => {
    const fb = formatProfileApplyFeedback(
      'Uninstall bloat (2 paket)',
      makeResult({
        appliedCount: 2,
        failedCount: 0,
        results: [
          {
            index: 0,
            type: 'uninstall_package',
            target: 'uninstall com.google.android.apps.subscriptions.red',
            success: true,
            fallbackAction: 'disabled',
          },
          {
            index: 1,
            type: 'uninstall_package',
            target: 'uninstall com.google.android.apps.youtube.music',
            success: true,
            fallbackAction: 'suspended',
          },
        ],
      }),
    );
    expect(fb.kind).toBe('ok');
    expect(fb.hasFallback).toBe(true);
    expect(fb.text).toContain('2 aplikasi sistem otomatis dibekukan');
    expect(fb.text).toContain('Android 17 membatasi uninstall tanpa root');
  });

  it('formats mixed batch with uninstall fallback and failures', () => {
    const fb = formatProfileApplyFeedback(
      'Uninstall bloat',
      makeResult({
        appliedCount: 2,
        failedCount: 1,
        results: [
          { index: 0, type: 'uninstall_package', target: 'a', success: true },
          { index: 1, type: 'uninstall_package', target: 'b', success: true, fallbackAction: 'suspended' },
          { index: 2, type: 'uninstall_package', target: 'c', success: false, error: 'Blocked' },
        ],
      }),
    );
    expect(fb.kind).toBe('ok');
    expect(fb.hasFallback).toBe(true);
    expect(fb.text).toContain('2 berhasil');
    expect(fb.text).toContain('1 aplikasi sistem otomatis dibekukan');
    expect(fb.text).toContain('1 gagal');
  });

  it('formats disable_package suspend fallback and standard success text', () => {
    const suspended = formatProfileApplyFeedback(
      'Bekukan bloat',
      makeResult({
        appliedCount: 1,
        failedCount: 0,
        results: [
          { index: 0, type: 'disable_package', target: 'com.miui.analytics', success: true, fallbackAction: 'suspended' },
        ],
      }),
      'Debloat selesai: 1 dibekukan (0 gagal).',
    );
    expect(suspended.kind).toBe('ok');
    expect(suspended.hasFallback).toBe(true);
    expect(suspended.text).toBe('Debloat selesai: 1 dibekukan (0 gagal). (1 dibekukan lewat mode suspend).');

    const normal = formatProfileApplyFeedback(
      'DNS',
      makeResult({ appliedCount: 2, failedCount: 0 }),
      'Private DNS aktif.',
    );
    expect(normal.kind).toBe('ok');
    expect(normal.hasFallback).toBe(false);
    expect(normal.text).toBe('Private DNS aktif.');
  });
});
