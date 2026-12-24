import React, { useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileCode2,
  FileDown,
  FolderOutput,
  HardDrive,
  Info,
  Monitor,
  Package,
  PowerOff,
  Search,
  Share2,
  Shield,
  Sparkles,
  Trash,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AppPackageInfo,
  BridgeStatusResult,
  DeviceInventoryResult,
  JunkScanResult,
  LogcatResult,
  PrivacyAuditResult,
  StayOnMode,
} from '@shared/rpc';
import { KodokApi, getRpcTarget, isSilentRpcError } from '../bridge/transport';
import { formatProfileApplyFeedback } from '../logic/profileFeedback';
import { type BloatwareCatalogItem, matchInstalledBloatware } from '../logic/optimizer';
import {
  buildOperationsFromPreset,
  createPresetBundle,
  parsePresetBundle,
} from '../logic/presets';
import {
  DmBadge,
  DmBottomSheet,
  DmButton,
  DmCard,
  DmSectionHeader,
  cn,
} from './ui/Primitives';
import { TAUTAN_DUKUNG, TEKS_DONASI, tautanSaran } from '../logic/donasi';
import { PisauKakas } from './ui/PisauKakas';
import { AppIcon } from './AppIcon';
import { ConfirmAppsSheet } from './ConfirmAppsSheet';

interface ToolsTabProps {
  status: BridgeStatusResult | null;
  inventory: DeviceInventoryResult | null;
  onApplied: () => Promise<void>;
  onActionSuccess: (msg: string) => void;
  onActionError: (msg: string) => void;
  onInspectApp?: (app: AppPackageInfo, meta?: BloatwareCatalogItem) => void;
  /** Buka picker file Installer APK. Kartu tidak dirender kalau tidak diberikan. */
  onPickInstallFiles?: () => void;
}

type ToolSubTab = 'junk' | 'privacy' | 'apps' | 'presets' | 'kiosk_log';

