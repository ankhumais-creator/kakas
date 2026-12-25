import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Wifi,
} from 'lucide-react';
import type { BridgeStatusResult, RemoteTargetInfo } from '@shared/rpc';
import { KodokApi, getKodokTransport } from '../bridge/transport';
import { compareVersions, fetchLatest, formatAppVersion, YANG_BARU_URL, type LatestRelease } from '../logic/updateCheck';
import { RemoteConnectionView, RemoteModeCard } from './RemoteModeCard';
import { DmBadge, DmButton, DmCard, DmSectionHeader, cn } from './ui/Primitives';
import { PisauKakas } from './ui/PisauKakas';
import { DmChip } from './ui/KartuPrimitives';
import { tautanSitus } from '../logic/tautanSitus';
import { type PilihanBahasa, pilihanBahasa, t } from '../logic/bahasa';

interface ConnectionTabProps {
  status: BridgeStatusResult | null;
  busy: boolean;
  latestRelease?: LatestRelease | null;
  onRefresh: () => Promise<void>;
  onActionSuccess: (msg: string) => void;
  onActionError: (msg: string) => void;
  /** Mode HP Lain: HP lain yang sedang dikendalikan (null = HP ini). */
  target: RemoteTargetInfo | null;
  onSwitchTarget: (info: RemoteTargetInfo) => void;
  onBackToLocal: () => void;
}

