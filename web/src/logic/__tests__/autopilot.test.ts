import { describe, expect, it } from 'vitest';
import type { AppPackageInfo, AutopilotProfile, DeviceInventoryResult } from '@shared/rpc';
import {
  buildProfileTemplate,
  computeNextFireAt,
  describeAction,
  describeRelativeTime,
  describeTrigger,
  dozeModeFromState,
  dozeModeOps,
  mergeTemplates,
} from '../autopilot';

describe('describeTrigger', () => {
  it('time every day', () => {
    expect(describeTrigger({ type: 'time', hour: 22, minute: 0, days: [] })).toBe('Setiap hari 22:00');
    expect(describeTrigger({ type: 'time', hour: 8, minute: 5, days: [1, 2, 3, 4, 5, 6, 7] })).toBe(
      'Setiap hari 08:05',
    );
  });
  it('collapses consecutive ranges', () => {
    expect(describeTrigger({ type: 'time', hour: 6, minute: 30, days: [1, 2, 3, 4, 5] })).toBe('Sen–Jum 06:30');
    expect(describeTrigger({ type: 'time', hour: 6, minute: 30, days: [5, 3, 4] })).toBe('Rab–Jum 06:30');
  });
  it('lists non-consecutive days', () => {
    expect(describeTrigger({ type: 'time', hour: 7, minute: 0, days: [1, 3, 5] })).toBe('Sen, Rab, Jum 07:00');
    expect(describeTrigger({ type: 'time', hour: 9, minute: 0, days: [6, 7] })).toBe('Sab, Min 09:00');
    expect(describeTrigger({ type: 'time', hour: 9, minute: 0, days: [1, 2, 3, 6] })).toBe('Sen–Rab, Sab 09:00');
  });
  it('battery and charging', () => {
    expect(describeTrigger({ type: 'battery_below', percent: 20 })).toBe('Baterai < 20%');
    expect(describeTrigger({ type: 'charging', state: 'start' })).toBe('Saat mulai mengisi daya');
    expect(describeTrigger({ type: 'charging', state: 'stop' })).toBe('Saat berhenti mengisi daya');
  });
});

describe('describeAction', () => {
  const profiles: AutopilotProfile[] = [{ id: 'p1', name: 'Fokus', operations: [], createdAt: 0 }];
  it('names the profile', () => {
    expect(describeAction({ type: 'apply_profile', profileId: 'p1' }, profiles)).toBe('Terapkan Fokus');
    expect(describeAction({ type: 'rollback_profile', profileId: 'p1' }, profiles)).toBe('Batalkan Fokus');
  });
  it('handles a deleted profile', () => {
    expect(describeAction({ type: 'apply_profile', profileId: 'x' }, profiles)).toBe('Terapkan profil terhapus');
  });
});

describe('doze modes', () => {
  it('unrestricted', () => {
    expect(dozeModeOps('a.b', 'unrestricted')).toEqual([
      { type: 'set_doze_whitelist', packageName: 'a.b', exempt: true },
      { type: 'set_appops', packageName: 'a.b', op: 'RUN_ANY_IN_BACKGROUND', mode: 'allow' },
      { type: 'set_appops', packageName: 'a.b', op: 'WAKE_LOCK', mode: 'allow' },
      { type: 'set_standby_bucket', packageName: 'a.b', bucket: 'active' },
    ]);
  });
  it('optimized', () => {
    expect(dozeModeOps('a.b', 'optimized')).toEqual([
      { type: 'set_doze_whitelist', packageName: 'a.b', exempt: false },
      { type: 'set_appops', packageName: 'a.b', op: 'RUN_ANY_IN_BACKGROUND', mode: 'allow' },
      { type: 'set_appops', packageName: 'a.b', op: 'WAKE_LOCK', mode: 'allow' },
      { type: 'set_standby_bucket', packageName: 'a.b', bucket: 'active' },
    ]);
  });
  it('restricted', () => {
    expect(dozeModeOps('a.b', 'restricted')).toEqual([
      { type: 'set_doze_whitelist', packageName: 'a.b', exempt: false },
      { type: 'set_appops', packageName: 'a.b', op: 'RUN_ANY_IN_BACKGROUND', mode: 'ignore' },
      { type: 'set_appops', packageName: 'a.b', op: 'WAKE_LOCK', mode: 'ignore' },
      { type: 'set_standby_bucket', packageName: 'a.b', bucket: 'restricted' },
    ]);
  });
  it('drops the doze whitelist op for another phone', () => {
    const ops = dozeModeOps('a.b', 'restricted', true);
    expect(ops.map((o) => o.type)).not.toContain('set_doze_whitelist');
    expect(ops).toHaveLength(3);
  });
  it('derives mode from state', () => {
    expect(dozeModeFromState({ exempt: true, runAnyInBackground: 'ignore', bucket: 'restricted' })).toBe('unrestricted');
    expect(dozeModeFromState({ exempt: false, runAnyInBackground: 'ignore', bucket: 'active' })).toBe('restricted');
    expect(dozeModeFromState({ exempt: false, runAnyInBackground: 'allow', bucket: 'restricted' })).toBe('restricted');
    expect(dozeModeFromState({ exempt: false, runAnyInBackground: null, bucket: null })).toBe('optimized');
    expect(dozeModeFromState({ exempt: false, runAnyInBackground: 'allow', bucket: 'active' })).toBe('optimized');
  });
});

