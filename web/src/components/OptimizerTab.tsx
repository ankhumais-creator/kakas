import React, { useEffect, useMemo, useState } from 'react';
import {
  Battery,
  Check,
  Cpu,
  Gamepad2,
  Globe,
  Info,
  Monitor,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AppPackageInfo,
  ArtCompileMode,
  BridgeStatusResult,
  DeviceInventoryResult,
  DisplayMetrics,
  GameDownscaleValue,
  GameModeValue,
} from '@shared/rpc';
import { KodokApi, getKodokTransport, getRpcTarget, isSilentRpcError } from '../bridge/transport';
import {
  formatProfileApplyFeedback,
  isAndroid17OrNewer,
} from '../logic/profileFeedback';
import {
  type BloatRiskTier,
  type BloatwareCatalogItem,
  PRIVATE_DNS_PRESETS,
  type PrivateDnsPresetId,
  buildAdTelemetryOperations,
  buildAnimationScaleOperations,
  buildArtCompileOperations,
  buildBackgroundLockOperations,
  buildDebloatOperations,
  buildGameModeOperations,
  buildPrivateDnsOperations,
  matchInstalledBloatware,
} from '../logic/optimizer';
import {
  DmBadge,
  DmBottomSheet,
  DmButton,
  DmCard,
  DmSectionHeader,
  cn,
} from './ui/Primitives';
import { PisauKakas } from './ui/PisauKakas';
import { AppIcon } from './AppIcon';
import { ConfirmAppsSheet } from './ConfirmAppsSheet';

interface OptimizerTabProps {
  status: BridgeStatusResult | null;
  inventory: DeviceInventoryResult | null;
  progressText: string | null;
  onCaptureBaseline: () => Promise<void>;
  onApplied: () => Promise<void>;
  onActionSuccess: (msg: string) => void;
  onActionError: (msg: string) => void;
  onInspectApp?: (app: AppPackageInfo, meta?: BloatwareCatalogItem) => void;
}

const INFO_BADGE = 'border-info/50 bg-info-tint text-info-ink';

const RISK_LABEL: Record<BloatRiskTier, string> = {
  Safe: 'Aman',
  Moderate: 'Sedang',
  Caution: 'Hati-hati',
};

type SubSection = 'debloat' | 'battery' | 'perf' | 'dns';
type BulkAction = 'freeze' | 'uninstall' | 'restore' | 'battery' | 'art';

