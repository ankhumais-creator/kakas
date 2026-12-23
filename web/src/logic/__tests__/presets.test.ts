import { describe, expect, it } from 'vitest';
import type { AppPackageInfo } from '@shared/rpc';
import {
  buildOperationsFromPreset,
  createPresetBundle,
  parsePresetBundle,
} from '../presets';

const SAMPLE_PACKAGES: AppPackageInfo[] = [
  {
    packageName: 'id.kodok.bridge',
    label: 'Kodok',
    isSystem: false,
    isEnabled: true,
    isProtected: true,
    category: 'Utilitas',
  },
  {
    packageName: 'com.xiaomi.mircs',
    label: 'Xiaomi RCS',
    isSystem: true,
    isEnabled: true,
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
];

describe('preset export/import', () => {
  it('round-trips a preset bundle and builds safe operations', () => {
    const bundle = createPresetBundle({
      name: 'Poco Daily Clean',
      status: null,
      inventory: {
        packages: SAMPLE_PACKAGES,
        protectedPackages: ['id.kodok.bridge'],
        settings: {
          daltonizerEnabled: null,
          daltonizerMode: null,
          windowAnimationScale: '0.5',
          transitionAnimationScale: '0.5',
          animatorDurationScale: '0.5',
          privateDnsMode: 'hostname',
          privateDnsSpecifier: 'dns.adguard-dns.com',
          personalizedAdEnabled: null,
          networkRecommendationsEnabled: null,
        },
      },
      debloatPackages: ['com.xiaomi.mircs', 'id.kodok.bridge', 'com.not.installed'],
    });

    const parsed = parsePresetBundle(JSON.stringify(bundle));
    expect(parsed.name).toBe('Poco Daily Clean');

    const ops = buildOperationsFromPreset(parsed, SAMPLE_PACKAGES);
    const disabled = ops.filter((o) => o.type === 'disable_package').map((o) => o.packageName);
    expect(disabled).toEqual(['com.xiaomi.mircs']); // protected & missing filtered out
    expect(ops.some((o) => o.type === 'set_setting' && o.key === 'private_dns_specifier')).toBe(true);
    expect(ops.some((o) => o.type === 'set_setting' && o.key === 'window_animation_scale')).toBe(true);
  });

  it('rejects malformed JSON or shell-injection package names', () => {
    expect(() => parsePresetBundle('{bad')).toThrow();
    expect(() =>
      parsePresetBundle(
        JSON.stringify({
          version: 1,
          name: 'Bad',
          debloatPackages: ['com.foo; rm -rf /'],
        }),
      ),
    ).toThrow();
  });
});
