import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Radar, ShieldAlert, Smartphone } from 'lucide-react';
import type { AdbLanService, BridgeStatusResult, RemoteTargetInfo, TargetListResult } from '@shared/rpc';
import { KodokApi } from '../bridge/transport';
import { targetDisplayName } from '../logic/target';
import { DmBadge, DmButton, DmCard, DmSectionHeader, cn } from './ui/Primitives';

const INPUT_CLS = 'rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs text-ink';

function parsePort(value: string): number | null {
  const n = Number(value.trim());
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : null;
}

const STEPS = [
  'Kedua HP di Wi-Fi atau hotspot yang sama.',
  'Di HP lain: Opsi Developer → Wireless debugging → Pair device with pairing code.',
  'Masukkan kode 6 digit di sini.',
];

interface RemoteModeCardProps {
  onSwitchTarget: (info: RemoteTargetInfo) => void;
  onActionSuccess: (msg: string) => void;
  onActionError: (msg: string) => void;
}

/** Mode lokal: kartu "Mode HP Lain" untuk memasangkan & menyambung HP lain. */
export const RemoteModeCard: React.FC<RemoteModeCardProps> = ({
  onSwitchTarget,
  onActionSuccess,
  onActionError,
}) => {
  const [list, setList] = useState<TargetListResult | null>(null);
  const [services, setServices] = useState<AdbLanService[] | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [host, setHost] = useState('');
  const [pairPort, setPairPort] = useState('');
  const [code, setCode] = useState('');
  const [needConnectPort, setNeedConnectPort] = useState(false);
  const [connectPort, setConnectPort] = useState('');
  const [showDirect, setShowDirect] = useState(false);
  const [directHost, setDirectHost] = useState('');
  const [directPort, setDirectPort] = useState('');
  const [working, setWorking] = useState(false);

  useEffect(() => {
    let alive = true;
    void KodokApi.targetList()
      .then((res) => {
        if (alive) setList(res);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setWorking(true);
    try {
      await fn();
    } catch (e) {
      onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  const connected = (info: RemoteTargetInfo) => {
    onSwitchTarget(info);
  };

  const discover = async () => {
    setDiscovering(true);
    try {
      const res = await KodokApi.targetDiscover(4000);
      const found = res.services
        .filter((s) => s.kind === 'pairing')
        .sort((a, b) => Number(a.isSelf) - Number(b.isSelf));
      setServices(found);
    } catch (e) {
      onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setDiscovering(false);
    }
  };

  const pickService = (s: AdbLanService) => {
    setHost(s.host);
    setPairPort(String(s.port));
    setNeedConnectPort(false);
  };

  const pairHost = host.trim();
  const pairPortNum = parsePort(pairPort);
  const cleanCode = code.replace(/\D/g, '');
  const canPair = pairHost !== '' && pairPortNum !== null && cleanCode.length === 6;
  const connectPortNum = parsePort(connectPort);

  const doPair = () =>
    run(async () => {
      const res = await KodokApi.targetPair({
        host: pairHost,
        pairPort: pairPortNum!,
        code: cleanCode,
      });
      if (res.target) {
        connected(res.target);
      } else if (res.needConnectPort) {
        setCode('');
        setNeedConnectPort(true);
        onActionSuccess('Pairing berhasil. Isi port koneksi untuk menyambung.');
      } else {
        onActionError('Pairing berhasil, tetapi HP lain belum tersambung. Coba sambung langsung.');
      }
    });

  const doConnect = (h: string, p: number) =>
    run(async () => {
      const res = await KodokApi.targetConnect({ host: h, port: p });
      connected(res.target);
    });

  const doReconnect = (serial: string) =>
    run(async () => {
      const res = await KodokApi.targetReconnect(serial);
      connected(res.target);
    });

  const doForget = (serial: string) =>
    run(async () => {
      setList(await KodokApi.targetForget(serial));
    });

  const doDisconnectActive = () =>
    run(async () => {
      await KodokApi.targetDisconnect();
      setList(await KodokApi.targetList());
    });

  const active = list?.active && list.active.state === 'connected' ? list.active : null;
  const known = (list?.known ?? []).filter((k) => k.serial !== active?.serial);

  return (
    <DmCard>
      <DmSectionHeader
        title="Mode HP Lain"
        subtitle="Kakas di HP ini mengendalikan HP lain lewat Wi-Fi. HP lain tidak perlu memasang Kakas."
      />

      {active && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warn/60 bg-warn-tint p-3 text-xs">
          <div className="min-w-0">
            <div className="font-bold text-warn-ink">Tersambung: {targetDisplayName(active)}</div>
            <div className="text-[11px] text-muted">
              {active.host}:{active.port}
            </div>
          </div>
          <div className="flex gap-1.5">
            <DmButton type="button" size="sm" variant="amber" onClick={() => connected(active)}>
              Kendalikan
            </DmButton>
            <DmButton
              type="button"
              size="sm"
              variant="ghost"
              disabled={working}
              onClick={() => void doDisconnectActive()}
            >
              Putuskan
            </DmButton>
          </div>
        </div>
      )}

      <ol className="mt-3 space-y-2.5 text-xs text-ink-2">
        {STEPS.map((text, i) => (
          <li key={text} className="flex items-start gap-2.5">
            <span className="font-dot flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] text-on-brand">
              {i + 1}
            </span>
            <span>{text}</span>
          </li>
        ))}
      </ol>

      <DmButton
        type="button"
        variant="secondary"
        className="mt-4 w-full"
        disabled={discovering || working}
        onClick={() => void discover()}
      >
        <Radar className={cn('h-4 w-4', discovering && 'animate-pulse')} />
        <span>{discovering ? 'Mencari...' : 'Cari HP di Wi-Fi'}</span>
      </DmButton>

      {services && (
        <div className="mt-2 space-y-1.5">
          {services.length === 0 && (
            <p className="rounded-2xl border border-dashed border-line-strong p-3 text-center text-xs text-muted">
              Belum ada HP yang menampilkan layar pairing. Buka &quot;Pair device with pairing code&quot;
              di HP lain, lalu cari lagi atau isi IP &amp; port manual.
            </p>
          )}
          {services.map((s) => (
            <button
              key={`${s.name}-${s.host}-${s.port}`}
              type="button"
              disabled={s.isSelf}
              onClick={() => pickService(s)}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-2xl border px-3 py-2 text-left text-xs transition',
                s.isSelf
                  ? 'border-line bg-sunken opacity-60'
                  : 'border-line bg-well hover:border-brand/50 hover:bg-brand-tint',
              )}
            >
              <span className="flex min-w-0 items-center gap-2">
                <Smartphone className="h-4 w-4 shrink-0 text-brand-ink" />
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-ink">
                    {s.host}:{s.port}
                  </span>
                  <span className="block truncate text-[11px] text-muted">{s.name}</span>
                </span>
              </span>
              {s.isSelf && <DmBadge tone="neutral">HP ini — pakai tab Koneksi</DmBadge>}
            </button>
          ))}
        </div>
      )}

      <div className="mt-3 grid grid-cols-3 gap-2">
        <input
          value={host}
          onChange={(e) => setHost(e.target.value)}
          placeholder="IP HP lain"
          inputMode="decimal"
          autoCapitalize="none"
          className={INPUT_CLS}
        />
        <input
          value={pairPort}
          onChange={(e) => setPairPort(e.target.value.replace(/\D/g, '').slice(0, 5))}
          placeholder="Port pairing"
          inputMode="numeric"
          className={INPUT_CLS}
        />
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="Kode 6 digit"
          inputMode="numeric"
          maxLength={6}
          className={INPUT_CLS}
        />
      </div>
      <DmButton
        type="button"
        variant="primary"
        className="mt-2 w-full"
        disabled={working || !canPair}
        onClick={() => void doPair()}
      >
        {working && !needConnectPort ? 'Memproses...' : 'Pasangkan & Sambungkan'}
      </DmButton>

      {needConnectPort && (
        <div className="mt-3 rounded-2xl border border-warn/60 bg-warn-tint p-3 text-xs">
          <label className="block text-[11px] font-bold text-warn-ink">
            Port koneksi (angka di layar Wireless debugging → IP address &amp; Port)
          </label>
          <div className="mt-2 flex gap-2">
            <input
              value={connectPort}
              onChange={(e) => setConnectPort(e.target.value.replace(/\D/g, '').slice(0, 5))}
              placeholder="Port koneksi"
              inputMode="numeric"
              className={cn(INPUT_CLS, 'min-w-0 flex-1')}
            />
            <DmButton
              type="button"
              size="sm"
              variant="primary"
              disabled={working || pairHost === '' || connectPortNum === null}
              onClick={() => void doConnect(pairHost, connectPortNum!)}
            >
              Sambungkan
            </DmButton>
          </div>
        </div>
      )}

      <div className="mt-3 overflow-hidden rounded-2xl border border-line">
        <button
          type="button"
          onClick={() => setShowDirect((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-bold text-muted hover:text-ink"
        >
          <span>Sudah pernah dipasangkan? Sambung langsung</span>
          {showDirect ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
        </button>
        {showDirect && (
          <div className="border-t border-line p-3">
            <div className="grid grid-cols-2 gap-2">
              <input
                value={directHost}
                onChange={(e) => setDirectHost(e.target.value)}
                placeholder="IP HP lain"
                inputMode="decimal"
                autoCapitalize="none"
                className={INPUT_CLS}
              />
              <input
                value={directPort}
                onChange={(e) => setDirectPort(e.target.value.replace(/\D/g, '').slice(0, 5))}
                placeholder="Port koneksi"
                inputMode="numeric"
                className={INPUT_CLS}
              />
            </div>
            <DmButton
              type="button"
              size="sm"
              variant="secondary"
              className="mt-2 w-full"
              disabled={working || directHost.trim() === '' || parsePort(directPort) === null}
              onClick={() => void doConnect(directHost.trim(), parsePort(directPort)!)}
            >
              Sambung
            </DmButton>
          </div>
        )}
      </div>

      {known.length > 0 && (
        <div className="mt-4">
          <div className="mb-1.5 text-xs font-bold text-ink">HP yang dikenal</div>
          <div className="space-y-1.5">
            {known.map((k) => (
              <div
                key={k.serial}
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-well px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-ink">
                    {targetDisplayName(k)}
                  </div>
                  <div className="truncate text-[11px] text-muted">
                    {k.lastHost}:{k.lastPort}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <DmButton
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={working}
                    onClick={() => void doReconnect(k.serial)}
                  >
                    Sambungkan
                  </DmButton>
                  <DmButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={working}
                    onClick={() => void doForget(k.serial)}
                  >
                    Lupakan
                  </DmButton>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </DmCard>
  );
};

interface RemoteConnectionViewProps {
  status: BridgeStatusResult | null;
  target: RemoteTargetInfo;
  busy: boolean;
  onRefresh: () => Promise<void>;
  onDisconnected: () => void;
  onActionError: (msg: string) => void;
}

/** Mode remote: status HP lain + tombol Putuskan (menggantikan UI pairing lokal). */
export const RemoteConnectionView: React.FC<RemoteConnectionViewProps> = ({
  status,
  target,
  busy,
  onRefresh,
  onDisconnected,
  onActionError,
}) => {
  const [working, setWorking] = useState(false);
  const lost = target.state === 'disconnected';
  const error = status?.lastError ?? target.lastError;

  const disconnect = async () => {
    setWorking(true);
    try {
      await KodokApi.targetDisconnect();
      onDisconnected();
    } catch (e) {
      onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  const refresh = async () => {
    setWorking(true);
    try {
      await onRefresh();
    } catch (e) {
      onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="space-y-4">
      <DmCard tone={lost ? 'red' : 'amber'}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-dot text-base text-ink">{targetDisplayName(target)}</h2>
              <DmBadge tone={lost ? 'red' : 'ok'}>{lost ? 'Terputus' : 'Tersambung'}</DmBadge>
            </div>
            <p className="mt-1 text-xs text-muted">
              HP lain · {target.host}:{target.port}
            </p>
          </div>
          <DmButton
            type="button"
            size="sm"
            variant="secondary"
            disabled={working || busy}
            onClick={() => void refresh()}
          >
            Cek ulang
          </DmButton>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-2xl border border-line bg-well p-2.5">
            <div className="text-[11px] text-muted">Android / SDK</div>
            <div className="mt-0.5 font-semibold text-ink">
              Android {target.release} (SDK {target.sdkInt})
            </div>
          </div>
          <div className="rounded-2xl border border-line bg-well p-2.5">
            <div className="text-[11px] text-muted">ROM / UI</div>
            <div className="mt-0.5 font-semibold text-ink">
              {status?.device.miuiVersionName ||
                (target.isMiuiOrHyperOs ? 'MIUI / HyperOS' : 'Standar / AOSP')}
            </div>
          </div>
          <div className="col-span-2 rounded-2xl border border-line bg-well p-2.5">
            <div className="text-[11px] text-muted">Serial</div>
            <code className="mt-0.5 block break-all text-xs font-bold text-ink">{target.serial}</code>
          </div>
        </div>

        {error && (
          <div className="mt-3 rounded-2xl border border-danger/40 bg-danger-tint p-3 text-xs text-danger-ink">
            {error}
          </div>
        )}

        <DmButton
          type="button"
          variant="danger"
          className="mt-3 w-full"
          disabled={working}
          onClick={() => void disconnect()}
        >
          Putuskan
        </DmButton>
      </DmCard>

      {(target.isMiuiOrHyperOs || status?.miuiSecurityBlocked) && (
        <DmCard tone={status?.miuiSecurityBlocked ? 'red' : 'amber'}>
          <div className="flex items-start gap-3 text-xs leading-relaxed text-ink-2">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warn-ink" />
            <p>
              Di HP lain (Xiaomi / POCO / Redmi), nyalakan juga{' '}
              <strong className="text-ink">USB debugging (Security settings)</strong> di Opsi Developer agar
              perubahan setelan dan pembekuan aplikasi tidak ditolak.
            </p>
          </div>
        </DmCard>
      )}
    </div>
  );
};
