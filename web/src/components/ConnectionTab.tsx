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
import { isAndroid17OrNewer } from '../logic/profileFeedback';
import { compareVersions, fetchLatest, formatAppVersion, type LatestRelease } from '../logic/updateCheck';
import { RemoteConnectionView, RemoteModeCard } from './RemoteModeCard';
import { DmBadge, DmButton, DmCard, DmSectionHeader, cn } from './ui/Primitives';
import { PisauKakas } from './ui/PisauKakas';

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
      onActionError('Papan klip tidak tersedia di browser ini.');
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
                    ? 'ADB lokal terhubung'
                    : isPairing
                      ? 'Mencari pairing ADB...'
                      : 'ADB belum terhubung'}
                </h2>
                {isConnected && (
                  <DmBadge tone="ok">
                    <span className="h-1.5 w-1.5 rounded-full bg-ok" />
                    Aktif
                  </DmBadge>
                )}
              </div>
              <p className="mt-1 text-xs text-muted">
                {isConnected && status?.host
                  ? `${status.host}${status.port ? `:${status.port}` : ' (TLS otomatis)'} · Tanpa root (UID 2000)`
                  : 'Aktifkan Debugging nirkabel untuk memberi kendali lokal ke Kakas.'}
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
            Cek ulang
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
            <div className="mb-1.5 text-[11px] font-bold text-muted">Log koneksi</div>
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
                    ? 'Diblokir keamanan HyperOS / MIUI'
                    : 'Panduan khusus Xiaomi / POCO / Redmi'}
                </p>
                <DmBadge tone="amber">Xiaomi / HyperOS</DmBadge>
              </div>
              <p className="mt-1.5 text-muted-2">
                Agar perintah ubah setting dan pembekuan aplikasi tidak ditolak sistem MIUI/HyperOS, pastikan di{' '}
                <span className="font-semibold text-warn-ink">Opsi Developer</span> kamu menyalakan:
              </p>
              <ul className="mt-1.5 list-inside list-disc space-y-1 text-ink">
                <li>Wireless debugging (Debugging nirkabel)</li>
                <li>USB debugging (Security settings) / Setelan keamanan</li>
              </ul>
            </div>
          </div>
        </DmCard>
      )}

      {isAndroid17OrNewer(status?.device) && (
        <DmCard tone="amber">
          <div className="flex items-start gap-3 text-xs leading-relaxed text-ink-2">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-warn-ink" />
            <div>
              <p className="font-dot text-sm text-ink">Info Android 17 (tanpa root)</p>
              <p className="mt-1 text-muted-2">
                Android 17 membatasi uninstall aplikasi partisi sistem tanpa root. Saat kamu memakai{' '}
                <strong className="text-ink">Uninstall</strong> pada aplikasi sistem, Kakas
                otomatis mengalihkannya ke <strong className="text-ink">Bekukan</strong> (
                <code>disable-user</code> / <code>suspend</code>) dan tetap bisa dipulihkan 1-klik.
              </p>
            </div>
          </div>
        </DmCard>
      )}

      {/* Identitas perangkat */}
      {status?.device && (
        <DmCard>
          <DmSectionHeader
            title="Identitas perangkat"
            right={<Smartphone className="h-4 w-4 text-brand-ink" />}
          />
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-2xl border border-line bg-well p-2.5">
              <div className="text-[11px] text-muted">Merek / Model</div>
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
                {status.device.miuiVersionName || (status.device.isMiuiOrHyperOs ? 'MIUI / HyperOS' : 'Standar / AOSP')}
              </div>
            </div>
            <div className="rounded-2xl border border-line bg-well p-2.5">
              <div className="text-[11px] text-muted">Sumber tampilan</div>
              <div className="mt-0.5 flex items-center gap-1.5 font-bold text-brand-ink">
                <Cpu className="h-3.5 w-3.5" />
                <span>{status.webSource === 'bundled' ? 'Offline (dalam APK)' : 'Jaringan lokal (LAN)'}</span>
              </div>
            </div>
            {status.keyFingerprint && (
              <div className="col-span-2 rounded-2xl border border-line bg-well p-2.5">
                <div className="text-[11px] text-muted">Kunci RSA ADB lokal</div>
                <code className="mt-0.5 block text-xs font-bold text-ink">
                  Kakas-{status.keyFingerprint}
                </code>
              </div>
            )}
            {formatAppVersion(status.appVersion, status.appVersionCode) && (
              <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-well p-2.5">
                <div>
                  <div className="text-[11px] text-muted">Versi aplikasi</div>
                  <div className="mt-0.5 font-mono text-xs font-bold text-ink">
                    Kakas {formatAppVersion(status.appVersion, status.appVersionCode)}
                  </div>
                </div>
                {latestPro?.version && status.appVersion && (
                  <DmBadge
                    tone={compareVersions(latestPro.version, status.appVersion) > 0 ? 'amber' : 'ok'}
                  >
                    {compareVersions(latestPro.version, status.appVersion) > 0
                      ? `Update v${latestPro.version}`
                      : 'Terbaru'}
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
          title="Pairing sekali saja, tanpa PC"
          subtitle="Pairing cukup 1× agar Kakas bisa menjalankan perintah ADB langsung di HP ini, tanpa PC dan tanpa root."
        />
        <ol className="mt-3 space-y-2.5 text-xs text-ink-2">
          <li className="flex items-start gap-2.5">
            <span className="font-dot flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] text-on-brand">
              1
            </span>
            <span>
              Tekan tombol <strong className="text-ink">Mulai Pairing</strong> supaya Kakas memantau port pairing &amp; memunculkan notifikasi input kode.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="font-dot flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] text-on-brand">
              2
            </span>
            <span>
              Buka <strong className="text-ink">Opsi Developer → Debugging nirkabel (Wireless debugging) → Pair device with pairing code</strong>.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <span className="font-dot flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand text-[11px] text-on-brand">
              3
            </span>
            <span>
              Tarik panel notifikasi, ketik <strong className="text-ink">6 digit kode</strong> langsung di notifikasi Kakas tanpa layar terbagi.
            </span>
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
                onActionSuccess('Layanan pairing aktif. Buka Debugging nirkabel lalu masukkan 6 digit kode di notifikasi.');
              })
            }
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>Mulai Pairing</span>
          </DmButton>

          <DmButton
            type="button"
            variant="secondary"
            disabled={working || busy}
            onClick={() =>
              void runAction(async () => {
                const res = await KodokApi.reconnect();
                onActionSuccess(`Terhubung ke ${res.host ?? '127.0.0.1'}${res.port ? `:${res.port}` : ''}`);
              })
            }
          >
            <RefreshCw className="h-4 w-4" />
            <span>Sambung ulang</span>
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
            <span>Opsi Developer</span>
          </DmButton>
        </div>

        {!isConnected && status?.pairingPort && (
          <div className="mt-4 rounded-2xl border border-ok/40 bg-ok-tint p-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-ok-ink">
                Pairing cepat: port pairing terdeteksi {status.pairingPort} (127.0.0.1)
              </span>
              <DmBadge tone="ok">Terdeteksi</DmBadge>
            </div>
            <p className="mt-1 text-[11px] text-muted-2">
              Cocok untuk layar terbagi atau jendela mengambang, tanpa perlu menarik notifikasi:
            </p>
            <div className="mt-2 flex gap-2">
              <input
                value={quickCode}
                onChange={(e) => setQuickCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6 digit kode"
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
                      onActionSuccess('Pairing & koneksi ADB lokal berhasil!');
                    } else {
                      onActionSuccess(
                        `Pairing berhasil! Jika belum tersambung otomatis, tekan Sambung ulang atau Sambung manual.${res.connectError ? ` (${res.connectError})` : ''}`,
                      );
                    }
                  })
                }
              >
                Pair sekarang
              </DmButton>
            </div>
          </div>
        )}

        <div className="mt-3 rounded-2xl border border-line bg-well p-3 text-[11px] leading-relaxed text-muted">
          <strong className="text-ink">Penting:</strong> Android otomatis mengganti port &amp; 6 digit kode tiap kali pop-up{' '}
          <em>Pair device with pairing code</em> ditutup. Jika reply notifikasi sering kedaluwarsa di HyperOS/MIUI, buka Pengaturan &amp; Kakas berdampingan lewat{' '}
          <strong className="text-brand-ink">layar terbagi / jendela mengambang</strong> agar pop-up tetap terbuka, lalu isi kotak Pairing cepat atau cara manual di bawah.
        </div>
      </DmCard>

      {/* Cara manual jika router memblokir mDNS */}
      <DmCard className="p-0">
        <button
          type="button"
          onClick={() => setShowManual((v) => !v)}
          className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-xs font-bold text-muted hover:text-ink"
        >
          <span>Cara manual (IP &amp; port) jika router memblokir mDNS</span>
          {showManual ? <ChevronUp className="h-4 w-4 shrink-0" /> : <ChevronDown className="h-4 w-4 shrink-0" />}
        </button>

        {showManual && (
          <div className="space-y-4 border-t border-line p-4 text-xs">
            <div>
              <div className="mb-2 text-xs font-bold text-ink">
                Pairing manual (6 digit)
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
                  placeholder="Port pairing"
                  inputMode="numeric"
                  className="rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs text-ink"
                />
                <input
                  value={pairCode}
                  onChange={(e) => setPairCode(e.target.value)}
                  placeholder="6 digit"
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
                      throw new Error('Port pairing harus angka 1–65535.');
                    }
                    const res = await KodokApi.pairManual({
                      host: pairHost.trim() || '127.0.0.1',
                      port: p,
                      code: pairCode.replace(/\D/g, ''),
                    });
                    if (res.connected) {
                      onActionSuccess('Pairing & koneksi ADB berhasil!');
                    } else {
                      onActionSuccess(
                        `Pairing manual berhasil! Tekan Sambung ulang atau Sambung manual jika belum terhubung.${res.connectError ? ` (${res.connectError})` : ''}`,
                      );
                    }
                  })
                }
              >
                Pairing manual
              </DmButton>
            </div>

            <div className="border-t border-line pt-3">
              <div className="mb-2 text-xs font-bold text-ink">
                Sambung manual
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
                  placeholder="Port Debugging nirkabel"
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
                      throw new Error('Port koneksi harus angka 1–65535.');
                    }
                    await KodokApi.connectManual({
                      host: connHost.trim() || '127.0.0.1',
                      port: p,
                    });
                    onActionSuccess('Koneksi manual berhasil!');
                  })
                }
              >
                Sambung manual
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
                Bagikan Kakas ke HP lain
              </h3>
              <p className="mt-1 text-muted">
                {latestPro?.arm64Url
                  ? `Kirim tautan unduhan Kakas v${latestPro.version} (ARM64) atau alamat web Kodok App ke HP lain.`
                  : 'Kirim alamat web Kodok App ke HP lain.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {latestPro?.arm64Url && (
                <DmButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void copyText(latestPro.arm64Url!, 'Tautan unduh Kakas disalin.')}
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin tautan APK</span>
                </DmButton>
              )}
              <DmButton
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => void copyText('https://kodokapp.com', 'URL web Kodok App disalin.')}
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Salin alamat web</span>
              </DmButton>
            </div>
          </div>
        </DmCard>
      )}

      <p className="text-center text-[11px] leading-relaxed text-muted">
        Kakas gratis dan kode sumbernya terbuka (GPL-3.0).{' '}
        <a
          href="https://kodokapp.com/kakas"
          target="_blank"
          rel="noopener noreferrer"
          className="font-bold text-brand-ink underline"
        >
          kodokapp.com/kakas
        </a>
      </p>
    </div>
  );
};