export const OptimizerTab: React.FC<OptimizerTabProps> = ({
  status,
  inventory,
  progressText,
  onCaptureBaseline,
  onApplied,
  onActionSuccess,
  onActionError,
  onInspectApp,
}) => {
  const [section, setSection] = useState<SubSection>('debloat');
  const [busy, setBusy] = useState(false);

  // Debloat state
  const [riskFilter, setRiskFilter] = useState<'Semua' | BloatRiskTier>('Semua');
  const [selectedBloat, setSelectedBloat] = useState<Set<string>>(new Set());
  const [pendingBulk, setPendingBulk] = useState<BulkAction | null>(null);

  // Battery lock state
  const [selectedBatteryApps, setSelectedBatteryApps] = useState<Set<string>>(new Set());
  const [batterySearch, setBatterySearch] = useState('');

  // Perf / Game Mode state
  const [compileMode, setCompileMode] = useState<ArtCompileMode>('speed-profile');
  const [selectedCompileApps, setSelectedCompileApps] = useState<Set<string>>(new Set());
  const [gamePkg, setGamePkg] = useState('');
  const [gameMode, setGameMode] = useState<GameModeValue>('performance');
  const [gameDownscale, setGameDownscale] = useState<'none' | GameDownscaleValue>('none');

  // DNS & UI state
  const [customDns, setCustomDns] = useState('');
  const [displayMetrics, setDisplayMetrics] = useState<DisplayMetrics | null>(null);
  const [customDpi, setCustomDpi] = useState('');
  const [revertCountdown, setRevertCountdown] = useState<number | null>(null);

  useEffect(() => {
    if (section !== 'dns') return;
    const isPreview = getKodokTransport().kind === 'preview';
    if (isPreview || status?.state === 'connected') {
      void KodokApi.displayGet().then(setDisplayMetrics).catch(() => {});
    }
  }, [section, status?.state]);

  useEffect(() => {
    if (revertCountdown === null) return;
    if (revertCountdown <= 0) {
      setRevertCountdown(null);
      void KodokApi.displayGet().then(setDisplayMetrics).catch(() => {});
      onActionError('Waktu konfirmasi habis — DPI otomatis dikembalikan ke kondisi semula.');
      return;
    }
    const timer = window.setTimeout(
      () => setRevertCountdown((c) => (c === null ? null : c - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [revertCountdown, onActionError]);

  const applyTempDensity = async (density: number) => {
    setBusy(true);
    try {
      const res = await KodokApi.displayApplyTemp({ density, revertSec: 15 });
      setDisplayMetrics(res.display);
      setRevertCountdown(res.revertInSec);
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const confirmDisplayChange = async () => {
    setBusy(true);
    try {
      await KodokApi.displayConfirm();
      setRevertCountdown(null);
      onActionSuccess('Perubahan DPI dikonfirmasi permanen.');
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const resetDisplay = async () => {
    setBusy(true);
    try {
      const res = await KodokApi.displayReset();
      setDisplayMetrics(res);
      setRevertCountdown(null);
      onActionSuccess('Resolusi & DPI dikembalikan ke ukuran pabrik.');
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const packages = inventory?.packages ?? [];
  const isNative = getKodokTransport().kind !== 'preview';
  const disconnectedNative = isNative && status?.state !== 'connected';

  const matchedBloat = useMemo(() => matchInstalledBloatware(packages), [packages]);
  const filteredBloat = useMemo(
    () =>
      matchedBloat.filter((item) =>
        riskFilter === 'Semua' ? true : item.risk === riskFilter,
      ),
    [matchedBloat, riskFilter],
  );

  const userApps = useMemo(() => {
    const q = batterySearch.trim().toLowerCase();
    return packages
      .filter((p) => !p.isSystem && !p.isProtected && p.isEnabled)
      .filter((p) =>
        !q ? true : p.label.toLowerCase().includes(q) || p.packageName.toLowerCase().includes(q),
      )
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [packages, batterySearch]);

  const gameCandidates = useMemo(
    () =>
      packages
        .filter((p) => !p.isSystem && p.isEnabled)
        .sort((a, b) => {
          if (a.category === 'Game' && b.category !== 'Game') return -1;
          if (a.category !== 'Game' && b.category === 'Game') return 1;
          return a.label.localeCompare(b.label);
        }),
    [packages],
  );

  const runProfile = async (
    profileId: string,
    profileName: string,
    buildOps: () => ReturnType<typeof buildDebloatOperations>,
    successMsg: (applied: number, failed: number, snapId: string) => string,
  ) => {
    const startTarget = getRpcTarget();
    setBusy(true);
    try {
      const ops = buildOps();
      if (ops.length === 0) {
        onActionError('Pilih minimal satu item terlebih dahulu.');
        return;
      }
      await onCaptureBaseline();
      if (getRpcTarget() !== startTarget) return;
      const res = await KodokApi.applyProfile({
        profileId,
        profileName,
        operations: ops,
      });
      if (getRpcTarget() !== startTarget) return;
      await onApplied();
      const defaultOk = successMsg(res.appliedCount, res.failedCount, res.snapshotId);
      const fb = formatProfileApplyFeedback(profileName, res, defaultOk);
      if (fb.kind === 'err') onActionError(fb.text);
      else onActionSuccess(fb.text);
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, pkg: string) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(pkg)) next.delete(pkg);
      else next.add(pkg);
      return next;
    });
  };

  const riskBadgeTone = (risk: BloatRiskTier) => {
    if (risk === 'Safe') return 'ok' as const;
    if (risk === 'Moderate') return 'amber' as const;
    return 'red' as const;
  };

  const rowKey = (fn: () => void) => (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fn();
    }
  };

  const renderInfoButton = (app: AppPackageInfo | undefined, meta?: BloatwareCatalogItem) =>
    onInspectApp && app ? (
      <button
        type="button"
        aria-label={`Detail ${app.label}`}
        onClick={(e) => {
          e.stopPropagation();
          onInspectApp(app, meta);
        }}
        className="rounded-full border border-line bg-well p-1.5 text-muted transition hover:border-brand/60 hover:text-brand-ink"
      >
        <Info className="h-3.5 w-3.5" />
      </button>
    ) : null;

  const pkgByName = useMemo(() => new Map(packages.map((p) => [p.packageName, p])), [packages]);

  const bulkPackages =
    pendingBulk === 'battery'
      ? selectedBatteryApps
      : pendingBulk === 'art'
        ? selectedCompileApps
        : selectedBloat;
  const bulkConfirmApps = useMemo(
    () =>
      pendingBulk
        ? Array.from(bulkPackages).map((pkg) => ({
            packageName: pkg,
            label: pkgByName.get(pkg)?.label ?? pkg,
          }))
        : [],
    [pendingBulk, bulkPackages, pkgByName],
  );

  const executeBulk = (action: BulkAction) => {
    if (action === 'freeze') {
      void runProfile(
        'debloat_freeze',
        `Bekukan Bloat (${selectedBloat.size} paket)`,
        () => buildDebloatOperations(Array.from(selectedBloat), 'freeze'),
        (ok, fail, sid) => `Debloat selesai: ${ok} dibekukan (${fail} gagal). Snapshot: ${sid}`,
      );
    } else if (action === 'uninstall') {
      void runProfile(
        'debloat_uninstall',
        `Uninstall Bloat (${selectedBloat.size} paket)`,
        () => buildDebloatOperations(Array.from(selectedBloat), 'uninstall'),
        (ok, fail, sid) => `Uninstall selesai: ${ok} dihapus (${fail} gagal). Snapshot: ${sid}`,
      );
    } else if (action === 'restore') {
      void runProfile(
        'debloat_restore',
        `Pulihkan Bloat (${selectedBloat.size} paket)`,
        () => buildDebloatOperations(Array.from(selectedBloat), 'restore', packages),
        (ok, fail) => `${ok} paket dipulihkan (${fail} gagal).`,
      );
    } else if (action === 'battery') {
      void runProfile(
        'battery_lock',
        `Background Lock (${selectedBatteryApps.size} app)`,
        () => buildBackgroundLockOperations(Array.from(selectedBatteryApps)),
        (ok, fail) => `Background Lock diterapkan: ${ok} operasi sukses (${fail} gagal).`,
      );
    } else {
      void runProfile(
        'art_compile',
        `ART Compile (${compileMode})`,
        () => buildArtCompileOperations(Array.from(selectedCompileApps), compileMode),
        (ok, fail) => `ART Compile (${compileMode}): ${ok} sukses, ${fail} gagal.`,
      );
    }
  };

  const bulkMeta: Record<
    BulkAction,
    {
      title: string;
      badge: string;
      tone: 'red' | 'amber' | 'lime' | 'ok';
      confirmLabel: string;
      confirmVariant: 'primary' | 'danger' | 'amber';
      description: (n: number) => React.ReactNode;
    }
  > = {
    freeze: {
      title: 'Bekukan aplikasi?',
      badge: 'Bekukan',
      tone: 'amber',
      confirmLabel: 'Ya, bekukan',
      confirmVariant: 'primary',
      description: (n) => (
        <span>
          Membekukan <strong className="text-warn-ink">{n} paket</strong> tanpa menghapus data.
          Snapshot otomatis dibuat.
        </span>
      ),
    },
    uninstall: {
      title: 'Uninstall bloatware?',
      badge: 'Hapus dari User 0',
      tone: 'red',
      confirmLabel: 'Ya, uninstall',
      confirmVariant: 'danger',
      description: (n) => (
        <span>
          Menghapus <strong className="text-danger-ink">{n} paket</strong> untuk User 0 lewat{' '}
          <code>pm uninstall -k --user 0</code>. Snapshot otomatis dibuat dan aplikasi bawaan tetap
          dapat dikembalikan lewat tombol <strong>Pulihkan</strong> atau tab <strong>Snapshot</strong>
          . Pada Android 17+ tanpa root, aplikasi bawaan sistem otomatis dialihkan ke{' '}
          <strong>Bekukan</strong> (<code>disable-user</code> / <code>suspend</code>).
        </span>
      ),
    },
    restore: {
      title: 'Pulihkan aplikasi?',
      badge: 'Pulihkan',
      tone: 'ok',
      confirmLabel: 'Ya, pulihkan',
      confirmVariant: 'primary',
      description: (n) => (
        <span>
          Memulihkan <strong className="text-ok-ink">{n} paket</strong> ke kondisi aktif.
        </span>
      ),
    },
    battery: {
      title: 'Batasi background?',
      badge: 'Bucket restricted',
      tone: 'amber',
      confirmLabel: 'Ya, batasi',
      confirmVariant: 'amber',
      description: (n) => (
        <span>
          Mengunci <strong className="text-warn-ink">{n} aplikasi</strong> ke bucket restricted dan
          mencabut izin RUN_ANY_IN_BACKGROUND + WAKE_LOCK.
        </span>
      ),
    },
    art: {
      title: 'Kompilasi ART?',
      badge: 'Kompilasi ART',
      tone: 'lime',
      confirmLabel: 'Ya, kompilasi',
      confirmVariant: 'primary',
      description: (n) => (
        <span>
          Mengompilasi <strong className="text-brand-ink">{n} aplikasi</strong> dengan mode{' '}
          <code>{compileMode}</code>.
        </span>
      ),
    },
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-line bg-surface p-1.5 shadow-[0_6px_20px_rgba(20,66,84,0.08)]">
        {[
          { id: 'debloat' as const, label: 'Debloat', icon: Trash2 },
          { id: 'battery' as const, label: 'Baterai', icon: Battery },
          { id: 'perf' as const, label: 'Performa', icon: Cpu },
          { id: 'dns' as const, label: 'DNS & UI', icon: Globe },
        ].map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={cn(
                'flex items-center justify-center gap-1 rounded-xl border py-2 text-[11px] font-bold transition active:scale-[0.98] sm:gap-1.5 sm:text-xs',
                active
                  ? 'border-brand bg-brand text-on-brand'
                  : 'border-transparent text-muted hover:bg-well hover:text-ink',
              )}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {progressText && (
        <div className="rounded-2xl border border-brand/40 bg-brand-tint px-3 py-2 text-xs text-brand-ink">
          {progressText}
        </div>
      )}

      {/* 1. Debloat pintar */}
      {section === 'debloat' && (
        <DmCard className="space-y-3">
          <DmSectionHeader
            title={`Debloat pintar (${matchedBloat.length})`}
            subtitle="Bekukan (nonaktifkan) aplikasi, atau uninstall untuk User 0 lewat pm uninstall -k --user 0. Hasil uninstall tetap bisa dipulihkan."
            right={
              <DmButton
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  const safeEnabled = matchedBloat
                    .filter((b) => b.risk === 'Safe' && b.isEnabled && !b.isUninstalled)
                    .map((b) => b.packageName);
                  setSelectedBloat(new Set(safeEnabled));
                }}
              >
                Pilih yang aman
              </DmButton>
            }
          />

          {isAndroid17OrNewer(status?.device) ? (
            <div className="flex items-start gap-2 rounded-2xl border border-warn/50 bg-warn-tint p-3 text-xs leading-relaxed text-warn-ink">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>Info Android 17:</strong> Android 17 membatasi uninstall aplikasi sistem
                tanpa root (<code>only root can delete system app for a particular user</code>).
                Kakas otomatis mengalihkannya ke <strong>Bekukan</strong> (<code>disable-user</code>{' '}
                → <code>suspend</code> di HyperOS) dengan rollback 1-klik lewat Snapshot.
              </span>
            </div>
          ) : (
            <div className="flex items-start gap-2 rounded-2xl border border-line bg-well p-2.5 text-[11px] leading-relaxed text-muted-2">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
              <span>
                <strong className="text-ink">Info Android 17 / HyperOS 4:</strong> Jika OS menolak
                uninstall aplikasi sistem tanpa root (
                <code>only root can delete system app for a particular user</code>), Kakas otomatis
                mengalihkannya ke <strong className="text-ink">Bekukan</strong> (
                <code>disable-user</code> → <code>suspend</code> di HyperOS) dengan rollback 1-klik.
              </span>
            </div>
          )}

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {(['Semua', 'Safe', 'Moderate', 'Caution'] as const).map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setRiskFilter(tier)}
                className={cn(
                  'shrink-0 rounded-full border px-3 py-1 text-[11px] font-bold transition',
                  riskFilter === tier
                    ? 'border-brand bg-brand text-on-brand'
                    : 'border-line bg-well text-muted',
                )}
              >
                {tier === 'Semua' ? tier : RISK_LABEL[tier]}
              </button>
            ))}
          </div>

          <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
            {filteredBloat.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong py-8 text-center text-xs text-muted">
                {packages.length === 0 && (
                  <PisauKakas className="h-16 w-16" />
                )}
                <span>
                  {packages.length === 0
                    ? 'Hubungkan HP lewat ADB dulu untuk memindai bloatware yang terpasang.'
                    : 'Tidak ada paket pada kategori ini.'}
                </span>
              </div>
            ) : (
              filteredBloat.map((item) => {
                const checked = selectedBloat.has(item.packageName);
                const isOem = /xiaomi|hyperos|miui|poco|samsung|oppo|vivo/i.test(item.vendor);
                const toggleBloat = () => toggleSet(setSelectedBloat, item.packageName);
                return (
                  <div
                    key={item.packageName}
                    role="button"
                    tabIndex={0}
                    onClick={toggleBloat}
                    onKeyDown={rowKey(toggleBloat)}
                    className={cn(
                      'flex w-full cursor-pointer items-start justify-between gap-2 rounded-xl border p-3 text-left transition',
                      checked
                        ? 'border-brand/50 bg-brand-tint'
                        : 'border-line bg-well hover:border-line-strong',
                    )}
                  >
                    <AppIcon packageName={item.packageName} label={item.title} size="sm" />
                    <div className="min-w-0 flex-1 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-ink">{item.title}</span>
                        <DmBadge tone={riskBadgeTone(item.risk)}>{RISK_LABEL[item.risk]}</DmBadge>
                        <DmBadge tone={isOem ? 'amber' : 'neutral'}>{item.vendor}</DmBadge>
                        {item.isUninstalled ? (
                          <DmBadge tone="red">Dihapus (User 0)</DmBadge>
                        ) : !item.isEnabled ? (
                          <DmBadge tone="amber">Sudah dibekukan</DmBadge>
                        ) : null}
                      </div>
                      <code className="mt-0.5 block break-all text-[11px] text-muted">
                        {item.packageName}
                      </code>
                      <p className="mt-1 text-[11px] leading-snug text-muted-2">
                        {item.description}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {renderInfoButton(pkgByName.get(item.packageName), item)}
                      <div
                        className={cn(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
                          checked
                            ? 'border-brand bg-brand text-on-brand'
                            : 'border-line-strong bg-canvas text-transparent',
                        )}
                      >
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <DmButton
              type="button"
              variant="primary"
              className="flex-1"
              disabled={busy || disconnectedNative || selectedBloat.size === 0}
              onClick={() => setPendingBulk('freeze')}
            >
              Bekukan ({selectedBloat.size})
            </DmButton>
            <DmButton
              type="button"
              variant="danger"
              className="flex-1"
              disabled={busy || disconnectedNative || selectedBloat.size === 0}
              onClick={() => setPendingBulk('uninstall')}
            >
              Uninstall ({selectedBloat.size})
            </DmButton>
            <DmButton
              type="button"
              variant="secondary"
              disabled={busy || disconnectedNative || selectedBloat.size === 0}
              onClick={() => setPendingBulk('restore')}
            >
              Pulihkan
            </DmButton>
          </div>
        </DmCard>
      )}

      {/* 2. Background & baterai */}
      {section === 'battery' && (
        <DmCard className="space-y-3">
          <DmSectionHeader
            title="Kontrol background & baterai"
            subtitle="Aplikasi terpilih dikunci ke bucket restricted, dan izin RUN_ANY_IN_BACKGROUND serta WAKE_LOCK dicabut."
          />

          <div className="rounded-2xl border border-warn/40 bg-warn-tint p-3 text-xs text-warn-ink">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Sebaiknya jangan diterapkan ke WhatsApp, Telegram, atau aplikasi alarm jika kamu butuh notifikasi langsung.
              </span>
            </div>
          </div>

          <input
            value={batterySearch}
            onChange={(e) => setBatterySearch(e.target.value)}
            placeholder="Cari aplikasi..."
            className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink"
          />

          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {userApps.map((app) => {
              const checked = selectedBatteryApps.has(app.packageName);
              const toggleBattery = () => toggleSet(setSelectedBatteryApps, app.packageName);
              return (
                <div
                  key={app.packageName}
                  role="button"
                  tabIndex={0}
                  onClick={toggleBattery}
                  onKeyDown={rowKey(toggleBattery)}
                  className={cn(
                    'flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs transition',
                    checked
                      ? 'border-brand/50 bg-brand-tint'
                      : 'border-line bg-well',
                  )}
                >
                  <AppIcon packageName={app.packageName} label={app.label} size="sm" />
                  <div className="min-w-0 flex-1 pr-2">
                    <div className="truncate font-semibold text-ink">{app.label}</div>
                    <code className="block truncate text-[11px] text-muted">
                      {app.packageName}
                    </code>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {renderInfoButton(app)}
                    <div
                      className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
                        checked
                          ? 'border-brand bg-brand text-on-brand'
                          : 'border-line-strong bg-canvas text-transparent',
                      )}
                    >
                      <Check className="h-3.5 w-3.5 stroke-[3]" />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <DmButton
            type="button"
            variant="primary"
            className="w-full"
            disabled={busy || disconnectedNative || selectedBatteryApps.size === 0}
            onClick={() => setPendingBulk('battery')}
          >
            Batasi background ({selectedBatteryApps.size} aplikasi)
          </DmButton>
        </DmCard>
      )}

      {/* 3. Kompilasi ART & Game Mode */}
      {section === 'perf' && (
        <div className="space-y-4">
          <DmCard className="space-y-3">
            <DmSectionHeader
              title="Kompilasi ART / AOT"
              subtitle="Mengompilasi aplikasi prioritas ke kode native sebelum dibuka."
              right={<Sparkles className="h-4 w-4 text-brand-ink" />}
            />

            <div className="flex gap-2 text-xs">
              {(['speed-profile', 'speed', 'quicken'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setCompileMode(m)}
                  className={cn(
                    'flex-1 rounded-full border py-2 text-[11px] font-bold transition',
                    compileMode === m
                      ? 'border-brand bg-brand text-on-brand'
                      : 'border-line bg-well text-muted hover:text-ink',
                  )}
                >
                  {m}
                </button>
              ))}
            </div>

            <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1">
              {gameCandidates.slice(0, 60).map((app) => {
                const checked = selectedCompileApps.has(app.packageName);
                const toggleCompile = () => toggleSet(setSelectedCompileApps, app.packageName);
                return (
                  <div
                    key={app.packageName}
                    role="button"
                    tabIndex={0}
                    onClick={toggleCompile}
                    onKeyDown={rowKey(toggleCompile)}
                    className={cn(
                      'flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left text-xs',
                      checked
                        ? 'border-brand/50 bg-brand-tint'
                        : 'border-line bg-well',
                    )}
                  >
                    <AppIcon packageName={app.packageName} label={app.label} size="sm" />
                    <span className="min-w-0 flex-1 truncate font-medium text-ink">
                      {app.label}{' '}
                      <code className="text-[11px] text-muted">({app.packageName})</code>
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {renderInfoButton(app)}
                      <div
                        className={cn(
                          'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border',
                          checked
                            ? 'border-brand bg-brand text-on-brand'
                            : 'border-line-strong bg-canvas text-transparent',
                        )}
                      >
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <DmButton
              type="button"
              variant="primary"
              className="w-full"
              disabled={busy || disconnectedNative || selectedCompileApps.size === 0}
              onClick={() => setPendingBulk('art')}
            >
              Kompilasi ART ({selectedCompileApps.size} aplikasi)
            </DmButton>
          </DmCard>

          <DmCard className="space-y-3">
            <DmSectionHeader
              title="Game Mode & downscale"
              right={<Gamepad2 className="h-4 w-4 text-brand-ink" />}
            />

            <select
              value={gamePkg}
              onChange={(e) => setGamePkg(e.target.value)}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-xs text-ink"
            >
              <option value="">Pilih game atau aplikasi</option>
              {gameCandidates.map((app) => (
                <option key={app.packageName} value={app.packageName}>
                  {app.label} ({app.packageName})
                </option>
              ))}
            </select>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <div className="mb-1 text-[11px] font-semibold text-muted">Mode</div>
                <select
                  value={gameMode}
                  onChange={(e) => setGameMode(e.target.value as GameModeValue)}
                  className="w-full rounded-xl border border-line bg-canvas px-2.5 py-2 text-ink"
                >
                  <option value="performance">Performa</option>
                  <option value="battery">Hemat baterai</option>
                  <option value="standard">Standar</option>
                  <option value="reset">Reset ke bawaan</option>
                </select>
              </div>
              <div>
                <div className="mb-1 text-[11px] font-semibold text-muted">
                  Downscale GPU
                </div>
                <select
                  value={gameDownscale}
                  disabled={gameMode === 'reset'}
                  onChange={(e) => setGameDownscale(e.target.value as 'none' | GameDownscaleValue)}
                  className="w-full rounded-xl border border-line bg-canvas px-2.5 py-2 text-ink disabled:opacity-45"
                >
                  <option value="none">Tidak diubah</option>
                  <option value="0.9">0.9x (Ringan)</option>
                  <option value="0.8">0.8x (Seimbang)</option>
                  <option value="0.75">0.75x (Stabil)</option>
                  <option value="0.7">0.7x (Hemat GPU)</option>
                  <option value="disable">Nonaktif (ukuran asli)</option>
                </select>
              </div>
            </div>

            <DmButton
              type="button"
              variant="secondary"
              className="w-full"
              disabled={busy || disconnectedNative || !gamePkg}
              onClick={() =>
                void runProfile(
                  'game_mode',
                  `Game Mode ${gamePkg}`,
                  () =>
                    buildGameModeOperations(
                      gamePkg,
                      gameMode,
                      gameDownscale === 'none' ? undefined : gameDownscale,
                    ),
                  (ok, fail) => `Game Mode diperbarui (${ok} sukses, ${fail} gagal).`,
                )
              }
            >
              Terapkan Game Mode
            </DmButton>
          </DmCard>
        </div>
      )}

      {/* 4. Private DNS, animasi, DPI */}
      {section === 'dns' && (
        <div className="space-y-4">
          <DmCard className="space-y-3">
            <DmSectionHeader
              title="Private DNS 1 klik"
              right={
                <DmBadge
                  tone={inventory?.settings.privateDnsMode === 'hostname' ? 'ok' : 'neutral'}
                >
                  {inventory?.settings.privateDnsMode === 'hostname'
                    ? inventory.settings.privateDnsSpecifier
                    : inventory?.settings.privateDnsMode ?? 'Tidak diketahui'}
                </DmBadge>
              }
            />

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(['adguard', 'cloudflare', 'quad9'] as const).map((id) => {
                const p = PRIVATE_DNS_PRESETS[id];
                return (
                  <button
                    key={id}
                    type="button"
                    disabled={busy || disconnectedNative}
                    onClick={() =>
                      void runProfile(
                        `dns_${id}`,
                        `Private DNS: ${p.name}`,
                        () => buildPrivateDnsOperations(id),
                        () => `Private DNS diubah ke ${p.hostname}`,
                      )
                    }
                    className="rounded-2xl border border-line bg-well p-3 text-left transition hover:border-brand/60 disabled:opacity-45"
                  >
                    <div className="text-xs font-semibold text-ink">{p.name}</div>
                    <code className="mt-0.5 block break-all text-[11px] text-brand-ink">
                      {p.hostname}
                    </code>
                    <div className="mt-1 text-[11px] text-muted">{p.desc}</div>
                  </button>
                );
              })}
              <button
                type="button"
                disabled={busy || disconnectedNative}
                onClick={() =>
                  void runProfile(
                    'dns_off',
                    'Matikan Private DNS',
                    () => buildPrivateDnsOperations('off'),
                    () => 'Private DNS dimatikan (off).',
                  )
                }
                className="rounded-2xl border border-line bg-well p-3 text-left transition hover:border-line-strong disabled:opacity-45"
              >
                <div className="text-xs font-semibold text-ink">Matikan (off)</div>
                <div className="mt-1 text-[11px] text-muted">
                  Kembali memakai DNS standar operator/router.
                </div>
              </button>
            </div>

            <div className="flex gap-2 pt-1">
              <input
                value={customDns}
                onChange={(e) => setCustomDns(e.target.value)}
                placeholder="Hostname kustom (mis. xxx.dns.nextdns.io)"
                className="min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink"
              />
              <DmButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy || disconnectedNative || !customDns.trim()}
                onClick={() =>
                  void runProfile(
                    'dns_custom',
                    'Private DNS kustom',
                    () => buildPrivateDnsOperations('custom' as PrivateDnsPresetId, customDns),
                    () => `Private DNS diubah ke ${customDns.trim()}`,
                  )
                }
              >
                Pasang
              </DmButton>
            </div>
          </DmCard>

          <DmCard className="space-y-3">
            <DmSectionHeader
              title="Skala animasi UI"
              right={
                <DmBadge tone="neutral">
                  {inventory?.settings.windowAnimationScale ?? '1.0'}x
                </DmBadge>
              }
            />
            <div className="grid grid-cols-4 gap-2 text-xs">
              {(['0', '0.25', '0.5', '1.0'] as const).map((scale) => (
                <button
                  key={scale}
                  type="button"
                  disabled={busy || disconnectedNative}
                  onClick={() =>
                    void runProfile(
                      `anim_${scale}`,
                      `Skala Animasi ${scale}x`,
                      () => buildAnimationScaleOperations(scale),
                      () => `Skala animasi diatur ke ${scale}x.`,
                    )
                  }
                  className="rounded-xl border border-line bg-well py-2.5 font-bold text-ink transition hover:border-brand disabled:opacity-45"
                >
                  {scale === '0' ? 'Mati (0x)' : `${scale}x`}
                </button>
              ))}
            </div>
            {busy && (
              <div className="flex items-center gap-1.5 text-xs text-brand-ink">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                <span>Menerapkan perubahan...</span>
              </div>
            )}
          </DmCard>

          {/* DPI & resolusi dengan pengembalian otomatis 15 detik */}
          <DmCard className="space-y-3">
            <DmSectionHeader
              title="DPI & resolusi"
              subtitle="Jika tidak dikonfirmasi dalam 15 detik, Kakas otomatis mengembalikan DPI awal agar layar tidak macet."
              right={
                displayMetrics ? (
                  <DmBadge tone="neutral">
                    DPI {displayMetrics.overrideDensity ?? displayMetrics.physicalDensity}
                  </DmBadge>
                ) : (
                  <Monitor className="h-4 w-4 text-brand-ink" />
                )
              }
            />
            <div className="grid grid-cols-4 gap-2 text-xs">
              {[400, 440, 480, 520].map((dpi) => (
                <button
                  key={dpi}
                  type="button"
                  disabled={busy || disconnectedNative}
                  onClick={() => void applyTempDensity(dpi)}
                  className="rounded-xl border border-line bg-well py-2 font-bold text-ink transition hover:border-brand disabled:opacity-45"
                >
                  {dpi} dpi
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <input
                value={customDpi}
                onChange={(e) => setCustomDpi(e.target.value)}
                inputMode="numeric"
                placeholder="DPI kustom (120–720)"
                className="min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink"
              />
              <DmButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy || disconnectedNative || !customDpi}
                onClick={() => {
                  const dpi = Number(customDpi.trim());
                  if (!Number.isInteger(dpi) || dpi < 120 || dpi > 720) {
                    onActionError('DPI harus angka bulat antara 120–720.');
                    return;
                  }
                  void applyTempDensity(dpi);
                }}
              >
                Tes DPI
              </DmButton>
              <DmButton
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy || disconnectedNative}
                onClick={() => void resetDisplay()}
              >
                Reset ke asli
              </DmButton>
            </div>
          </DmCard>

          {/* Anti-iklan & telemetri sistem */}
          <DmCard className="space-y-3">
            <DmSectionHeader
              title="Anti-iklan & telemetri sistem"
              subtitle="Kurangi iklan sistem dan saran jaringan otomatis; opsi OEM dilabeli secara terpisah."
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="rounded-2xl border border-line bg-well p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">Rekomendasi jaringan Android</span>
                  <DmBadge tone="neutral" className={INFO_BADGE}>
                    Universal
                  </DmBadge>
                </div>
                <p className="mt-1 text-[11px] text-muted">
                  Menonaktifkan <code>network_recommendations_enabled</code>.
                </p>
                <div className="mt-2.5 flex gap-2">
                  <DmButton
                    type="button"
                    size="sm"
                    variant="primary"
                    className="flex-1"
                    disabled={busy || disconnectedNative}
                    onClick={() =>
                      void runProfile(
                        'ad_netrec_off',
                        'Matikan rekomendasi jaringan',
                        () => buildAdTelemetryOperations('universal', true),
                        () => 'Rekomendasi jaringan Android dimatikan.',
                      )
                    }
                  >
                    Matikan
                  </DmButton>
                  <DmButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy || disconnectedNative}
                    onClick={() =>
                      void runProfile(
                        'ad_netrec_on',
                        'Aktifkan rekomendasi jaringan',
                        () => buildAdTelemetryOperations('universal', false),
                        () => 'Rekomendasi jaringan dikembalikan.',
                      )
                    }
                  >
                    Kembalikan
                  </DmButton>
                </div>
              </div>

              <div className="rounded-2xl border border-warn/40 bg-warn-tint p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">Iklan personalisasi HyperOS</span>
                  <DmBadge tone="amber">Khusus Xiaomi / HyperOS</DmBadge>
                </div>
                <p className="mt-1 text-[11px] text-muted">
                  Mengatur <code>personalized_ad_enabled=0</code> pada Xiaomi/POCO/Redmi.
                </p>
                <div className="mt-2.5 flex gap-2">
                  <DmButton
                    type="button"
                    size="sm"
                    variant="amber"
                    className="flex-1"
                    disabled={busy || disconnectedNative}
                    onClick={() =>
                      void runProfile(
                        'ad_miui_off',
                        'Matikan Personalized Ads HyperOS',
                        () => buildAdTelemetryOperations('xiaomi_hyperos', true),
                        () => 'Iklan personalisasi HyperOS dimatikan.',
                      )
                    }
                  >
                    Matikan
                  </DmButton>
                  <DmButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={busy || disconnectedNative}
                    onClick={() =>
                      void runProfile(
                        'ad_miui_on',
                        'Aktifkan Personalized Ads HyperOS',
                        () => buildAdTelemetryOperations('xiaomi_hyperos', false),
                        () => 'Iklan personalisasi HyperOS dikembalikan.',
                      )
                    }
                  >
                    Kembalikan
                  </DmButton>
                </div>
              </div>
            </div>
          </DmCard>

          <DmBottomSheet
            open={revertCountdown !== null}
            onClose={() => void resetDisplay()}
            title="Konfirmasi DPI baru"
            badge={`Kembali otomatis ${revertCountdown ?? 0} dtk`}
            tone="amber"
            footer={
              <>
                <DmButton
                  type="button"
                  variant="secondary"
                  className="flex-1"
                  onClick={() => void resetDisplay()}
                >
                  Kembalikan
                </DmButton>
                <DmButton
                  type="button"
                  variant="primary"
                  className="flex-1"
                  onClick={() => void confirmDisplayChange()}
                >
                  Simpan DPI
                </DmButton>
              </>
            }
          >
            DPI akan dikembalikan otomatis ke setelan pabrik dalam{' '}
            <strong className="text-warn-ink">{revertCountdown} detik</strong>.
          </DmBottomSheet>
        </div>
      )}

      {pendingBulk && (
        <ConfirmAppsSheet
          open
          onClose={() => setPendingBulk(null)}
          title={bulkMeta[pendingBulk].title}
          badge={bulkMeta[pendingBulk].badge}
          tone={bulkMeta[pendingBulk].tone}
          description={bulkMeta[pendingBulk].description(bulkConfirmApps.length)}
          apps={bulkConfirmApps}
          confirmLabel={bulkMeta[pendingBulk].confirmLabel}
          confirmVariant={bulkMeta[pendingBulk].confirmVariant}
          busy={busy}
          onConfirm={() => {
            const action = pendingBulk;
            setPendingBulk(null);
            executeBulk(action);
          }}
        />
      )}
    </div>
  );
};
