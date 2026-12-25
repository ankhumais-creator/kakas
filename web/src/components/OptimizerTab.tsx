import React, { useEffect, useMemo, useState } from 'react';
import {
  Battery,
  Check,
  Cpu,
  Gamepad2,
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
} from '../logic/profileFeedback';
import {
  type BloatRiskTier,
  type BloatwareCatalogItem,
  buildAnimationScaleOperations,
  buildArtCompileOperations,
  buildDebloatOperations,
  buildGameModeOperations,
  matchInstalledBloatware,
} from '../logic/optimizer';
import { dozeModeOps } from '../logic/autopilot';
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
import { t } from '../logic/bahasa';

interface OptimizerTabProps {
  status: BridgeStatusResult | null;
  inventory: DeviceInventoryResult | null;
  progressText: string | null;
  onCaptureBaseline: () => Promise<void>;
  onApplied: () => Promise<void>;
  onActionSuccess: (msg: string) => void;
  onActionError: (msg: string) => void;
  onInspectApp?: (app: AppPackageInfo, meta?: BloatwareCatalogItem) => void;
  filterAwal?: 'Iklan';
}

const RISK_LABEL: Record<BloatRiskTier, string> = {
  Safe: t('Aman', 'Safe'),
  Moderate: t('Sedang', 'Moderate'),
  Caution: t('Hati-hati', 'Caution'),
};

