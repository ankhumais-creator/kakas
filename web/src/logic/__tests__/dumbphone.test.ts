import { describe, expect, it } from 'vitest';
import type { AppPackageInfo, DiagnosticsMetricsResult } from '@shared/rpc';
import {
  buildDumbphoneOperations,
  computeDiagnosticsDelta,
  computeInitialWhitelist,
  isEssentialDailyApp,
} from '../dumbphone';

const SAMPLE_APPS: AppPackageInfo[] = [
  {
    packageName: 'id.kodok.bridge',
    label: 'Kodok',
    isSystem: false,
    isEnabled: true,
    isProtected: true,
    category: 'Utilitas',
  },
  {
    packageName: 'com.android.systemui',
    label: 'System UI',
    isSystem: true,
    isEnabled: true,
    isProtected: true,
    category: 'Sistem',
  },
  {
    packageName: 'com.whatsapp',
    label: 'WhatsApp',
    isSystem: false,
    isEnabled: true,
    isProtected: false,
    category: 'Chat',
  },
  {
    packageName: 'com.zhiliaoapp.musically',
    label: 'TikTok',
    isSystem: false,
    isEnabled: true,
    isProtected: false,
    category: 'Sosmed',
  },
  {
    packageName: 'com.google.android.youtube',
    label: 'YouTube',
    isSystem: true,
    isEnabled: true,
    isProtected: false,
    category: 'Video',
  },
  {
    packageName: 'com.miui.home',
    label: 'POCO Launcher',
    isSystem: true,
    isEnabled: true,
    isProtected: true,
    category: 'Sistem',
  },
];

describe('dumbphone planner', () => {
  it('never disables protected packages or bridge itself', () => {
    const ops = buildDumbphoneOperations(SAMPLE_APPS, {
      presetId: 'strict',
      whitelistPackages: new Set(), // empty whitelist worst case
      grayscale: true,
      disableAnimations: true,
      restrictBackground: true,
      includeSystemDistractions: true,
    });

    const disabledTargets = ops.operations
      .filter((op) => op.type === 'disable_package')
      .map((op) => op.packageName);

    expect(disabledTargets).not.toContain('id.kodok.bridge');
    expect(disabledTargets).not.toContain('com.android.systemui');
    expect(disabledTargets).not.toContain('com.miui.home');
    expect(disabledTargets).toContain('com.zhiliaoapp.musically');
    expect(disabledTargets).toContain('com.google.android.youtube');
  });

  it('keeps WhatsApp enabled in strict preset whitelist', () => {
    const whitelist = computeInitialWhitelist(SAMPLE_APPS, 'strict');
    expect(whitelist.has('com.whatsapp')).toBe(true);
    expect(whitelist.has('com.zhiliaoapp.musically')).toBe(false);
    expect(whitelist.has('com.google.android.youtube')).toBe(false);

    const preview = buildDumbphoneOperations(SAMPLE_APPS, {
      presetId: 'strict',
      whitelistPackages: whitelist,
      grayscale: true,
      disableAnimations: true,
      restrictBackground: true,
      includeSystemDistractions: true,
    });

    expect(preview.packagesToFreeze.map((p) => p.packageName)).toEqual([
      'com.zhiliaoapp.musically',
      'com.google.android.youtube',
    ]);
    expect(preview.settingChangesCount).toBe(5);
    expect(preview.bucketChangesCount).toBe(1); // WhatsApp restricted in background
  });

  it('computes before/after diagnostics delta accurately', () => {
    const base: DiagnosticsMetricsResult = {
      timestamp: 1000,
      memory: { totalMb: 6000, availableMb: 2100, usedMb: 3900 },
      battery: { level: 80, status: 'Discharging', tempC: 34.5, voltageMv: 3980 },
      thermal: { status: 'NONE', maxTempC: 36.2 },
      storage: null,
      packages: { total: 210, userTotal: 65, disabledCount: 2 },
      settings: {
        daltonizerEnabled: '0',
        daltonizerMode: null,
        windowAnimationScale: '1.0',
        transitionAnimationScale: '1.0',
        animatorDurationScale: '1.0',
        privateDnsMode: 'off',
        privateDnsSpecifier: null,
        personalizedAdEnabled: null,
        networkRecommendationsEnabled: null,
      },
    };
    const after: DiagnosticsMetricsResult = {
      ...base,
      timestamp: 2000,
      memory: { totalMb: 6000, availableMb: 2650, usedMb: 3350 },
      battery: { level: 79, status: 'Discharging', tempC: 33.1, voltageMv: 3970 },
      storage: null,
      packages: { total: 210, userTotal: 65, disabledCount: 24 },
    };

    const delta = computeDiagnosticsDelta(base, after);
    expect(delta.usedRamDeltaMb).toBe(-550);
    expect(delta.availableRamDeltaMb).toBe(550);
    expect(delta.disabledPackagesDelta).toBe(22);
    expect(delta.batteryTempDeltaC).toBe(-1.4);
  });

  it('automatically keeps essential Indonesian banking and e-wallet apps in initial whitelist', () => {
    const apps: AppPackageInfo[] = [
      ...SAMPLE_APPS,
      {
        packageName: 'com.bca',
        label: 'myBCA',
        isSystem: false,
        isEnabled: true,
        isProtected: false,
        category: 'Utilitas',
      },
      {
        packageName: 'id.dana',
        label: 'DANA',
        isSystem: false,
        isEnabled: true,
        isProtected: false,
        category: 'Belanja',
      },
    ];
    expect(isEssentialDailyApp(apps[apps.length - 1])).toBe(true);
    const wl = computeInitialWhitelist(apps, 'strict');
    expect(wl.has('com.bca')).toBe(true);
    expect(wl.has('id.dana')).toBe(true);
  });
});
