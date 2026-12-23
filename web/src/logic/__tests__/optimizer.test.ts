import { describe, expect, it } from 'vitest';
import type { AppPackageInfo } from '@shared/rpc';
import {
  buildAdTelemetryOperations,
  buildAnimationScaleOperations,
  buildArtCompileOperations,
  buildBackgroundLockOperations,
  buildDebloatOperations,
  buildGameModeOperations,
  buildPrivateDnsOperations,
  buildQuickAdCleanOperations,
  matchInstalledBloatware,
} from '../optimizer';

const POCO_SAMPLE: AppPackageInfo[] = [
  {
    packageName: 'com.miui.analytics',
    label: 'Analytics',
    isSystem: true,
    isEnabled: true,
    isProtected: false,
    category: 'Sistem',
  },
  {
    packageName: 'com.xiaomi.finddevice',
    label: 'Find Device',
    isSystem: true,
    isEnabled: true,
    isProtected: true,
    category: 'Sistem',
  },
  {
    packageName: 'com.facebook.appmanager',
    label: 'Meta App Manager',
    isSystem: true,
    isEnabled: false,
    isProtected: false,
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
    packageName: 'com.samsung.android.bixby.agent',
    label: 'Bixby',
    isSystem: true,
    isEnabled: true,
    isProtected: false,
    category: 'Sistem',
  },
];

