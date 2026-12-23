import { describe, expect, it } from 'vitest';
import type { InstallStagedItem } from '@shared/rpc';
import { canInstall, formatBytes, kindLabel, progressPercent, shouldAutoOpenInstaller, summarizeItem } from '../installer';

function item(over: Partial<InstallStagedItem> = {}): InstallStagedItem {
  return {
    stageId: 's1',
    fileName: 'a.apk',
    format: 'apk',
    packageName: 'com.example.app',
    label: 'Contoh',
    versionName: '1.2.3',
    versionCode: 10,
    installedVersionCode: null,
    kind: 'new',
    targetSdk: 34,
    minSdk: 24,
    sizeBytes: 47_395_635,
    splitNames: ['base.apk'],
    obbCount: 0,
    iconDataUrl: null,
    signatureMismatch: false,
    needsLowSdkBypass: false,
    warnings: [],
    ...over,
  };
}

describe('kindLabel', () => {
  it('memetakan label dan tone', () => {
    expect(kindLabel('new')).toEqual({ label: 'Baru', tone: 'lime' });
    expect(kindLabel('update').label).toBe('Update');
    expect(kindLabel('same').label).toBe('Versi sama');
    expect(kindLabel('downgrade')).toEqual({ label: 'Downgrade', tone: 'amber' });
  });
});

describe('formatBytes', () => {
  it('memakai satuan dan koma desimal', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2,0 KB');
    expect(formatBytes(47_395_635)).toBe('45,2 MB');
    expect(formatBytes(3 * 1024 ** 3)).toBe('3,0 GB');
  });
  it('input aneh dianggap 0', () => {
    expect(formatBytes(-5)).toBe('0 B');
    expect(formatBytes(Number.NaN)).toBe('0 B');
  });
});

describe('summarizeItem', () => {
  it('APK tunggal tanpa split/OBB', () => {
    expect(summarizeItem(item())).toBe('v1.2.3 · 45,2 MB');
  });
  it('split dan OBB', () => {
    expect(
      summarizeItem(item({ splitNames: ['base.apk', 'a.apk', 'b.apk'], obbCount: 1 })),
    ).toBe('v1.2.3 · 45,2 MB · 3 split · 1 OBB');
  });
  it('tanpa versionName tidak menampilkan "v"', () => {
    expect(summarizeItem(item({ versionName: '' }))).toBe('45,2 MB');
  });
});

describe('canInstall', () => {
  it('butuh item dan ADB tersambung', () => {
    expect(canInstall([item()], true)).toBe(true);
    expect(canInstall([item()], false)).toBe(false);
    expect(canInstall([], true)).toBe(false);
  });
});

describe('progressPercent', () => {
  it('menghitung dan membatasi 0..100', () => {
    expect(progressPercent({ bytesDone: 50, bytesTotal: 200 })).toBe(25);
    expect(progressPercent({ bytesDone: 300, bytesTotal: 200 })).toBe(100);
    expect(progressPercent({ bytesDone: 10, bytesTotal: 0 })).toBe(0);
  });
});

describe('shouldAutoOpenInstaller', () => {
  it('opens once for new items, not again for items already shown', () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(shouldAutoOpenInstaller([], store)).toBe(false);
    expect(shouldAutoOpenInstaller([item({ stageId: 'a' })], store)).toBe(true);
    expect(shouldAutoOpenInstaller([item({ stageId: 'a' })], store)).toBe(false);
    expect(shouldAutoOpenInstaller([item({ stageId: 'a' }), item({ stageId: 'b' })], store)).toBe(true);
  });
});
