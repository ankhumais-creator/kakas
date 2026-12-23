import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KodokApi,
  RPC_ERR_CANCELLED,
  RpcCallError,
  getRpcTarget,
  isSilentRpcError,
  setRemoteActionGuard,
  setRpcTarget,
  withRpcTarget,
} from '../../bridge/transport';

interface Call {
  method: string;
  params: Record<string, unknown> | undefined;
}
let calls: Call[] = [];

// Bridge native palsu: mencatat setiap permintaan lalu menjawab null.
beforeAll(() => {
  const bridge = {
    onmessage: null as ((e: { data: string }) => void) | null,
    postMessage(raw: string) {
      const req = JSON.parse(raw) as { id: string; method: string; params?: Record<string, unknown> };
      calls.push({ method: req.method, params: req.params });
      queueMicrotask(() =>
        bridge.onmessage?.({ data: JSON.stringify({ jsonrpc: '2.0', id: req.id, result: null }) }),
      );
    },
  };
  vi.stubGlobal('window', {
    KodokBridge: bridge,
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
  });
});

beforeEach(() => {
  calls = [];
  setRpcTarget('local');
  setRemoteActionGuard(null);
});

const REMOTE = 'remote:ABC123';

describe('target RPC: mode lokal', () => {
  it('tidak mengubah param sama sekali', async () => {
    await KodokApi.status();
    await KodokApi.applyProfile({ profileId: 'p', profileName: 'P', operations: [] });
    await KodokApi.forceStop('com.x');
    expect(calls[0]).toEqual({ method: 'bridge.status', params: undefined });
    expect(calls[1].params).toEqual({ profileId: 'p', profileName: 'P', operations: [] });
    expect(calls[2].params).toEqual({ packageName: 'com.x' });
    for (const c of calls) expect(c.params && 'target' in c.params).toBeFalsy();
  });

  it('getRpcTarget/setRpcTarget: awal lokal, kosong kembali ke lokal', () => {
    expect(getRpcTarget()).toBe('local');
    setRpcTarget(REMOTE);
    expect(getRpcTarget()).toBe(REMOTE);
    setRpcTarget('');
    expect(getRpcTarget()).toBe('local');
  });
});

describe('target RPC: mode HP lain', () => {
  it('menyisipkan target ke metode yang sadar-target', async () => {
    setRpcTarget(REMOTE);
    await KodokApi.status();
    await KodokApi.inventory();
    await KodokApi.diagnostics();
    await KodokApi.listSnapshots();
    await KodokApi.logcat(50, 'x');
    await KodokApi.installStagedItems({ stageIds: ['a'], grantAll: false, allowDowngrade: false });
    // Khusus-lokal di sisi native: tetap dikirim dengan target agar native yang menolak.
    await KodokApi.getAutopilot();
    await KodokApi.getFirewallStatus();
    await KodokApi.grantSecureSettings();

    expect(calls.map((c) => c.method)).toEqual([
      'bridge.status',
      'device.inventory',
      'diag.metrics',
      'snapshot.list',
      'dev.logcat',
      'installer.install',
      'autopilot.get',
      'firewall.status',
      'system.grantSecureSettings',
    ]);
    for (const c of calls) expect(c.params?.target).toBe(REMOTE);
    expect(calls[4].params).toEqual({ lines: 50, filter: 'x', target: REMOTE });
    expect(calls[5].params).toEqual({
      stageIds: ['a'],
      grantAll: false,
      allowDowngrade: false,
      target: REMOTE,
    });
  });

  it('tidak menyisipkan target ke adb., target., dan antrean installer', async () => {
    setRpcTarget(REMOTE);
    await KodokApi.startPairing();
    await KodokApi.reconnect();
    await KodokApi.targetList();
    await KodokApi.targetDiscover(3000);
    await KodokApi.targetPair({ host: '192.168.1.20', pairPort: 37123, code: '123456' });
    await KodokApi.targetDisconnect();
    await KodokApi.pickInstallFiles();
    await KodokApi.listInstallItems();
    await KodokApi.removeInstallItem('s1');

    expect(calls).toHaveLength(9);
    for (const c of calls) expect(c.params && 'target' in c.params).toBeFalsy();
    expect(calls[3].params).toEqual({ timeoutMs: 3000 });
    expect(calls[8].params).toEqual({ stageId: 's1' });
  });

  it('withRpcTarget tidak mengubah objek param asli', () => {
    const params = { packageName: 'com.x' };
    const out = withRpcTarget('app.forceStop', params, REMOTE);
    expect(out).toEqual({ packageName: 'com.x', target: REMOTE });
    expect(params).toEqual({ packageName: 'com.x' });
    expect(withRpcTarget('app.forceStop', params, 'local')).toBe(params);
    expect(withRpcTarget('bridge.status', undefined, REMOTE)).toEqual({ target: REMOTE });
    expect(withRpcTarget('bridge.status', undefined, 'local')).toBeUndefined();
  });
});

describe('konfirmasi aksi di HP lain', () => {
  const ops = { profileId: 'p', profileName: 'Debloat', operations: [] };

  it('meminta konfirmasi untuk aksi yang mengubah HP lain; setuju = jalan dengan target', async () => {
    setRpcTarget(REMOTE);
    const guard = vi.fn().mockResolvedValue(true);
    setRemoteActionGuard(guard);
    await KodokApi.applyProfile(ops);
    expect(guard).toHaveBeenCalledWith('profile.apply', ops);
    expect(calls).toHaveLength(1);
    expect(calls[0].params?.target).toBe(REMOTE);
  });

  it('batal = tidak ada panggilan ke native, error dibatalkan', async () => {
    setRpcTarget(REMOTE);
    setRemoteActionGuard(vi.fn().mockResolvedValue(false));
    for (const run of [
      () => KodokApi.applyProfile(ops),
      () => KodokApi.cleanJunk(['/sdcard/x']),
      () => KodokApi.forceStop('com.x'),
      () => KodokApi.trimCaches(),
      () => KodokApi.displayApplyTemp({ density: 440, revertSec: 15 }),
      () => KodokApi.displayReset(),
    ]) {
      const err = await run().catch((e: unknown) => e);
      expect(err).toBeInstanceOf(RpcCallError);
      expect((err as RpcCallError).code).toBe(RPC_ERR_CANCELLED);
    }
    expect(calls).toHaveLength(0);
  });

  it('isSilentRpcError hanya mengenali remote cancel (-32800)', () => {
    expect(isSilentRpcError(new RpcCallError('batal', RPC_ERR_CANCELLED))).toBe(true);
    expect(isSilentRpcError(new RpcCallError('other', -32000))).toBe(false);
    expect(isSilentRpcError(new Error('network'))).toBe(false);
  });

  it('aksi baca-saja, rollback, dan mode lokal tidak memicu konfirmasi', async () => {
    const guard = vi.fn().mockResolvedValue(false);
    setRemoteActionGuard(guard);

    setRpcTarget(REMOTE);
    await KodokApi.inventory();
    await KodokApi.rollbackProfile();
    setRpcTarget('local');
    await KodokApi.applyProfile(ops);

    expect(guard).not.toHaveBeenCalled();
    expect(calls).toHaveLength(3);
  });

  it('target berganti saat menunggu konfirmasi: aksi dibatalkan', async () => {
    setRpcTarget(REMOTE);
    setRemoteActionGuard(async () => {
      setRpcTarget('local');
      return true;
    });
    await expect(KodokApi.forceStop('com.x')).rejects.toMatchObject({ code: RPC_ERR_CANCELLED });
    expect(calls).toHaveLength(0);
  });
});
