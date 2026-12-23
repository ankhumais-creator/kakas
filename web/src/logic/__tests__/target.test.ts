import { describe, expect, it } from 'vitest';
import type { RemoteTargetInfo } from '@shared/rpc';
import { describeRemoteAction, mergeTargetEvent, targetDisplayName } from '../target';

const base: RemoteTargetInfo = {
  id: 'remote:ABC',
  serial: 'ABC',
  brand: 'Xiaomi',
  model: 'Redmi Note 8',
  manufacturer: 'Xiaomi',
  release: '11',
  sdkInt: 30,
  isMiuiOrHyperOs: true,
  host: '192.168.1.20',
  port: 40123,
  state: 'connected',
  isSelf: false,
};

describe('targetDisplayName', () => {
  it('menggabung merek dan model, tanpa mengulang merek', () => {
    expect(targetDisplayName({ brand: 'Xiaomi', model: 'Redmi Note 8' })).toBe('Xiaomi Redmi Note 8');
    expect(targetDisplayName({ brand: 'samsung', model: 'Samsung SM-A515F' })).toBe('Samsung SM-A515F');
    expect(targetDisplayName({ brand: '', model: 'X1' })).toBe('X1');
    expect(targetDisplayName({ brand: 'Oppo', model: '' })).toBe('Oppo');
  });
});

describe('mergeTargetEvent', () => {
  it('event {state} saja mengubah state target aktif', () => {
    expect(mergeTargetEvent(base, { state: 'disconnected' })).toEqual({ ...base, state: 'disconnected' });
  });

  it('event RemoteTargetInfo dengan id sama digabung; id lain diabaikan', () => {
    const next = mergeTargetEvent(base, { ...base, state: 'disconnected', lastError: 'putus' });
    expect(next?.state).toBe('disconnected');
    expect(next?.lastError).toBe('putus');
    expect(mergeTargetEvent(base, { ...base, id: 'remote:OTHER' })).toBeNull();
  });

  it('param tidak valid diabaikan', () => {
    expect(mergeTargetEvent(base, null)).toBeNull();
    expect(mergeTargetEvent(base, 'x')).toBeNull();
    expect(mergeTargetEvent(base, {})).toBeNull();
  });
});

describe('describeRemoteAction', () => {
  it('merangkum aksi yang mengubah HP lain', () => {
    expect(
      describeRemoteAction('profile.apply', { profileName: 'Debloat', operations: [1, 2, 3] }),
    ).toBe('Terapkan "Debloat" (3 aksi)');
    expect(describeRemoteAction('junk.clean', { paths: ['a', 'b'] })).toBe('Hapus 2 item sampah');
    expect(describeRemoteAction('app.forceStop', { packageName: 'com.x' })).toBe('Hentikan paksa com.x');
    expect(describeRemoteAction('app.trimCaches', undefined)).toBe('Bersihkan cache semua aplikasi');
    expect(describeRemoteAction('display.applyTemp', { density: 440, revertSec: 15 })).toBe(
      'Ubah sementara DPI 440 (kembali otomatis dalam 15 dtk)',
    );
    expect(describeRemoteAction('display.reset', undefined)).toBe('Reset resolusi & DPI ke ukuran pabrik');
    expect(describeRemoteAction('foo.bar', {})).toBe('foo.bar');
  });
});