type SubSection = 'debloat' | 'battery' | 'perf' | 'display';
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
  filterAwal,
}) => {
  const [section, setSection] = useState<SubSection>('debloat');
  const [busy, setBusy] = useState(false);

  // Debloat state
  const [riskFilter, setRiskFilter] = useState<'Semua' | 'Iklan' | BloatRiskTier>(filterAwal ?? 'Semua');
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

  // Tampilan state
  const [displayMetrics, setDisplayMetrics] = useState<DisplayMetrics | null>(null);
  const [customDpi, setCustomDpi] = useState('');
  const [revertCountdown, setRevertCountdown] = useState<number | null>(null);

  useEffect(() => {
    if (section !== 'display') return;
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
      onActionError(t('Waktunya habis. DPI otomatis dibalikin ke awal.', 'Time’s up. DPI went back to what it was.'));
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
      onActionSuccess(t('Perubahan DPI disimpan.', 'DPI change saved.'));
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
      onActionSuccess(t('Resolusi & DPI dibalikin ke setelan pabrik.', 'Resolution and DPI are back to factory defaults.'));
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
      matchedBloat.filter((item) => {
        if (riskFilter === 'Semua') return true;
        if (riskFilter === 'Iklan') return item.category === 'ads_telemetry';
        return item.risk === riskFilter;
      }),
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
        onActionError(t('Pilih minimal satu item dulu.', 'Pick at least one item first.'));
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
        aria-label={t(`Detail ${app.label}`, `Details for ${app.label}`)}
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
        t(`Bekukan Bloat (${selectedBloat.size} paket)`, `Freeze bloat (${selectedBloat.size} ${selectedBloat.size === 1 ? 'package' : 'packages'})`),
        () => buildDebloatOperations(Array.from(selectedBloat), 'freeze'),
        (ok, fail, sid) => t(`Debloat selesai: ${ok} dibekukan (${fail} gagal). Snapshot: ${sid}`, `Debloat done: ${ok} frozen (${fail} failed). Snapshot: ${sid}`),
      );
    } else if (action === 'uninstall') {
      void runProfile(
        'debloat_uninstall',
        t(`Uninstall Bloat (${selectedBloat.size} paket)`, `Uninstall bloat (${selectedBloat.size} ${selectedBloat.size === 1 ? 'package' : 'packages'})`),
        () => buildDebloatOperations(Array.from(selectedBloat), 'uninstall'),
        (ok, fail, sid) => t(`Uninstall selesai: ${ok} dihapus (${fail} gagal). Snapshot: ${sid}`, `Uninstall done: ${ok} removed (${fail} failed). Snapshot: ${sid}`),
      );
    } else if (action === 'restore') {
      void runProfile(
        'debloat_restore',
        t(`Pulihkan Bloat (${selectedBloat.size} paket)`, `Restore bloat (${selectedBloat.size} ${selectedBloat.size === 1 ? 'package' : 'packages'})`),
        () => buildDebloatOperations(Array.from(selectedBloat), 'restore', packages),
        (ok, fail) => t(`${ok} paket dipulihkan (${fail} gagal).`, `${ok} ${ok === 1 ? 'package' : 'packages'} restored (${fail} failed).`),
      );
    } else if (action === 'battery') {
      void runProfile(
        'battery_lock',
        t(`Batasi background (${selectedBatteryApps.size} aplikasi)`, `Background lock (${selectedBatteryApps.size} ${selectedBatteryApps.size === 1 ? 'app' : 'apps'})`),
        () =>
          Array.from(selectedBatteryApps).flatMap((pkg) =>
            dozeModeOps(pkg, 'restricted', getRpcTarget() !== 'local'),
          ),
        (ok, fail) => t(`Background dibatasi: ${ok} operasi sukses (${fail} gagal).`, `Background lock applied: ${ok} ${ok === 1 ? 'operation' : 'operations'} succeeded (${fail} failed).`),
      );
    } else {
      void runProfile(
        'art_compile',
        `ART Compile (${compileMode})`,
        () => buildArtCompileOperations(Array.from(selectedCompileApps), compileMode),
        (ok, fail) => t(`Kompilasi ART (${compileMode}): ${ok} sukses, ${fail} gagal.`, `ART compile (${compileMode}): ${ok} succeeded, ${fail} failed.`),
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
      title: t('Bekukan aplikasi?', 'Freeze apps?'),
      badge: t('Bekukan', 'Freeze'),
      tone: 'amber',
      confirmLabel: t('Ya, bekukan', 'Yes, freeze'),
      confirmVariant: 'primary',
      description: (n) => (
        <span>{t(<>
          Bekukan <strong className="text-warn-ink">{n} paket</strong> tanpa hapus data. Snapshot otomatis dibuat.
        </>, <>Freeze <strong className="text-warn-ink">{n} {n === 1 ? 'package' : 'packages'}</strong> without deleting data. A snapshot is saved automatically.</>)}</span>
      ),
    },
    uninstall: {
      title: 'Uninstall bloatware?',
      badge: t('Hapus dari User 0', 'Remove from user 0'),
      tone: 'red',
      confirmLabel: t('Ya, uninstall', 'Yes, uninstall'),
      confirmVariant: 'danger',
      description: (n) => (
        <span>{t(<>
          Hapus <strong className="text-danger-ink">{n} paket</strong> buat User 0 lewat{' '} <code>pm uninstall -k --user 0</code>. Snapshot otomatis dibuat. Aplikasi bawaan tetap bisa dibalikin lewat tombol <strong>Pulihkan</strong> atau tab <strong>Snapshot</strong>. Di Android 17+ tanpa root, aplikasi sistem otomatis dialihkan ke{' '} <strong>Bekukan</strong> (<code>disable-user</code> / <code>suspend</code>).
        </>, <>Remove <strong className="text-danger-ink">{n} {n === 1 ? 'package' : 'packages'}</strong> for user 0 with{' '} <code>pm uninstall -k --user 0</code>. A snapshot is saved automatically. You can still bring preinstalled apps back with the <strong>Restore</strong> button or the <strong>Snapshot</strong> tab. On Android 17+ without root, system apps are switched to{' '} <strong>Freeze</strong> (<code>disable-user</code> / <code>suspend</code>) instead.</>)}</span>
      ),
    },
    restore: {
      title: t('Pulihkan aplikasi?', 'Restore apps?'),
      badge: t('Pulihkan', 'Restore'),
      tone: 'ok',
      confirmLabel: t('Ya, pulihkan', 'Yes, restore'),
      confirmVariant: 'primary',
      description: (n) => (
        <span>{t(<>
          Pulihkan <strong className="text-ok-ink">{n} paket</strong> biar aktif lagi.
        </>, <>Restore <strong className="text-ok-ink">{n} {n === 1 ? 'package' : 'packages'}</strong> so they’re active again.</>)}</span>
      ),
    },
    battery: {
      title: t('Batasi background?', 'Limit background?'),
      badge: t('Bucket restricted', 'Restricted bucket'),
      tone: 'amber',
      confirmLabel: t('Ya, batasi', 'Yes, limit'),
      confirmVariant: 'amber',
      description: (n) => (
        <span>{t(<>
          Kunci <strong className="text-warn-ink">{n} aplikasi</strong> ke bucket restricted dan cabut izin RUN_ANY_IN_BACKGROUND + WAKE_LOCK.
        </>, <>Lock <strong className="text-warn-ink">{n} {n === 1 ? 'app' : 'apps'}</strong> into the restricted bucket and revoke RUN_ANY_IN_BACKGROUND + WAKE_LOCK.</>)}</span>
      ),
    },
    art: {
      title: t('Kompilasi ART?', 'Run ART compile?'),
      badge: t('Kompilasi ART', 'ART compile'),
      tone: 'lime',
      confirmLabel: t('Ya, kompilasi', 'Yes, compile'),
      confirmVariant: 'primary',
      description: (n) => (
        <span>{t(<>
          Kompilasi <strong className="text-brand-ink">{n} aplikasi</strong> pakai mode{' '} <code>{compileMode}</code>.
        </>, <>Compile <strong className="text-brand-ink">{n} {n === 1 ? 'app' : 'apps'}</strong> with{' '} <code>{compileMode}</code> mode.</>)}</span>
      ),
    },
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-line bg-surface p-1.5 shadow-[0_6px_20px_rgba(20,66,84,0.08)]">
        {[
          { id: 'debloat' as const, label: 'Debloat', icon: Trash2 },
          { id: 'battery' as const, label: t('Baterai', 'Battery'), icon: Battery },
          { id: 'perf' as const, label: t('Performa', 'Speed'), icon: Cpu },
          { id: 'display' as const, label: t('Tampilan', 'Display'), icon: Monitor },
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
            title={t(`Debloat pintar (${matchedBloat.length})`, `Smart debloat (${matchedBloat.length})`)}
            subtitle={t('Bekukan (matikan) aplikasi, atau uninstall buat User 0 lewat pm uninstall -k --user 0. Tetap bisa dipulihkan.', 'Freeze apps (turn them off), or uninstall them for user 0 with pm uninstall -k --user 0. You can restore them either way.')}
            right={
              <DmButton
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  const safeEnabled = filteredBloat
                    .filter((b) => b.risk === 'Safe' && b.isEnabled && !b.isUninstalled)
                    .map((b) => b.packageName);
                  setSelectedBloat(new Set(safeEnabled));
                }}
              >
                {t('Pilih yang aman', 'Select safe')}
              </DmButton>
            }
          />

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {(['Semua', 'Iklan', 'Safe', 'Moderate', 'Caution'] as const).map((tier) => (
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
                {tier === 'Semua' ? t('Semua', 'All') : tier === 'Iklan' ? t('Iklan', 'Ads') : RISK_LABEL[tier]}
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
                    ? t('Sambung HP lewat ADB dulu buat pindai bloatware yang terpasang.', 'Connect your phone over ADB first to scan for installed bloatware.')
                    : t('Nggak ada paket di kategori ini.', 'No packages in this category.')}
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
                          <DmBadge tone="red">{t('Dihapus (User 0)', 'Removed (user 0)')}</DmBadge>
                        ) : !item.isEnabled ? (
                          <DmBadge tone="amber">{t('Sudah dibekukan', 'Already frozen')}</DmBadge>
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
            >{t(<>
              Bekukan ({selectedBloat.size})
            </>, <>Freeze ({selectedBloat.size})</>)}</DmButton>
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
              {t('Pulihkan', 'Restore')}
            </DmButton>
          </div>
        </DmCard>
      )}

      {/* 2. Background & baterai */}
      {section === 'battery' && (
        <DmCard className="space-y-3">
          <DmSectionHeader
            title={t('Kontrol background & baterai', 'Background and battery control')}
            subtitle={t('Aplikasi terpilih dikunci ke bucket restricted. Izin RUN_ANY_IN_BACKGROUND dan WAKE_LOCK dicabut.', 'Selected apps get locked into the restricted bucket. Their RUN_ANY_IN_BACKGROUND and WAKE_LOCK permissions are revoked.')}
          />

          <div className="rounded-2xl border border-warn/40 bg-warn-tint p-3 text-xs text-warn-ink">
            <div className="flex items-start gap-2">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {t('Jangan dipakai buat WhatsApp, Telegram, atau alarm kalau kamu butuh notifikasi langsung.', 'Don’t use it on WhatsApp, Telegram, or alarms if you need instant notifications.')}
              </span>
            </div>
          </div>

          <input
            value={batterySearch}
            onChange={(e) => setBatterySearch(e.target.value)}
            placeholder={t('Cari aplikasi...', 'Search apps...')}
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
          >{t(<>
            Batasi background ({selectedBatteryApps.size} aplikasi)
          </>, <>Limit background ({selectedBatteryApps.size} {selectedBatteryApps.size === 1 ? 'app' : 'apps'})</>)}</DmButton>
        </DmCard>
      )}

      {/* 3. Kompilasi ART & Game Mode */}
      {section === 'perf' && (
        <div className="space-y-4">
          <DmCard className="space-y-3">
            <DmSectionHeader
              title={t('Kompilasi ART / AOT', 'ART / AOT compile')}
              subtitle={t('Kompilasi aplikasi prioritas ke kode native sebelum dibuka.', 'Compile your key apps to native code before you open them.')}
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
            >{t(<>
              Kompilasi ART ({selectedCompileApps.size} aplikasi)
            </>, <>Compile ART ({selectedCompileApps.size} {selectedCompileApps.size === 1 ? 'app' : 'apps'})</>)}</DmButton>
          </DmCard>

          <DmCard className="space-y-3">
            <DmSectionHeader
              title={t('Game Mode & downscale', 'Game Mode and downscale')}
              right={<Gamepad2 className="h-4 w-4 text-brand-ink" />}
            />

            <select
              value={gamePkg}
              onChange={(e) => setGamePkg(e.target.value)}
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-xs text-ink"
            >
              <option value="">{t('Pilih game atau aplikasi', 'Pick a game or app')}</option>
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
                  <option value="performance">{t('Performa', 'Performance')}</option>
                  <option value="battery">{t('Hemat baterai', 'Battery saver')}</option>
                  <option value="standard">{t('Standar', 'Standard')}</option>
                  <option value="reset">{t('Reset ke bawaan', 'Reset to default')}</option>
                </select>
              </div>
              <div>
                <div className="mb-1 text-[11px] font-semibold text-muted">
                  {t('Downscale GPU', 'GPU downscale')}
                </div>
                <select
                  value={gameDownscale}
                  disabled={gameMode === 'reset'}
                  onChange={(e) => setGameDownscale(e.target.value as 'none' | GameDownscaleValue)}
                  className="w-full rounded-xl border border-line bg-canvas px-2.5 py-2 text-ink disabled:opacity-45"
                >
                  <option value="none">{t('Tidak diubah', 'Unchanged')}</option>
                  <option value="0.9">{t('0.9x (Ringan)', '0.9x (light)')}</option>
                  <option value="0.8">{t('0.8x (Seimbang)', '0.8x (balanced)')}</option>
                  <option value="0.75">{t('0.75x (Stabil)', '0.75x (stable)')}</option>
                  <option value="0.7">{t('0.7x (Hemat GPU)', '0.7x (saves GPU)')}</option>
                  <option value="disable">{t('Nonaktif (ukuran asli)', 'Off (original size)')}</option>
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
                  (ok, fail) => t(`Game Mode diperbarui (${ok} sukses, ${fail} gagal).`, `Game Mode updated (${ok} succeeded, ${fail} failed).`),
                )
              }
            >
              {t('Terapkan Game Mode', 'Apply Game Mode')}
            </DmButton>
          </DmCard>
        </div>
      )}

      {/* 4. Tampilan: animasi & DPI */}
      {section === 'display' && (
        <div className="space-y-4">
          <DmCard className="space-y-3">
            <DmSectionHeader
              title={t('Skala animasi UI', 'UI animation scale')}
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
                      t(`Skala Animasi ${scale}x`, `Animation scale ${scale}x`),
                      () => buildAnimationScaleOperations(scale),
                      () => t(`Skala animasi diatur ke ${scale}x.`, `Animation scale set to ${scale}x.`),
                    )
                  }
                  className="rounded-xl border border-line bg-well py-2.5 font-bold text-ink transition hover:border-brand disabled:opacity-45"
                >
                  {scale === '0' ? t('Mati (0x)', 'Off (0x)') : `${scale}x`}
                </button>
              ))}
            </div>
            {busy && (
              <div className="flex items-center gap-1.5 text-xs text-brand-ink">
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                <span>{t('Menerapkan perubahan...', 'Applying changes...')}</span>
              </div>
            )}
          </DmCard>

          {/* DPI & resolusi dengan pengembalian otomatis 15 detik */}
          <DmCard className="space-y-3">
            <DmSectionHeader
              title={t('DPI & resolusi', 'DPI and resolution')}
              subtitle={t('Kalau nggak dikonfirmasi dalam 15 detik, Kakas balikin DPI awal biar layar nggak macet.', 'If you don’t confirm within 15 seconds, Kakas restores the old DPI so your screen doesn’t get stuck.')}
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
                placeholder={t('DPI kustom (120–720)', 'Custom DPI (120–720)')}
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
                    onActionError(t('DPI harus angka bulat 120–720.', 'DPI must be a whole number from 120 to 720.'));
                    return;
                  }
                  void applyTempDensity(dpi);
                }}
              >
                {t('Tes DPI', 'Test DPI')}
              </DmButton>
              <DmButton
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy || disconnectedNative}
                onClick={() => void resetDisplay()}
              >
                {t('Reset ke asli', 'Reset to original')}
              </DmButton>
            </div>
          </DmCard>

          <DmBottomSheet
            open={revertCountdown !== null}
            onClose={() => void resetDisplay()}
            title={t('Konfirmasi DPI baru', 'Confirm new DPI')}
            badge={t(`Balik otomatis ${revertCountdown ?? 0} dtk`, `Reverts in ${revertCountdown ?? 0} s`)}
            tone="amber"
            footer={
              <>
                <DmButton
                  type="button"
                  variant="secondary"
                  className="flex-1"
                  onClick={() => void resetDisplay()}
                >
                  {t('Balikin', 'Revert')}
                </DmButton>
                <DmButton
                  type="button"
                  variant="primary"
                  className="flex-1"
                  onClick={() => void confirmDisplayChange()}
                >
                  {t('Simpan DPI', 'Keep DPI')}
                </DmButton>
              </>
            }
          >{t(<>
            DPI bakal dibalikin otomatis ke setelan pabrik dalam{' '} <strong className="text-warn-ink">{revertCountdown} detik</strong>.
          </>, <>DPI goes back to the factory setting in{' '} <strong className="text-warn-ink">{revertCountdown} {revertCountdown === 1 ? 'second' : 'seconds'}</strong>.</>)}</DmBottomSheet>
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