export const ConnectionTab: React.FC<ConnectionTabProps> = ({
  status,
  busy,
  latestRelease,
  onRefresh,
  onActionSuccess,
  onActionError,
  target,
  onSwitchTarget,
  onBackToLocal,
}) => {
  const [showManual, setShowManual] = useState(false);
  const [pairHost, setPairHost] = useState('127.0.0.1');
  const [pairPort, setPairPort] = useState('');
  const [pairCode, setPairCode] = useState('');
  const [quickCode, setQuickCode] = useState('');
  const [connHost, setConnHost] = useState('127.0.0.1');
  const [connPort, setConnPort] = useState('');
  const [working, setWorking] = useState(false);
  const [fetchedLatestPro, setFetchedLatestPro] = useState<LatestRelease | null>(null);
  const latestPro = latestRelease ?? fetchedLatestPro;

  const transport = getKodokTransport();
  const isConnected = status?.state === 'connected';
  const isPairing = status?.state === 'pairing' || status?.state === 'discovering';
  const isNativeApk = transport.kind === 'native';

  useEffect(() => {
    if (!isNativeApk || latestRelease !== undefined) return;
    let active = true;
    void fetchLatest().then((l) => {
      if (active) setFetchedLatestPro(l);
    });
    return () => {
      active = false;
    };
  }, [isNativeApk, latestRelease]);

  const copyText = async (value: string, successLabel: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onActionSuccess(successLabel);
    } catch {
      onActionError(t('Nggak bisa menyalin otomatis. Salin manual aja.', 'Couldn’t copy. Copy it manually.'));
    }
  };

  const pilihBahasa = async (pilihan: PilihanBahasa) => {
    try {
      const r = await KodokApi.setBahasa(pilihan);
      const u = new URL(location.href);
      u.searchParams.set('bahasa', r.bahasa);
      u.searchParams.set('pilihan', pilihan);
      location.replace(u.toString());
    } catch (e) {
      onActionError(e instanceof Error ? e.message : String(e));
    }
  };

  const runAction = async (fn: () => Promise<void>) => {
    setWorking(true);
    try {
      await fn();
      await onRefresh();
    } catch (e) {
      onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(false);
    }
  };

  if (target) {
    return (
      <RemoteConnectionView
        status={status}
        target={target}
        busy={busy}
        onRefresh={onRefresh}
        onDisconnected={onBackToLocal}
        onActionError={onActionError}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Kartu status koneksi */}
      <DmCard tone={isConnected ? 'ok' : isPairing ? 'amber' : 'default'}>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            {!isConnected && !isPairing ? (
              <PisauKakas className="h-16 w-16 shrink-0" />
            ) : (
              <div
                className={cn(
                  'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl',
                  isConnected ? 'bg-ok text-white' : 'bg-warn text-warn-ink',
                )}
              >
                {isConnected ? (
                  <Wifi className="h-5 w-5" />
                ) : (
                  <RefreshCw className="h-5 w-5 animate-spin" />
                )}
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-dot text-base text-ink">
                  {isConnected
                    ? t('ADB lokal terhubung', 'Local ADB connected')
                    : isPairing
                      ? t('Mencari pairing ADB...', 'Looking for ADB pairing...')
                      : t('ADB belum terhubung', 'ADB not connected')}
                </h2>
                {isConnected && (
                  <DmBadge tone="ok">
                    <span className="h-1.5 w-1.5 rounded-full bg-ok" />
                    {t('Aktif', 'Active')}
                  </DmBadge>
                )}
              </div>
              <p className="mt-1 text-xs text-muted">
                {isConnected && status?.host
                  ? t(`${status.host}${status.port ? `:${status.port}` : ' (TLS otomatis)'} · Tanpa root (UID 2000)`, `${status.host}${status.port ? `:${status.port}` : ' (auto TLS)'} · No root (UID 2000)`)
                  : t('Nyalakan Debugging nirkabel biar Kakas bisa jalan di HP ini.', 'Turn on Wireless debugging so Kakas can run on this phone.')}
              </p>
            </div>
          </div>

          <DmButton
            type="button"
            size="sm"
            variant="secondary"
            disabled={working || busy}
            onClick={() => void runAction(onRefresh)}
          >
            {t('Cek ulang', 'Check again')}
          </DmButton>
        </div>

        {status?.lastError && (
          <div className="mt-3 flex items-start gap-2 rounded-2xl border border-danger/40 bg-danger-tint p-3 text-xs text-danger-ink">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger-ink" />
            <span>{status.lastError}</span>
          </div>
        )}

        {!isConnected && status?.debugTrace && status.debugTrace.length > 0 && (
          <div className="mt-3 rounded-2xl border border-line bg-canvas p-3">
            <div className="mb-1.5 text-[11px] font-bold text-muted">{t('Log koneksi', 'Connection log')}</div>
            <div className="max-h-28 space-y-0.5 overflow-y-auto font-mono text-[11px] text-muted-2">
              {status.debugTrace.slice(-6).map((line, i) => (
                <div key={i} className="break-all">
                  {line}
                </div>
              ))}
            </div>
          </div>
        )}
      </DmCard>

      {/* Panduan MIUI / HyperOS / POCO */}
      {(status?.device.isMiuiOrHyperOs || status?.miuiSecurityBlocked) && (
        <DmCard tone={status.miuiSecurityBlocked ? 'red' : 'amber'}>
          <div className="flex items-start gap-3">
            <ShieldAlert
              className={cn(
                'mt-0.5 h-5 w-5 shrink-0',
                status.miuiSecurityBlocked ? 'text-danger-ink' : 'text-warn-ink',
              )}
            />
            <div className="text-xs leading-relaxed text-ink-2">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-dot text-sm text-ink">
                  {status.miuiSecurityBlocked
                    ? t('Diblokir keamanan HyperOS / MIUI', 'Blocked by HyperOS / MIUI security')
                    : t('Panduan khusus Xiaomi / POCO / Redmi', 'Tips for Xiaomi / POCO / Redmi')}
                </p>
                <DmBadge tone="amber">Xiaomi / HyperOS</DmBadge>
              </div>
              <p className="mt-1.5 text-muted-2">{t(<>
                Biar perintah nggak ditolak MIUI/HyperOS, nyalakan opsi ini di{' '} <span className="font-semibold text-warn-ink">Opsi developer</span>:
              </>, <>So MIUI/HyperOS doesn’t block commands, turn these on in{' '}
                <span className="font-bold text-ink">Developer options</span>:</>)}</p>
              <ul className="mt-1.5 list-inside list-disc space-y-1 text-ink">
                <li>{t('Proses debug nirkabel (Wireless debugging)', 'Wireless debugging')}</li>
                <li>{t('Debugging USB (setelan Keamanan) / USB debugging (Security settings)', 'USB debugging (Security settings)')}</li>
              </ul>
            </div>
          </div>
        </DmCard>
      )}

      {/* Identitas perangkat */}
      {status?.device && (
        <DmCard>
          <DmSectionHeader
            title={t('Info perangkat', 'Device info')}
            right={<Smartphone className="h-4 w-4 text-brand-ink" />}
          />
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-2xl border border-line bg-well p-2.5">
              <div className="text-[11px] text-muted">{t('Merek / Model', 'Brand / model')}</div>
              <div className="mt-0.5 font-semibold text-ink">
                {status.device.brand} {status.device.model}
              </div>
            </div>
            <div className="rounded-2xl border border-line bg-well p-2.5">
              <div className="text-[11px] text-muted">Android / SDK</div>
              <div className="mt-0.5 font-semibold text-ink">
                Android {status.device.release} (SDK {status.device.sdkInt})
              </div>
            </div>
            <div className="rounded-2xl border border-line bg-well p-2.5">
              <div className="text-[11px] text-muted">ROM / UI</div>
              <div className="mt-0.5 font-semibold text-ink">
                {status.device.miuiVersionName || (status.device.isMiuiOrHyperOs ? t('MIUI / HyperOS', 'MIUI / HyperOS') : t('Standar / AOSP', 'Stock / AOSP'))}
              </div>
            </div>
            <div className="rounded-2xl border border-line bg-well p-2.5">
              <div className="text-[11px] text-muted">{t('Sumber tampilan', 'Interface source')}</div>
              <div className="mt-0.5 flex items-center gap-1.5 font-bold text-brand-ink">
                <Cpu className="h-3.5 w-3.5" />
                <span>{status.webSource === 'bundled' ? t('Offline (dalam APK)', 'Offline (inside the APK)') : t('Jaringan lokal (LAN)', 'Local network (LAN)')}</span>
              </div>
            </div>
            {status.keyFingerprint && (
              <div className="col-span-2 rounded-2xl border border-line bg-well p-2.5">
                <div className="text-[11px] text-muted">{t('Kunci RSA ADB lokal', 'Local ADB RSA key')}</div>
                <code className="mt-0.5 block text-xs font-bold text-ink">
                  Kakas-{status.keyFingerprint}
                </code>
              </div>
            )}
            {formatAppVersion(status.appVersion, status.appVersionCode) && (
              <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-well p-2.5">
                <div>
                  <div className="text-[11px] text-muted">{t('Versi aplikasi', 'App version')}</div>
                  <div className="mt-0.5 font-mono text-xs font-bold text-ink">
                    Kakas {formatAppVersion(status.appVersion, status.appVersionCode)}
                  </div>
                  <a
                    href={YANG_BARU_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-block text-[11px] font-bold text-brand-ink underline"
                  >
                    {t('Yang baru di tiap versi', 'What’s new in each version')}
                  </a>
                </div>
                {latestPro?.version && status.appVersion && (
                  <DmBadge
                    tone={compareVersions(latestPro.version, status.appVersion) > 0 ? 'amber' : 'ok'}
                  >
                    {compareVersions(latestPro.version, status.appVersion) > 0
                      ? `Update v${latestPro.version}`
                      : t('Terbaru', 'Up to date')}
                  </DmBadge>
                )}
              </div>
            )}
          </div>
        </DmCard>
      )}

      {/* Panduan pairing 3 langkah */}
      <DmCard>
        <DmSectionHeader
          title={t('Pairing sekali aja, tanpa PC', 'Pair once, no PC')}
          subtitle={t('Pairing cukup 1× biar Kakas bisa jalankan perintah ADB langsung di HP ini. Tanpa PC dan tanpa root.', 'Pair once so Kakas can run ADB commands right on this phone. No PC, no root.')}
        />
        <ol className="mt-3 space-y-2.5 text-xs text-ink-2">
          <li className="flex items-start gap-2.5">
            <span className="font-dot flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] text-on-brand">
              1
            </span>
            <span>{t(<>
              Pencet <strong className="text-ink">Mulai Pairing</strong> biar Kakas pantau port pairing &amp; munculkan notifikasi buat isi kode.
            </>, <>Tap <strong className="text-ink">Start pairing</strong> so Kakas watches for the pairing port and shows a notification for the code.</>)}</span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="font-dot flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] text-on-brand">
              2
            </span>
            <span>{t(<>
              Buka <strong className="text-ink">Opsi developer → Proses debug nirkabel (Wireless debugging) → Sambungkan perangkat dengan kode penyambungan (Pair device with pairing code)</strong>.
            </>, <>Open <strong className="text-ink">Developer options → Wireless debugging → Pair device with pairing code</strong>.</>)}</span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="font-dot flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] text-on-brand">
              3
            </span>
            <span>{t(<>
              Tarik panel notifikasi, ketik <strong className="text-ink">kode 6 digit</strong> langsung di notifikasi Kakas tanpa layar terbagi.
            </>, <>Pull down the notification shade and type the <strong className="text-ink">6-digit code</strong> right into the Kakas notification. No split screen needed.</>)}</span>
          </li>
        </ol>

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <DmButton
            type="button"
            variant="primary"
            disabled={working || busy}
            onClick={() =>
              void runAction(async () => {
                await KodokApi.startPairing();
                onActionSuccess(t('Pairing siap. Buka Debugging nirkabel lalu isi kode 6 digit di notifikasi.', 'Ready to pair. Open Wireless debugging, then type the 6-digit code in the notification.'));
              })
            }
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{t('Mulai Pairing', 'Start pairing')}</span>
          </DmButton>

          <DmButton
            type="button"
            variant="secondary"
            disabled={working || busy}
            onClick={() =>
              void runAction(async () => {
                const res = await KodokApi.reconnect();
                onActionSuccess(t(`Terhubung ke ${res.host ?? '127.0.0.1'}${res.port ? `:${res.port}` : ''}`, `Connected to ${res.host ?? '127.0.0.1'}${res.port ? `:${res.port}` : ''}`));
              })
            }
          >
            <RefreshCw className="h-4 w-4" />
            <span>{t('Sambung ulang', 'Reconnect')}</span>
          </DmButton>

          <DmButton
            type="button"
            variant="ghost"
            disabled={working || busy}
            onClick={() =>
              void runAction(async () => {
                await KodokApi.openDevSettings();
              })
            }
          >
            <ExternalLink className="h-4 w-4" />
            <span>{t('Opsi developer', 'Developer options')}</span>
          </DmButton>
        </div>

        {!isConnected && status?.pairingPort && (
          <div className="mt-4 rounded-2xl border border-ok/40 bg-ok-tint p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-ok-ink">{t(<>
                Pairing cepat: port pairing {status.pairingPort} terdeteksi (127.0.0.1)
              </>, <>Quick pairing: pairing port {status.pairingPort} found (127.0.0.1)</>)}</span>
              <DmBadge tone="ok">{t('Terdeteksi', 'Found')}</DmBadge>
            </div>
            <p className="mt-1 text-[11px] text-muted-2">
              {t('Cocok buat layar terbagi atau jendela mengambang, nggak perlu tarik notifikasi:', 'Handy with split screen or a floating window. No need to pull down notifications:')}
            </p>
            <div className="mt-2 flex gap-2">
              <input
                value={quickCode}
                onChange={(e) => setQuickCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder={t('Kode 6 digit', '6-digit code')}
                inputMode="numeric"
                maxLength={6}
                className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-xs text-ink"
              />
              <DmButton
                type="button"
                size="sm"
                variant="primary"
                disabled={working || quickCode.replace(/\D/g, '').length !== 6}
                onClick={() =>
                  void runAction(async () => {
                    const clean = quickCode.replace(/\D/g, '');
                    const res = await KodokApi.pairManual({
                      host: '127.0.0.1',
                      port: status.pairingPort!,
                      code: clean,
                    });
                    setQuickCode('');
                    if (res.connected) {
                      onActionSuccess(t('Pairing & koneksi ADB lokal berhasil!', 'Paired and connected to local ADB'));
                    } else {
                      onActionSuccess(
                        t(`Pairing berhasil! Kalau belum nyambung otomatis, pencet Sambung ulang atau Sambung manual.${res.connectError ? ` (${res.connectError})` : ''}`, `Paired. If it doesn’t connect by itself, tap Reconnect or Connect manually.${res.connectError ? ` (${res.connectError})` : ''}`),
                      );
                    }
                  })
                }
              >
                {t('Pair sekarang', 'Pair now')}
              </DmButton>
            </div>
          </div>
        )}

        <div className="mt-3 rounded-2xl border border-line bg-well p-3 text-[11px] leading-relaxed text-muted">{t(<>
          <strong className="text-ink">Penting:</strong> Port &amp; kode 6 digit ganti tiap pop-up{' '} <em>Sambungkan perangkat dengan kode penyambungan</em> ditutup. Kalau balas dari notifikasi sering kedaluwarsa di HyperOS/MIUI, buka Pengaturan &amp; Kakas bareng lewat{' '} <strong className="text-brand-ink">layar terbagi / jendela mengambang</strong> biar pop-up nggak ketutup. Setelah itu, pakai Pairing cepat atau cara manual di bawah.
        </>, <><strong className="text-ink">Heads up:</strong> The port and 6-digit code change every time the{' '}
          <em>Pair device with pairing code</em> popup closes. If replying from the notification keeps timing out on
          HyperOS/MIUI, open Settings and Kakas side by side in{' '}
          <strong className="text-brand-ink">split screen or a floating window</strong> so the popup stays open.
          Then use Quick pairing or enter it manually below.</>)}</div>
      </DmCard>

      {/* Cara manual jika router memblokir mDNS */}
      <DmCard className="p-0">
        <button
          type="button"
          onClick={() => setShowManual((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-xs font-bold text-muted hover:text-ink"
        >
          <span>{t('Cara manual (IP & port) kalau router blokir mDNS', 'Manual setup (IP and port) if your router blocks mDNS')}</span>
          {showManual ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
        </button>

        {showManual && (
          <div className="space-y-4 border-t border-line p-4 text-xs">
            <div>
              <div className="mb-2 text-xs font-bold text-ink">
                {t('Pairing manual (6 digit)', 'Manual pairing (6 digits)')}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={pairHost}
                  onChange={(e) => setPairHost(e.target.value)}
                  placeholder="127.0.0.1"
                  className="rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs text-ink"
                />
                <input
                  value={pairPort}
                  onChange={(e) => setPairPort(e.target.value)}
                  placeholder={t('Port pairing', 'Pairing port')}
                  inputMode="numeric"
                  className="rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs text-ink"
                />
                <input
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value)}
                  placeholder={t('6 digit', '6 digits')}
                  inputMode="numeric"
                  className="rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs text-ink"
                />
              </div>
              <DmButton
                type="button"
                size="sm"
                variant="secondary"
                className="mt-2 w-full"
                disabled={working || !pairPort || pairCode.replace(/\D/g, '').length !== 6}
                onClick={() =>
                  void runAction(async () => {
                    const p = Number(pairPort.trim());
                    if (!Number.isInteger(p) || p < 1 || p > 65535) {
                      throw new Error(t('Port pairing harus angka 1–65535.', 'The pairing port must be a number from 1 to 65535.'));
                    }
                    const res = await KodokApi.pairManual({
                      host: pairHost.trim() || '127.0.0.1',
                      port: p,
                      code: pairCode.replace(/\D/g, ''),
                    });
                    if (res.connected) {
                      onActionSuccess(t('Pairing & koneksi ADB berhasil!', 'Paired and connected to ADB'));
                    } else {
                      onActionSuccess(
                        t(`Pairing manual berhasil! Pencet Sambung ulang atau Sambung manual kalau belum nyambung.${res.connectError ? ` (${res.connectError})` : ''}`, `Paired manually. Tap Reconnect or Connect manually if it isn’t connected yet.${res.connectError ? ` (${res.connectError})` : ''}`),
                      );
                    }
                  })
                }
              >
                {t('Pairing manual', 'Pair manually')}
              </DmButton>
            </div>

            <div className="border-t border-line pt-3">
              <div className="mb-2 text-xs font-bold text-ink">
                {t('Sambung manual', 'Connect manually')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={connHost}
                  onChange={(e) => setConnHost(e.target.value)}
                  placeholder="127.0.0.1"
                  className="rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs text-ink"
                />
                <input
                  value={connPort}
                  onChange={(e) => setConnPort(e.target.value)}
                  placeholder={t('Port Debugging nirkabel', 'Wireless debugging port')}
                  inputMode="numeric"
                  className="rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs text-ink"
                />
              </div>
              <DmButton
                type="button"
                size="sm"
                variant="secondary"
                className="mt-2 w-full"
                disabled={working || !connPort}
                onClick={() =>
                  void runAction(async () => {
                    const p = Number(connPort.trim());
                    if (!Number.isInteger(p) || p < 1 || p > 65535) {
                      throw new Error(t('Port koneksi harus angka 1–65535.', 'The connection port must be a number from 1 to 65535.'));
                    }
                    await KodokApi.connectManual({
                      host: connHost.trim() || '127.0.0.1',
                      port: p,
                    });
                    onActionSuccess(t('Koneksi manual berhasil!', 'Connected manually'));
                  })
                }
              >
                {t('Sambung manual', 'Connect manually')}
              </DmButton>
            </div>
          </div>
        )}
      </DmCard>

      {/* Mode HP Lain: kendalikan HP lain lewat Wi-Fi */}
      <RemoteModeCard
        onSwitchTarget={onSwitchTarget}
        onActionSuccess={onActionSuccess}
        onActionError={onActionError}
      />

      {/* Bagikan tautan unduhan (hanya di dalam APK) */}
      {isNativeApk && (
        <DmCard>
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-xs">
              <h3 className="font-dot text-sm text-ink">
                {t('Bagikan Kakas ke HP lain', 'Share Kakas with another phone')}
              </h3>
              <p className="mt-1 text-muted">
                {latestPro?.arm64Url
                  ? t(`Kirim tautan unduhan Kakas v${latestPro.version} (ARM64) atau alamat web Kodok App ke HP lain.`, `Send the Kakas v${latestPro.version} (ARM64) download link or the Kodok App web address to another phone.`)
                  : t('Kirim alamat web Kodok App ke HP lain.', 'Send the Kodok App web address to another phone.')}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {latestPro?.arm64Url && (
                <DmButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void copyText(latestPro.arm64Url!, t('Tautan unduhan Kakas disalin.', 'Kakas download link copied.'))}
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>{t('Salin tautan APK', 'Copy APK link')}</span>
                </DmButton>
              )}
              <DmButton
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void copyText(tautanSitus('https://kodokapp.com'), t('Alamat web Kodok App disalin.', 'Kodok App web address copied.'))}
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{t('Salin alamat web', 'Copy web address')}</span>
              </DmButton>
            </div>
          </div>
        </DmCard>
      )}

      <DmCard>
        <DmSectionHeader title={t('Bahasa', 'Language')} />
        <div className="mt-3 flex flex-wrap gap-2">
          {(
            [
              ['auto', t('Otomatis', 'Automatic')],
              ['id', 'Indonesia'],
              ['en', 'English'],
            ] as const
          ).map(([nilai, label]) => (
            <DmChip key={nilai} active={pilihanBahasa() === nilai} onClick={() => void pilihBahasa(nilai)}>
              {label}
            </DmChip>
          ))}
        </div>
      </DmCard>

      <p className="text-center text-[11px] leading-relaxed text-muted">
        {t('Kakas gratis dan open source (GPL-3.0).', 'Kakas is free and open source (GPL-3.0).')}{' '}
        <a
          href={tautanSitus('https://kodokapp.com/kakas')}
          target="_blank"
          rel="noopener noreferrer"
          className="font-bold text-brand-ink underline"
        >
          {t('kodokapp.com/kakas', 'kodokapp.com/en/kakas')}
        </a>
      </p>
    </div>
  );
};