describe('optimizer builders', () => {
  it('matches only installed catalog bloatware and excludes protected packages', () => {
    const matched = matchInstalledBloatware(POCO_SAMPLE);
    expect(matched.map((m) => m.packageName)).toEqual([
      'com.miui.analytics',
      'com.facebook.appmanager',
      'com.samsung.android.bixby.agent',
    ]);
    expect(matched[0].isEnabled).toBe(true);
    expect(matched[1].isEnabled).toBe(false);
    expect(matched[2].vendor).toBe('Samsung');
  });

  it('never freezes or uninstalls static protected packages and restores uninstalled packages via install-existing', () => {
    const ops = buildDebloatOperations(
      ['com.xiaomi.finddevice', 'com.miui.analytics', 'id.kodok.bridge'],
      'freeze',
    );
    expect(ops).toEqual([
      { type: 'disable_package', packageName: 'com.miui.analytics' },
    ]);

    const uninstallOps = buildDebloatOperations(
      ['com.miui.home', 'com.miui.analytics', 'id.kodok.bridge', 'id.kodok.lite'],
      'uninstall',
    );
    expect(uninstallOps).toEqual([
      { type: 'uninstall_package', packageName: 'com.miui.analytics' },
    ]);

    const restoreOps = buildDebloatOperations(
      ['com.miui.analytics', 'com.facebook.appmanager'],
      'restore',
      [
        {
          packageName: 'com.miui.analytics',
          label: 'Analytics',
          isSystem: true,
          isEnabled: false,
          isUninstalled: true,
          isProtected: false,
          category: 'Sistem',
        },
        {
          packageName: 'com.facebook.appmanager',
          label: 'Meta App Manager',
          isSystem: true,
          isEnabled: false,
          isUninstalled: false,
          isProtected: false,
          category: 'Sistem',
        },
      ],
    );
    expect(restoreOps).toEqual([
      { type: 'install_existing_package', packageName: 'com.miui.analytics' },
      { type: 'enable_package', packageName: 'com.facebook.appmanager' },
    ]);
  });

  it('builds strict background lock appops + standby bucket operations', () => {
    const ops = buildBackgroundLockOperations(['com.instagram.android']);
    expect(ops).toHaveLength(3);
    expect(ops[0]).toEqual({
      type: 'set_standby_bucket',
      packageName: 'com.instagram.android',
      bucket: 'restricted',
    });
    expect(ops[1]).toEqual({
      type: 'set_appops',
      packageName: 'com.instagram.android',
      op: 'RUN_ANY_IN_BACKGROUND',
      mode: 'ignore',
    });
    expect(ops[2]).toEqual({
      type: 'set_appops',
      packageName: 'com.instagram.android',
      op: 'WAKE_LOCK',
      mode: 'ignore',
    });
  });

  it('validates Private DNS hostnames and supports presets/off', () => {
    const adguard = buildPrivateDnsOperations('adguard');
    expect(adguard[1]).toEqual({
      type: 'set_setting',
      namespace: 'global',
      key: 'private_dns_specifier',
      value: 'dns.adguard-dns.com',
    });

    const off = buildPrivateDnsOperations('off');
    expect(off).toEqual([
      {
        type: 'set_setting',
        namespace: 'global',
        key: 'private_dns_mode',
        value: 'off',
      },
    ]);

    expect(() => buildPrivateDnsOperations('custom', 'bad host; rm -rf /')).toThrow();
    expect(buildPrivateDnsOperations('custom', 'my.nextdns.io')[1]).toMatchObject({
      value: 'my.nextdns.io',
    });
  });

  it('builds animation scale, ART compile, and game mode operations', () => {
    expect(buildAnimationScaleOperations('0.25')).toHaveLength(3);
    expect(buildArtCompileOperations(['com.whatsapp'], 'speed-profile')).toEqual([
      { type: 'compile_package', packageName: 'com.whatsapp', mode: 'speed-profile' },
    ]);
    expect(buildGameModeOperations('com.mobile.legends', 'performance', '0.75')).toEqual([
      {
        type: 'set_game_mode',
        packageName: 'com.mobile.legends',
        mode: 'performance',
        downscale: '0.75',
      },
    ]);
    expect(buildGameModeOperations('com.mobile.legends', 'reset', '0.75')).toEqual([
      {
        type: 'set_game_mode',
        packageName: 'com.mobile.legends',
        mode: 'reset',
      },
    ]);
    expect(buildAdTelemetryOperations('universal', true)).toEqual([
      {
        type: 'set_setting',
        namespace: 'global',
        key: 'network_recommendations_enabled',
        value: '0',
      },
    ]);
    expect(buildAdTelemetryOperations('xiaomi_hyperos', true)).toEqual([
      {
        type: 'set_setting',
        namespace: 'global',
        key: 'personalized_ad_enabled',
        value: '0',
      },
    ]);
  });

  it('builds Quick Ad-Clean plan with AdGuard DNS, HyperOS/universal flags, and uninstall default for adware', () => {
    const packages: AppPackageInfo[] = [
      ...POCO_SAMPLE,
      {
        packageName: 'com.miui.msa.global',
        label: 'MSA',
        isSystem: true,
        isEnabled: true,
        isProtected: false,
        category: 'Sistem',
      },
      {
        packageName: 'com.miui.systemAdSolution',
        label: 'SystemAdSolution',
        isSystem: true,
        isEnabled: true,
        isProtected: false,
        category: 'Sistem',
      },
      {
        packageName: 'com.transsion.phoenix',
        label: 'Phoenix',
        isSystem: true,
        isEnabled: true,
        isProtected: false,
        category: 'Browser',
      },
    ];

    const matched = matchInstalledBloatware(packages);
    expect(matched.find((m) => m.packageName === 'com.miui.msa.global')?.category).toBe('ads_telemetry');
    expect(matched.find((m) => m.packageName === 'com.transsion.phoenix')?.vendor).toContain('Transsion');

    const uninstallPlan = buildQuickAdCleanOperations({
      packages,
      isMiuiOrHyperOs: true,
      includePrivateDns: true,
      dnsPreset: 'adguard',
      includeSystemFlags: true,
      adPackageAction: 'uninstall',
    });

    expect(uninstallPlan.adPackages.map((p) => p.packageName)).toEqual([
      'com.miui.analytics',
      'com.miui.msa.global',
      'com.miui.systemAdSolution',
    ]);
    expect(uninstallPlan.operations).toContainEqual({
      type: 'set_setting',
      namespace: 'global',
      key: 'private_dns_specifier',
      value: 'dns.adguard-dns.com',
    });
    expect(uninstallPlan.operations).toContainEqual({
      type: 'set_setting',
      namespace: 'global',
      key: 'personalized_ad_enabled',
      value: '0',
    });
    expect(uninstallPlan.operations).toContainEqual({
      type: 'uninstall_package',
      packageName: 'com.miui.msa.global',
    });

    const freezePlan = buildQuickAdCleanOperations({
      packages,
      isMiuiOrHyperOs: false,
      includePrivateDns: false,
      includeSystemFlags: false,
      adPackageAction: 'freeze',
    });
    expect(freezePlan.operations).toContainEqual({
      type: 'disable_package',
      packageName: 'com.miui.msa.global',
    });
  });
});