function formatBytesMb(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatKb(kb: number): string {
  if (kb >= 1024 * 1024) return `${(kb / (1024 * 1024)).toFixed(2)} GB`;
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MB`;
  return `${kb} KB`;
}

const INFO_BADGE = 'border-info/50 bg-info-tint text-info-ink';

const OP_LABELS: Record<string, string> = {
  CAMERA: 'Kamera',
  RECORD_AUDIO: 'Mikrofon',
  FINE_LOCATION: 'Lokasi GPS',
  READ_CLIPBOARD: 'Clipboard',
};

export const ToolsTab: React.FC<ToolsTabProps> = ({
  status,
  inventory,
  onApplied,
  onActionSuccess,
  onActionError,
  onInspectApp,
  onPickInstallFiles,
}) => {
  const [sub, setSub] = useState<ToolSubTab>('junk');
  const [busy, setBusy] = useState(false);

  // Junk Hunter
  const [junkReport, setJunkReport] = useState<JunkScanResult | null>(null);
  const [selectedJunk, setSelectedJunk] = useState<Set<string>>(new Set());
  const [confirmCleanJunk, setConfirmCleanJunk] = useState(false);

  // Privacy Auditor
  const [privacyReport, setPrivacyReport] = useState<PrivacyAuditResult | null>(null);
  const [privacyQuery, setPrivacyQuery] = useState('');

  // App Manager & Extractor
  const [appQuery, setAppQuery] = useState('');
  const [appFilter, setAppFilter] = useState<'user' | 'system' | 'all'>('user');
  const [extractResult, setExtractResult] = useState<string | null>(null);
  const [confirmUninstallApp, setConfirmUninstallApp] = useState<AppPackageInfo | null>(null);

  // Presets Export/Import
  const [presetName, setPresetName] = useState('Preset Harian');
  const [exportedJson, setExportedJson] = useState('');
  const [importJson, setImportJson] = useState('');

  // Logcat
  const [logFilter, setLogFilter] = useState('Kodok');
  const [logLines, setLogLines] = useState(100);
  const [logResult, setLogResult] = useState<LogcatResult | null>(null);

  const packages = inventory?.packages ?? [];
  const isNativeOrConnected = status?.state === 'connected';
  const isPreviewOnly = status?.device.brand === 'Preview Browser' && !isNativeOrConnected;
  const disconnectedNative = !isPreviewOnly && !isNativeOrConnected;

  const filteredApps = useMemo(() => {
    const q = appQuery.trim().toLowerCase();
    return packages
      .filter((p) => !p.isUninstalled)
      .filter((p) => {
        if (q) {
          return p.label.toLowerCase().includes(q) || p.packageName.toLowerCase().includes(q);
        }
        if (appFilter === 'user') return !p.isSystem || p.packageName === 'id.kodok.bridge';
        if (appFilter === 'system') return p.isSystem;
        return true;
      })
      .sort((a, b) => {
        if (a.isSystem !== b.isSystem) return a.isSystem ? 1 : -1;
        return a.label.localeCompare(b.label);
      })
      .slice(0, 80);
  }, [packages, appQuery, appFilter]);

  const pkgByName = useMemo(() => new Map(packages.map((p) => [p.packageName, p])), [packages]);

  const filteredPrivacy = useMemo(() => {
    const entries = privacyReport?.entries ?? [];
    const q = privacyQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) => e.label.toLowerCase().includes(q) || e.packageName.toLowerCase().includes(q),
    );
  }, [privacyReport, privacyQuery]);

  const toggleJunk = (path: string) => {
    setSelectedJunk((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const handleScanJunk = async () => {
    setBusy(true);
    try {
      const res = await KodokApi.scanJunk();
      setJunkReport(res);
      setSelectedJunk(new Set(res.items.map((i) => i.path)));
    } catch (e) {
      onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleCleanSelectedJunk = async () => {
    setConfirmCleanJunk(false);
    const paths = Array.from(selectedJunk);
    if (paths.length === 0) return;
    const startTarget = getRpcTarget();
    setBusy(true);
    try {
      const res = await KodokApi.cleanJunk(paths);
      onActionSuccess(
        `${res.deletedPaths.length} item dibersihkan (${formatKb(res.freedKb)}).${ res.failedPaths.length > 0 ? ` ${res.failedPaths.length} item dilewati.` : '' }`,
      );
      if (getRpcTarget() !== startTarget) return;
      const refreshed = await KodokApi.scanJunk();
      if (getRpcTarget() !== startTarget) return;
      setJunkReport(refreshed);
      setSelectedJunk(new Set(refreshed.items.map((i) => i.path)));
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleTrimCaches = async () => {
    const startTarget = getRpcTarget();
    setBusy(true);
    try {
      const trimRes = await KodokApi.trimCaches();
      if (!trimRes.trimmed) {
        onActionError(trimRes.output || 'Cache-nya gagal dibersihkan. Coba lagi.');
        return;
      }
      if (typeof trimRes.freedBytes === 'number') {
        const hasBigRemaining =
          typeof trimRes.remainingBytes === 'number' &&
          trimRes.remainingBytes > 50 * 1024 * 1024;
        onActionSuccess(
          hasBigRemaining
            ? `Cache dipangkas: ${formatBytesMb(trimRes.freedBytes)} bebas. Sisa ${formatBytesMb(trimRes.remainingBytes!)} ditahan sistem/code_cache. Pencet aplikasi di bawah buat Hapus cache di Pengaturan.`
            : `Cache aplikasi dibersihkan: ${formatBytesMb(trimRes.freedBytes)} dibebaskan.`,
        );
      } else {
        onActionSuccess('Cache internal aplikasi disapu bersih (pm trim-caches).');
      }
      if (junkReport && getRpcTarget() === startTarget) {
        const refreshed = await KodokApi.scanJunk();
        if (getRpcTarget() === startTarget) setJunkReport(refreshed);
      }
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleOpenAppDetails = async (pkg: string, label: string) => {
    try {
      await KodokApi.openAppDetails(pkg);
      onActionSuccess(
        getRpcTarget() !== 'local'
          ? `Info Aplikasi ${label} dibuka di HP lain. Pilih Penyimpanan → Hapus cache di sana.`
          : `Info Aplikasi ${label} dibuka. Pilih Penyimpanan → Hapus cache biar bersih tuntas.`,
      );
    } catch (e) {
      onActionError(e instanceof Error ? e.message : String(e));
    }
  };

  const handleAuditPrivacy = async () => {
    setBusy(true);
    try {
      const res = await KodokApi.auditPrivacy();
      setPrivacyReport(res);
    } catch (e) {
      onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleRevokePrivacyOp = async (pkg: string, label: string, op: string) => {
    const startTarget = getRpcTarget();
    setBusy(true);
    try {
      const res = await KodokApi.applyProfile({
        profileId: 'privacy_revoke',
        profileName: `Cabut ${OP_LABELS[op] ?? op}: ${label}`,
        operations: [{ type: 'set_appops', packageName: pkg, op, mode: 'ignore' }],
      });
      if (res.miuiSecurityBlocked) {
        onActionError('HyperOS memblokir perubahan izin. Aktifkan "USB debugging (Security settings)".');
        return;
      }
      if (res.failedCount > 0) {
        onActionError(res.results[0]?.error || `Gagal cabut izin ${op} dari ${label}. Coba lagi.`);
        return;
      }
      onActionSuccess(`Izin ${OP_LABELS[op] ?? op} untuk ${label} dicabut (Snapshot tersimpan).`);
      if (getRpcTarget() !== startTarget) return;
      const refreshed = await KodokApi.auditPrivacy();
      if (getRpcTarget() !== startTarget) return;
      setPrivacyReport(refreshed);
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleExtractApk = async (app: AppPackageInfo) => {
    setBusy(true);
    try {
      const res = await KodokApi.extractApk(app.packageName);
      setExtractResult(`${res.packageName} → ${res.outputDir} (${res.files.join(', ')})`);
      onActionSuccess(
        res.onRemote ? 'APK disimpan di HP lain (folder Download)' : `APK diekstrak ke ${res.outputDir}`,
      );
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleForceStop = async (app: AppPackageInfo) => {
    setBusy(true);
    try {
      const direct = await KodokApi.forceStop(app.packageName);
      if (direct.miuiSecurityBlocked) {
        onActionError(
          `HyperOS memblokir Force Stop ${app.label}. Aktifkan "USB debugging (Security settings)".`,
        );
        return;
      }
      if (!direct.stopped) {
        onActionError(direct.output || `Gagal menghentikan paksa ${app.label}. Coba lagi.`);
        return;
      }
      onActionSuccess(`${app.label} dihentikan paksa.`);
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleUninstallApp = async (app: AppPackageInfo) => {
    setConfirmUninstallApp(null);
    const startTarget = getRpcTarget();
    setBusy(true);
    try {
      const res = await KodokApi.applyProfile({
        profileId: 'app_uninstall',
        profileName: `Uninstall ${app.label}`,
        operations: [{ type: 'uninstall_package', packageName: app.packageName }],
      });
      if (getRpcTarget() !== startTarget) return;
      await onApplied();
      const fb = formatProfileApplyFeedback(
        `Uninstall ${app.label}`,
        res,
        `${app.label} dihapus buat User 0 (bisa dipulihkan lewat tab Snapshot atau Pulihkan).`,
      );
      if (fb.kind === 'err') onActionError(fb.text);
      else onActionSuccess(fb.text);
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleExportPreset = () => {
    const frozenCatalog = matchInstalledBloatware(packages)
      .filter((b) => !b.isEnabled)
      .map((b) => b.packageName);
    const bundle = createPresetBundle({
      name: presetName,
      status,
      inventory,
      debloatPackages: frozenCatalog,
    });
    const text = JSON.stringify(bundle, null, 2);
    setExportedJson(text);
    void navigator.clipboard?.writeText(text).catch(() => {});
    onActionSuccess('Preset JSON dibuat & disalin (kalau clipboard didukung).');
  };

  const handleDownloadPreset = () => {
    if (!exportedJson) return;
    const blob = new Blob([exportedJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${presetName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'kakas-preset'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleApplyImport = async () => {
    const startTarget = getRpcTarget();
    setBusy(true);
    try {
      const bundle = parsePresetBundle(importJson);
      const ops = buildOperationsFromPreset(bundle, packages);
      if (ops.length === 0) {
        onActionError('Nggak ada aksi yang cocok sama paket terpasang di perangkat target.');
        return;
      }
      const res = await KodokApi.applyProfile({
        profileId: 'imported_preset',
        profileName: `Preset: ${bundle.name}`,
        operations: ops,
      });
      if (getRpcTarget() !== startTarget) return;
      await onApplied();
      onActionSuccess(`Preset "${bundle.name}" diterapkan (${res.appliedCount} sukses, ${res.failedCount} gagal).`);
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleStayOn = async (mode: StayOnMode) => {
    setBusy(true);
    try {
      await KodokApi.applyProfile({
        profileId: 'kiosk_stayon',
        profileName: `Kiosk Stay-On (${mode})`,
        operations: [{ type: 'set_stay_on', mode }],
      });
      onActionSuccess(`Mode layar tetap menyala diatur ke "${mode}".`);
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const handleFetchLogcat = async () => {
    setBusy(true);
    try {
      const res = await KodokApi.logcat(logLines, logFilter);
      setLogResult(res);
    } catch (e) {
      onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {onPickInstallFiles && (
        <DmCard tone="lime" className="space-y-3">
          <DmSectionHeader
            title="Pasang APK / APKS / XAPK"
            subtitle="Pasang lewat ADB Kakas: tanpa peringatan &apos;sumber tidak dikenal&apos;. Dukung paket split & OBB, izin otomatis. Bisa pasang aplikasi lama yang diblokir Android 14+."
            right={
              <DmButton type="button" size="sm" variant="primary" onClick={onPickInstallFiles}>
                <FileDown className="h-3.5 w-3.5" />
                Pilih file
              </DmButton>
            }
          />
          <div className="flex flex-wrap gap-1.5">
            <DmBadge tone="neutral">APK · APKS · XAPK · APKM</DmBadge>
          </div>
        </DmCard>
      )}

      <div className="flex gap-1.5 overflow-x-auto rounded-2xl border border-line bg-surface p-1.5 shadow-[0_6px_20px_rgba(20,66,84,0.08)]">
        {[
          { id: 'junk' as const, label: 'Sampah', icon: Sparkles },
          { id: 'privacy' as const, label: 'Privasi', icon: Shield },
          { id: 'apps' as const, label: 'APK & aplikasi', icon: FolderOutput },
          { id: 'presets' as const, label: 'Preset', icon: Share2 },
          { id: 'kiosk_log' as const, label: 'Kiosk & log', icon: FileCode2 },
        ].map((item) => {
          const Icon = item.icon;
          const active = sub === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSub(item.id)}
              className={cn(
                'flex shrink-0 items-center justify-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-bold transition active:scale-[0.98]',
                active
                  ? 'border-brand bg-brand text-on-brand'
                  : 'border-transparent text-muted hover:bg-well hover:text-ink',
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. Pemburu sampah sistem */}
      {sub === 'junk' && (
        <div className="space-y-4">
          <DmCard className="space-y-3">
            <DmSectionHeader
              title="Pemburu sampah sistem"
              subtitle="Sapu cache pangkas cache internal lewat pm trim-caches. Pakai Hapus terpilih buat buang file sementara, thumbnail, cache eksternal Android/data, & folder sisa."
              right={
                <DmButton
                  type="button"
                  size="sm"
                  variant="primary"
                  disabled={busy || disconnectedNative}
                  onClick={() => void handleScanJunk()}
                >
                  Pindai sampah
                </DmButton>
              }
            />
            <div className="flex flex-wrap gap-1.5">
              <DmBadge tone="neutral" className={INFO_BADGE}>
                Universal, Android 11+
              </DmBadge>
              <DmBadge tone="amber">Item OEM diberi label</DmBadge>
            </div>

            {junkReport && (
              <div className="space-y-3 pt-1">
                <div className="rounded-2xl border border-line bg-well p-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex items-center gap-2 text-xs">
                      <HardDrive className="h-4 w-4 text-brand-ink" />
                      <div>
                        <span className="text-muted">Total cache internal: </span>
                        <strong className="text-ink">
                          {formatBytesMb(junkReport.totalAppCacheBytes)}
                        </strong>
                      </div>
                    </div>
                    <DmButton
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={busy || disconnectedNative}
                      onClick={() => void handleTrimCaches()}
                    >
                      <Trash className="h-3.5 w-3.5" />
                      <span>Sapu cache</span>
                    </DmButton>
                  </div>
                  {junkReport.cacheSource === 'diskstats' && (
                    <p className="mt-1.5 text-[11px] text-muted">
                      Angka dari catatan harian Android, bisa belum berubah setelah dibersihkan.
                    </p>
                  )}

                  {junkReport.topAppCaches.length > 0 && (
                    <div className="mt-2.5 space-y-1.5">
                      <div className="flex flex-wrap gap-1.5">
                        {junkReport.topAppCaches.slice(0, 8).map((c) => (
                          <button
                            key={c.packageName}
                            type="button"
                            disabled={busy || disconnectedNative}
                            title={`Buka Info Aplikasi ${c.label} buat Hapus Cache tuntas`}
                            onClick={() => void handleOpenAppDetails(c.packageName, c.label)}
                            className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2.5 py-1 text-[11px] text-ink-2 transition hover:border-brand/60 hover:text-ink disabled:opacity-50"
                          >
                            <span>
                              {c.label}:{' '}
                              <strong className="text-brand-ink">{formatBytesMb(c.cacheBytes)}</strong>
                            </span>
                            <ExternalLink className="h-3 w-3 text-muted" />
                          </button>
                        ))}
                      </div>
                      <p className="text-[11px] text-muted">
                        Pencet aplikasi di atas buat buka Info Aplikasi (Penyimpanan → Hapus cache) kalau sistem nahan cache/code_cache.
                      </p>
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-ink">
                      Terdeteksi: {junkReport.items.length} item ({formatKb(junkReport.totalJunkKb)})
                    </span>
                    {junkReport.items.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedJunk(
                            selectedJunk.size === junkReport.items.length
                              ? new Set()
                              : new Set(junkReport.items.map((i) => i.path)),
                          )
                        }
                        className="text-xs font-bold text-brand-ink hover:underline"
                      >
                        {selectedJunk.size === junkReport.items.length ? 'Kosongkan' : 'Pilih semua'}
                      </button>
                    )}
                  </div>

                  {junkReport.items.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong py-6 text-center text-xs text-muted">
                      <PisauKakas className="h-16 w-16" />
                      <span>Nggak ada folder sampah tersembunyi yang ketemu.</span>
                    </div>
                  ) : (
                    <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                      {junkReport.items.map((item) => {
                        const checked = selectedJunk.has(item.path);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => toggleJunk(item.path)}
                            className={cn(
                              'flex w-full items-start justify-between gap-3 rounded-xl border p-3 text-left text-xs transition',
                              checked
                                ? 'border-danger/55 bg-danger-tint'
                                : 'border-line bg-well hover:border-line-strong',
                            )}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-ink">{item.label}</span>
                                <DmBadge
                                  tone={item.scope === 'xiaomi_hyperos' ? 'amber' : 'neutral'}
                                  className={item.scope === 'xiaomi_hyperos' ? undefined : INFO_BADGE}
                                >
                                  {item.scope === 'xiaomi_hyperos'
                                    ? 'Khusus Xiaomi / HyperOS'
                                    : 'Universal'}
                                </DmBadge>
                              </div>
                              <code className="mt-0.5 block truncate text-[11px] text-muted">
                                {item.path}
                              </code>
                              <p className="mt-1 text-[11px] text-muted-2">{item.description}</p>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className="font-bold text-warn-ink">
                                {formatKb(item.sizeKb)}
                              </div>
                              <div
                                className={cn(
                                  'mt-1 text-[11px] font-semibold',
                                  checked ? 'text-danger-ink' : 'text-muted',
                                )}
                              >
                                {checked ? 'Dipilih' : 'Dilewati'}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {junkReport.items.length > 0 && (
                    <DmButton
                      type="button"
                      variant="danger"
                      className="w-full"
                      disabled={busy || disconnectedNative || selectedJunk.size === 0}
                      onClick={() => setConfirmCleanJunk(true)}
                    >
                      Hapus terpilih ({selectedJunk.size} item)
                    </DmButton>
                  )}
                </div>
              </div>
            )}
          </DmCard>

          <DmBottomSheet
            open={confirmCleanJunk}
            onClose={() => setConfirmCleanJunk(false)}
            title={`Hapus ${selectedJunk.size} item sampah?`}
            badge="Hapus permanen"
            tone="red"
            footer={
              <>
                <DmButton
                  type="button"
                  variant="secondary"
                  className="flex-1"
                  onClick={() => setConfirmCleanJunk(false)}
                >
                  Batal
                </DmButton>
                <DmButton
                  type="button"
                  variant="danger"
                  className="flex-1"
                  onClick={() => void handleCleanSelectedJunk()}
                >
                  Ya, hapus
                </DmButton>
              </>
            }
          >
            File sementara ADB, thumbnail cache, dan folder sisa akan dihapus permanen lewat{' '} <code className="text-danger-ink">rm -rf</code>. Foto di DCIM/Pictures dan file Download nggak tersentuh.
          </DmBottomSheet>
        </div>
      )}

      {/* 2. Audit izin sensitif */}
      {sub === 'privacy' && (
        <DmCard className="space-y-3">
          <DmSectionHeader
            title="Audit izin sensitif (AppOps)"
            subtitle="Lihat aplikasi yang punya izin Kamera, Mikrofon, Lokasi GPS, atau Clipboard, lalu cabut 1 klik."
            right={
              <DmButton
                type="button"
                size="sm"
                variant="primary"
                disabled={busy || disconnectedNative}
                onClick={() => void handleAuditPrivacy()}
              >
                Audit izin
              </DmButton>
            }
          />
          <div>
            <DmBadge tone="neutral" className={INFO_BADGE}>
              Universal, Android 11+
            </DmBadge>
          </div>

          {privacyReport && (
            <>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-muted" />
                <input
                  value={privacyQuery}
                  onChange={(e) => setPrivacyQuery(e.target.value)}
                  placeholder="Cari aplikasi..."
                  className="w-full rounded-xl border border-line bg-canvas py-2 pl-8 pr-3 text-xs text-ink"
                />
              </div>

              <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                {filteredPrivacy.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-line-strong py-6 text-center text-xs text-muted">
                    Nggak ada aplikasi yang cocok.
                  </div>
                ) : (
                  filteredPrivacy.map((entry) => (
                    <div
                      key={entry.packageName}
                      className="rounded-2xl border border-line bg-well p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          disabled={!onInspectApp || !pkgByName.has(entry.packageName)}
                          onClick={() => {
                            const info = pkgByName.get(entry.packageName);
                            if (info) onInspectApp?.(info);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <AppIcon packageName={entry.packageName} label={entry.label} size="sm" />
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-ink">{entry.label}</div>
                            <code className="block truncate text-[11px] text-muted">
                              {entry.packageName}
                            </code>
                          </div>
                        </button>
                        <DmBadge tone="neutral">{entry.isSystem ? 'Sistem' : 'Pengguna'}</DmBadge>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {entry.ops.map((op) => (
                          <DmButton
                            key={op}
                            type="button"
                            size="sm"
                            variant="amber"
                            disabled={busy || disconnectedNative}
                            onClick={() =>
                              void handleRevokePrivacyOp(entry.packageName, entry.label, op)
                            }
                          >
                            Cabut izin {OP_LABELS[op] ?? op}
                          </DmButton>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </DmCard>
      )}

      {/* 3. Kelola aplikasi & ekstrak APK */}
      {sub === 'apps' && (
        <DmCard className="space-y-3">
          <DmSectionHeader
            title="Kelola aplikasi & ekstrak APK"
            subtitle="Ekstrak APK ke /sdcard/Download/Kakas/, hentikan paksa, atau uninstall (User 0)."
            right={
              <DmButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy || disconnectedNative}
                onClick={() => void handleTrimCaches()}
              >
                <Trash className="h-3.5 w-3.5" />
                <span>Sapu cache</span>
              </DmButton>
            }
          />

          {extractResult && (
            <div className="break-all rounded-2xl border border-ok/45 bg-ok-tint p-3 text-xs text-ok-ink">
              {extractResult}
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-1.5 text-[11px]">
              {(
                [
                  { id: 'user' as const, label: 'Pengguna' },
                  { id: 'system' as const, label: 'Sistem' },
                  { id: 'all' as const, label: 'Semua' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAppFilter(f.id)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-[11px] font-bold transition',
                    appFilter === f.id
                      ? 'border-brand bg-brand text-on-brand'
                      : 'border-line bg-well text-muted',
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <Package className="h-4 w-4 text-brand-ink" />
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-muted" />
            <input
              value={appQuery}
              onChange={(e) => setAppQuery(e.target.value)}
              placeholder="Cari nama aplikasi atau package..."
              className="w-full rounded-xl border border-line bg-canvas py-2 pl-8 pr-3 text-xs text-ink"
            />
          </div>

          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {filteredApps.map((app) => (
              <div
                key={app.packageName}
                className="flex flex-col gap-2 rounded-2xl border border-line bg-well p-2.5 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <button
                  type="button"
                  disabled={!onInspectApp}
                  onClick={() => onInspectApp?.(app)}
                  className="flex min-w-0 items-center gap-2.5 text-left"
                >
                  <AppIcon packageName={app.packageName} label={app.label} size="sm" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 truncate font-semibold text-ink">
                      <span className="truncate">{app.label}</span>
                      {onInspectApp && <Info className="h-3 w-3 shrink-0 text-muted" />}
                    </div>
                    <code className="block truncate text-[11px] text-muted">
                      {app.packageName}
                    </code>
                  </div>
                </button>
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  <DmButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy || disconnectedNative}
                    onClick={() => void handleExtractApk(app)}
                  >
                    Ekstrak
                  </DmButton>
                  {!app.isProtected && (
                    <>
                      <DmButton
                        type="button"
                        size="sm"
                        variant="amber"
                        disabled={busy || disconnectedNative}
                        onClick={() => void handleForceStop(app)}
                        title="Hentikan paksa (Force Stop)"
                      >
                        <PowerOff className="h-3.5 w-3.5" />
                        <span>Hentikan</span>
                      </DmButton>
                      <DmButton
                        type="button"
                        size="sm"
                        variant="danger"
                        disabled={busy || disconnectedNative}
                        onClick={() => setConfirmUninstallApp(app)}
                        title="Uninstall (User 0)"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Hapus</span>
                      </DmButton>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>

          <ConfirmAppsSheet
            open={Boolean(confirmUninstallApp)}
            onClose={() => setConfirmUninstallApp(null)}
            title={`Uninstall ${confirmUninstallApp?.label ?? ''}?`}
            badge="Hapus dari User 0"
            tone="red"
            description={
              confirmUninstallApp && (
                <span>
                  Aplikasi <code className="text-brand-ink">{confirmUninstallApp.packageName}</code>{' '}
                  akan dihapus buat User 0 lewat{' '}
                  <code className="text-danger-ink">pm uninstall -k --user 0</code>. Aplikasi bawaan tetap bisa dipulihkan lewat tab Snapshot.
                  {confirmUninstallApp.isSystem && (
                    <>
                      {' '}
                      Di Android 17+ tanpa root, Kakas otomatis alihkan ke mode{' '}
                      <strong>Bekukan</strong> (<code>disable-user</code> / <code>suspend</code>).
                    </>
                  )}
                </span>
              )
            }
            apps={
              confirmUninstallApp
                ? [{ packageName: confirmUninstallApp.packageName, label: confirmUninstallApp.label }]
                : []
            }
            confirmLabel="Ya, uninstall"
            confirmVariant="danger"
            busy={busy}
            onConfirm={() => confirmUninstallApp && void handleUninstallApp(confirmUninstallApp)}
          />
        </DmCard>
      )}

      {/* 4. Preset antar-HP */}
      {sub === 'presets' && (
        <div className="space-y-4">
          <DmCard className="space-y-3">
            <DmSectionHeader
              title={getRpcTarget() !== 'local' ? 'Ekspor konfigurasi HP target' : 'Ekspor konfigurasi HP ini'}
              subtitle="Simpan Private DNS, skala animasi, dan daftar bloatware beku jadi JSON buat HP lain."
            />
            <div className="flex gap-2">
              <input
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Nama preset..."
                className="flex-1 rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink"
              />
              <DmButton type="button" size="sm" variant="primary" onClick={handleExportPreset}>
                <Upload className="h-3.5 w-3.5" />
                <span>Ekspor</span>
              </DmButton>
            </div>

            {exportedJson && (
              <div className="space-y-2">
                <textarea
                  readOnly
                  rows={6}
                  value={exportedJson}
                  className="w-full rounded-xl border border-line bg-canvas p-2.5 font-mono text-[11px] text-ink"
                />
                <DmButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={handleDownloadPreset}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Unduh .json</span>
                </DmButton>
              </div>
            )}
          </DmCard>

          <DmCard className="space-y-3">
            <DmSectionHeader title="Impor & terapkan preset (JSON)" />
            <input
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void file.text().then((txt) => setImportJson(txt));
              }}
              className="block w-full text-xs text-muted file:mr-3 file:rounded-full file:border-0 file:bg-brand-tint file:px-3.5 file:py-1.5 file:text-xs file:font-bold file:text-brand-ink"
            />
            <textarea
              rows={5}
              value={importJson}
              onChange={(e) => setImportJson(e.target.value)}
              placeholder="Atau tempel isi JSON preset di sini..."
              className="w-full rounded-xl border border-line bg-canvas p-2.5 font-mono text-[11px] text-ink"
            />
            <DmButton
              type="button"
              variant="primary"
              className="w-full"
              disabled={busy || (!isNativeOrConnected && !isPreviewOnly) || !importJson.trim()}
              onClick={() => void handleApplyImport()}
            >
              {getRpcTarget() !== 'local' ? 'Terapkan di HP target' : 'Terapkan di HP ini'}
            </DmButton>
          </DmCard>
        </div>
      )}

      {/* 5. Kiosk & log */}
      {sub === 'kiosk_log' && (
        <div className="space-y-4">
          <DmCard className="space-y-3">
            <DmSectionHeader
              title="Mode kiosk & HP bekas"
              subtitle="Layar tetap nyala saat HP jadi dashboard meja, head unit mobil, atau monitor."
              right={<Monitor className="h-4 w-4 text-brand-ink" />}
            />
            <div className="grid grid-cols-2 gap-2 text-xs">
              {(
                [
                  { mode: 'usb', title: 'Layar menyala (USB)', desc: 'Hidup saat dicolok USB' },
                  { mode: 'ac', title: 'Layar menyala (AC)', desc: 'Hidup saat charger AC' },
                  { mode: 'true', title: 'Layar menyala (semua)', desc: 'USB, AC, & wireless' },
                  { mode: 'false', title: 'Normal (matikan)', desc: 'Batas waktu standar' },
                ] as const
              ).map((item) => (
                <button
                  key={item.mode}
                  type="button"
                  disabled={busy || disconnectedNative}
                  onClick={() => void handleStayOn(item.mode)}
                  className="rounded-2xl border border-line bg-well p-3 text-left transition hover:border-brand/60 disabled:opacity-45"
                >
                  <div className="font-semibold text-ink">{item.title}</div>
                  <div className="mt-1 text-[11px] text-muted">{item.desc}</div>
                </button>
              ))}
            </div>
          </DmCard>

          <DmCard className="space-y-3">
            <DmSectionHeader title="Pemeriksa log (Logcat)" />
            <div className="flex gap-2">
              <input
                value={logFilter}
                onChange={(e) => setLogFilter(e.target.value)}
                placeholder="Filter (mis. Kodok, Exception, nama paket)"
                className="min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink"
              />
              <select
                value={logLines}
                onChange={(e) => setLogLines(Number(e.target.value))}
                className="rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs text-ink"
              >
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={200}>200</option>
              </select>
              <DmButton
                type="button"
                size="sm"
                variant="primary"
                disabled={busy || disconnectedNative}
                onClick={() => void handleFetchLogcat()}
              >
                Ambil log
              </DmButton>
            </div>

            {logResult && (
              <div className="max-h-96 overflow-auto rounded-2xl border border-line bg-canvas p-3 font-mono text-[11px] leading-relaxed">
                <div className="mb-2 text-muted">
                  Menampilkan {logResult.count} baris (filter: &quot;{logResult.filter || 'semua'}&quot;)
                </div>
                {logResult.lines.length === 0 ? (
                  <div className="text-muted">Nggak ada baris log yang cocok.</div>
                ) : (
                  logResult.lines.map((line, i) => {
                    const color = line.includes(' E/')
                      ? 'text-danger-ink'
                      : line.includes(' W/')
                        ? 'text-warn-ink'
                        : line.includes(' I/')
                          ? 'text-info-ink'
                          : 'text-ink-2';
                    return (
                      <div key={i} className={`whitespace-pre-wrap break-all ${color}`}>
                        {line}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </DmCard>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-x-4 text-xs font-bold text-brand-ink">
        {[
          { href: tautanSaran(status?.appVersion), label: TEKS_DONASI.saran },
          { href: TAUTAN_DUKUNG, label: TEKS_DONASI.dukung },
        ].map((t) => (
          <a
            key={t.label}
            href={t.href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center underline underline-offset-2"
          >
            {t.label}
          </a>
        ))}
      </div>
    </div>
  );
};