describe('computeNextFireAt', () => {
  const at = (h: number, m: number, dayOffset = 0) => {
    const d = new Date(2026, 11, 16 + dayOffset, h, m, 0, 0); // 16 Des 2026 = Rabu
    return d.getTime();
  };
  it('later today', () => {
    expect(computeNextFireAt({ type: 'time', hour: 22, minute: 0, days: [] }, at(10, 0))).toBe(at(22, 0));
  });
  it('already passed / exactly now goes to tomorrow', () => {
    expect(computeNextFireAt({ type: 'time', hour: 8, minute: 0, days: [] }, at(10, 0))).toBe(at(8, 0, 1));
    expect(computeNextFireAt({ type: 'time', hour: 10, minute: 0, days: [] }, at(10, 0))).toBe(at(10, 0, 1));
  });
  it('day filter wraps to next week', () => {
    // Rabu 10:00, hanya Senin -> Senin depan (+5 hari)
    expect(computeNextFireAt({ type: 'time', hour: 9, minute: 0, days: [1] }, at(10, 0))).toBe(at(9, 0, 5));
  });
});

describe('describeRelativeTime', () => {
  it('formats', () => {
    const now = 1_000_000_000_000;
    expect(describeRelativeTime(now - 20_000, now)).toBe('baru saja');
    expect(describeRelativeTime(now - 5 * 60_000, now)).toBe('5 mnt lalu');
    expect(describeRelativeTime(now - 3 * 3_600_000, now)).toBe('3 jam lalu');
    expect(describeRelativeTime(now - 2 * 86_400_000, now)).toBe('2 hari lalu');
  });
});

describe('profile templates', () => {
  const pkg = (packageName: string, category: AppPackageInfo['category']): AppPackageInfo => ({
    packageName,
    label: packageName,
    isSystem: false,
    isEnabled: true,
    isProtected: false,
    category,
  });
  const inventory: DeviceInventoryResult = {
    packages: [pkg('com.game.x', 'Game'), pkg('com.tool.y', 'Utilitas')],
    settings: {} as DeviceInventoryResult['settings'],
    protectedPackages: [],
  };

  it('monokrom uses daltonizer settings', () => {
    const t = buildProfileTemplate('monokrom', null);
    expect(t?.name).toBe('Monokrom');
    expect(t?.operations).toEqual([
      { type: 'set_setting', namespace: 'secure', key: 'accessibility_display_daltonizer_enabled', value: '1' },
      { type: 'set_setting', namespace: 'secure', key: 'accessibility_display_daltonizer', value: '0' },
    ]);
  });
  it('dns anti-iklan and animasi cepat', () => {
    const dns = buildProfileTemplate('dns_antiiklan', null);
    expect(dns?.operations).toContainEqual({
      type: 'set_setting',
      namespace: 'global',
      key: 'private_dns_specifier',
      value: 'dns.adguard-dns.com',
    });
    const anim = buildProfileTemplate('animasi_cepat', null);
    expect(anim?.operations).toHaveLength(3);
    expect(anim?.operations.every((o) => o.type === 'set_setting' && o.value === '0.5')).toBe(true);
  });
  it('fokus needs inventory and freezes distractions', () => {
    expect(buildProfileTemplate('fokus', null)).toBeNull();
    const t = buildProfileTemplate('fokus', inventory);
    expect(t?.operations).toContainEqual({ type: 'disable_package', packageName: 'com.game.x' });
    expect(t?.operations).not.toContainEqual({ type: 'disable_package', packageName: 'com.tool.y' });
  });
  it('merge combines and dedupes', () => {
    const m = mergeTemplates(['monokrom', 'monokrom', 'animasi_cepat'], null);
    expect(m?.name).toBe('Monokrom + Animasi Cepat');
    expect(m?.operations).toHaveLength(5);
    expect(mergeTemplates(['fokus'], null)).toBeNull();
  });
});
