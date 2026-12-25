import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  EyeOff,
  Lock,
  Moon,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  AppCategory,
  AppPackageInfo,
  BridgeStatusResult,
  DeviceInventoryResult,
} from '@shared/rpc';
import {
  DUMBPHONE_PRESETS,
  type DumbphonePresetId,
  buildDumbphoneOperations,
  computeInitialWhitelist,
} from '../logic/dumbphone';
import { labelKategori } from '../logic/kategori';
import { KodokApi, getKodokTransport, getRpcTarget, isSilentRpcError } from '../bridge/transport';
import {
  DmBadge,
  DmBottomSheet,
  DmButton,
  DmCard,
  DmSectionHeader,
  cn,
} from './ui/Primitives';
import { PisauKakas } from './ui/PisauKakas';
import { t } from '../logic/bahasa';

interface DumbphoneTabProps {
  status: BridgeStatusResult | null;
  inventory: DeviceInventoryResult | null;
  loadingInventory: boolean;
  progressText: string | null;
  onCaptureBaseline: () => Promise<void>;
  onAppliedOrRolledBack: () => Promise<void>;
  onActionSuccess: (msg: string) => void;
  onActionError: (msg: string) => void;
}

const CATEGORY_FILTERS: Array<'Semua' | AppCategory> = [
  'Semua',
  'Sosmed',
  'Video',
  'Game',
  'Browser',
  'Chat',
  'Belanja',
  'Utilitas',
];

export const DumbphoneTab: React.FC<DumbphoneTabProps> = ({
  status,
  inventory,
  loadingInventory,
  progressText,
  onCaptureBaseline,
  onAppliedOrRolledBack,
  onActionSuccess,
  onActionError,
}) => {
  const [presetId, setPresetId] = useState<DumbphonePresetId>('strict');
  const [whitelist, setWhitelist] = useState<Set<string>>(new Set());
  const [grayscale, setGrayscale] = useState(true);
  const [disableAnimations, setDisableAnimations] = useState(true);
  const [restrictBackground, setRestrictBackground] = useState(true);
  const [includeSystemDistractions, setIncludeSystemDistractions] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Semua' | AppCategory>('Semua');
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [applying, setApplying] = useState(false);

  const packages = inventory?.packages ?? [];
  const initializedPresetRef = useRef<DumbphonePresetId | null>(null);

  useEffect(() => {
    if (packages.length === 0) return;
    if (initializedPresetRef.current === presetId) return;
    initializedPresetRef.current = presetId;
    setWhitelist(computeInitialWhitelist(packages, presetId));
    const preset = DUMBPHONE_PRESETS[presetId];
    setGrayscale(preset.grayscale);
    setDisableAnimations(preset.disableAnimations);
    setRestrictBackground(preset.restrictBackground);
  }, [packages, presetId]);

  const selectablePackages = useMemo(() => {
    return packages
      .filter((app) => {
        if (!app.isSystem) return true;
        return (
          app.category === 'Video' ||
          app.category === 'Browser' ||
          app.category === 'Game' ||
          app.category === 'Sosmed' ||
          app.isProtected
        );
      })
      .sort((a, b) => {
        if (a.isProtected !== b.isProtected) return a.isProtected ? 1 : -1;
        return a.label.localeCompare(b.label);
      });
  }, [packages]);

  const filteredPackages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return selectablePackages.filter((app) => {
      if (categoryFilter !== 'Semua' && app.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        app.label.toLowerCase().includes(q) ||
        app.packageName.toLowerCase().includes(q)
      );
    });
  }, [selectablePackages, search, categoryFilter]);

  const planPreview = useMemo(
    () =>
      buildDumbphoneOperations(packages, {
        presetId,
        whitelistPackages: whitelist,
        grayscale,
        disableAnimations,
        restrictBackground,
        includeSystemDistractions,
      }),
    [
      packages,
      presetId,
      whitelist,
      grayscale,
      disableAnimations,
      restrictBackground,
      includeSystemDistractions,
    ],
  );

  const togglePackage = (app: AppPackageInfo) => {
    if (app.isProtected) return;
    setWhitelist((prev) => {
      const next = new Set(prev);
      if (next.has(app.packageName)) next.delete(app.packageName);
      else next.add(app.packageName);
      return next;
    });
  };

  const handleApply = async () => {
    const startTarget = getRpcTarget();
    setApplying(true);
    setShowPreviewModal(false);
    try {
      await onCaptureBaseline();
      if (getRpcTarget() !== startTarget) return;
      const preset = DUMBPHONE_PRESETS[presetId];
      const res = await KodokApi.applyProfile({
        profileId: presetId,
        profileName: preset.name,
        operations: planPreview.operations,
      });
      if (getRpcTarget() !== startTarget) return;
      await onAppliedOrRolledBack();
      if (res.miuiSecurityBlocked) {
        onActionError(
          t('Sebagian aksi ditolak MIUI/HyperOS. Nyalakan "USB debugging (Security settings)" di Opsi Pengembang.', 'MIUI/HyperOS blocked some actions. Turn on "USB debugging (Security settings)" in Developer options.'),
        );
      } else {
        onActionSuccess(
          t(`${preset.name} aktif! ${res.appliedCount} aksi berhasil (${res.failedCount} gagal). Snapshot: ${res.snapshotId}`, `${preset.name} is on. ${res.appliedCount} ${res.appliedCount === 1 ? 'action' : 'actions'} done (${res.failedCount} failed). Snapshot: ${res.snapshotId}`),
        );
      }
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setApplying(false);
    }
  };

  const handleRollback = async () => {
    const startTarget = getRpcTarget();
    setApplying(true);
    try {
      const res = await KodokApi.rollbackProfile();
      if (getRpcTarget() !== startTarget) return;
      await onAppliedOrRolledBack();
      onActionSuccess(
        t(`Mode normal pulih! ${res.restoredCount} item dibalikin (${res.failedCount} gagal).`, `Back to normal. ${res.restoredCount} ${res.restoredCount === 1 ? 'item' : 'items'} restored (${res.failedCount} failed).`),
      );
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setApplying(false);
    }
  };

  const isNative = getKodokTransport().kind !== 'preview';
  const isDumbphoneActive = Boolean(
    status?.activeSnapshotId &&
      (!status.activeProfileId ||
        ['strict', 'deep_work', 'night_detox', 'imported_preset'].includes(status.activeProfileId)),
  );
  const disabledNowCount = packages.filter((p) => !p.isEnabled).length;
  const isGrayscaleNow = inventory?.settings.daltonizerEnabled === '1';

  return (
    <div className="space-y-4">
      {/* Active Dumbphone Banner */}
      {isDumbphoneActive && status?.activeSnapshotId && (
        <DmCard tone="ok">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-ok-ink" />
                <span className="font-dot text-sm text-ok-ink">
                  {t('Mode Dumbphone aktif', 'Dumbphone mode is on')}
                </span>
              </div>
              <p className="mt-1 text-sm font-semibold text-ink">{t(<>
                {disabledNowCount} aplikasi dibekukan · Layar {isGrayscaleNow ? 'monokrom' : 'berwarna'}
              </>, <>{disabledNowCount} {disabledNowCount === 1 ? 'app' : 'apps'} frozen · Screen {isGrayscaleNow ? 'monochrome' : 'in color'}</>)}</p>
              <p className="mt-0.5 text-[11px] text-muted">
                Snapshot: <code className="break-all">{status.activeSnapshotId}</code>{t(' (data tetap utuh)', ' (your data stays)')}
              </p>
            </div>
            <DmButton
              type="button"
              variant="primary"
              disabled={applying}
              onClick={() => void handleRollback()}
            >
              <RotateCcw className="h-4 w-4" />
              <span>{t('Keluar & Pulihkan', 'Exit and restore')}</span>
            </DmButton>
          </div>
        </DmCard>
      )}

      {/* Preset Selector */}
      <DmCard>
        <DmSectionHeader
          title={t('Pilih preset fokus', 'Pick a focus preset')}
          right={
            loadingInventory ? (
              <DmBadge tone="neutral">{t('Memuat paket...', 'Loading packages...')}</DmBadge>
            ) : (
              <DmBadge tone="neutral">Universal</DmBadge>
            )
          }
        />
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {(Object.keys(DUMBPHONE_PRESETS) as DumbphonePresetId[]).map((id) => {
            const p = DUMBPHONE_PRESETS[id];
            const selected = presetId === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setPresetId(id)}
                className={cn(
                  'rounded-2xl border p-3 text-left transition active:scale-[0.98]',
                  selected
                    ? 'border-brand bg-brand-tint'
                    : 'border-line bg-well hover:border-line-strong',
                )}
              >
                <div className="flex items-center justify-between">
                  <span className="font-dot text-sm text-ink">
                    {p.name}
                  </span>
                  {id === 'strict' ? (
                    <Moon className="h-3.5 w-3.5 text-brand-ink" />
                  ) : id === 'deep_work' ? (
                    <Zap className="h-3.5 w-3.5 text-warn-ink" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-ink-2" />
                  )}
                </div>
                <p className="mt-1.5 text-[11px] leading-snug text-muted">{p.tagline}</p>
              </button>
            );
          })}
        </div>
      </DmCard>

      {/* System Toggles */}
      <DmCard>
        <DmSectionHeader title={t('Efek sistem', 'System effects')} />
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
          {[
            {
              label: t('Layar monokrom (grayscale)', 'Monochrome screen (grayscale)'),
              desc: t('Hilangkan warna yang bikin betah scroll', 'Removes the colors that keep you scrolling'),
              checked: grayscale,
              onChange: setGrayscale,
            },
            {
              label: t('Matikan animasi (0x)', 'Turn off animations (0x)'),
              desc: t('Transisi instan tanpa efek', 'Instant transitions, no effects'),
              checked: disableAnimations,
              onChange: setDisableAnimations,
            },
            {
              label: t('Batasi background (restricted)', 'Limit background (restricted)'),
              desc: t('Standby bucket ketat buat aplikasi yang tetap aktif', 'A strict standby bucket for apps that stay on'),
              checked: restrictBackground,
              onChange: setRestrictBackground,
            },
            {
              label: t('Bekukan Browser/YouTube bawaan', 'Freeze preinstalled browser/YouTube'),
              desc: t('Ikut dibekukan. Hapus centang biar tetap aktif.', 'Frozen too. Uncheck to keep them on.'),
              checked: includeSystemDistractions,
              onChange: setIncludeSystemDistractions,
            },
          ].map((item) => (
            <label
              key={item.label}
              className="flex cursor-pointer items-center justify-between rounded-2xl border border-line bg-well px-3 py-2.5 text-xs"
            >
              <div className="pr-2">
                <div className="font-semibold text-ink">{item.label}</div>
                <div className="text-[11px] text-muted">{item.desc}</div>
              </div>
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => item.onChange(e.target.checked)}
                className="h-5 w-5 shrink-0 accent-brand"
              />
            </label>
          ))}
        </div>
      </DmCard>

      {/* Whitelist-First Picker */}
      <DmCard>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <DmSectionHeader
            title={t('Whitelist (centang = tetap aktif)', 'Whitelist (checked = stays on)')}
            subtitle={t(`Yang nggak dicentang bakal dibekukan. Total dibekukan: ${planPreview.packagesToFreeze.length} aplikasi.`, `Unchecked apps get frozen. Total to freeze: ${planPreview.packagesToFreeze.length} ${planPreview.packagesToFreeze.length === 1 ? 'app' : 'apps'}.`)}
          />
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Cari aplikasi...', 'Search apps...')}
              className="w-full rounded-xl border border-line bg-canvas py-1.5 pl-8 pr-3 text-xs text-ink placeholder:text-muted sm:w-48"
            />
          </div>
        </div>

        {/* Category Pills */}
        <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {CATEGORY_FILTERS.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={cn(
                'shrink-0 rounded-full border px-3 py-1 text-[11px] font-bold transition',
                categoryFilter === cat
                  ? 'border-brand bg-brand text-on-brand'
                  : 'border-line bg-well text-muted hover:text-ink',
              )}
            >
              {labelKategori(cat)}
            </button>
          ))}
        </div>

        {/* App List */}
        <div className="mt-3 max-h-80 space-y-1.5 overflow-y-auto pr-1">
          {filteredPackages.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong py-8 text-center text-xs text-muted">
              {!loadingInventory && (
                <PisauKakas className="h-16 w-16" />
              )}
              <span>
                {loadingInventory
                  ? t('Mengambil daftar aplikasi dari HP...', 'Getting the app list from your phone...')
                  : t('Nggak ada aplikasi yang cocok, atau sambung HP lewat ADB dulu.', 'No matching apps, or connect your phone over ADB first.')}
              </span>
            </div>
          ) : (
            filteredPackages.map((app) => {
              const keepOn = app.isProtected || whitelist.has(app.packageName);
              return (
                <button
                  key={app.packageName}
                  type="button"
                  disabled={app.isProtected}
                  onClick={() => togglePackage(app)}
                  className={cn(
                    'flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left transition',
                    app.isProtected
                      ? 'cursor-not-allowed border-line/60 bg-sunken opacity-75'
                      : keepOn
                        ? 'border-brand/45 bg-brand-tint'
                        : 'border-line bg-well hover:border-line-strong',
                  )}
                >
                  <div className="min-w-0 pr-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-ink">
                        {app.label}
                      </span>
                      <DmBadge tone="neutral">{labelKategori(app.category)}</DmBadge>
                      {!app.isEnabled && <DmBadge tone="amber">{t('Beku', 'Frozen')}</DmBadge>}
                    </div>
                    <code className="mt-0.5 block truncate text-[11px] text-muted">
                      {app.packageName}
                    </code>
                  </div>

                  <div className="shrink-0">
                    {app.isProtected ? (
                      <DmBadge tone="neutral">
                        <Lock className="h-3 w-3" />
                        <span>{t('Dilindungi', 'Protected')}</span>
                      </DmBadge>
                    ) : (
                      <div
                        className={cn(
                          'flex h-6 w-6 items-center justify-center rounded-md border',
                          keepOn
                            ? 'border-brand bg-brand text-on-brand'
                            : 'border-line-strong bg-canvas text-transparent',
                        )}
                      >
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      </div>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </DmCard>

      {/* Progress / Apply Bar */}
      {progressText && (
        <div className="rounded-2xl border border-brand/40 bg-brand-tint px-3 py-2 text-xs text-brand-ink">
          {progressText}
        </div>
      )}

      <DmCard className="sticky bottom-20 z-20 border-line bg-surface/95 p-3 shadow-[0_10px_30px_rgba(20,66,84,0.16)] backdrop-blur-md">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 text-xs">
            <div className="font-bold text-ink">{t(<>
              {planPreview.packagesToFreeze.length} beku · {planPreview.settingChangesCount} setelan ·{' '}
              {planPreview.bucketChangesCount} bucket
            </>, <>{planPreview.packagesToFreeze.length} frozen · {planPreview.settingChangesCount} {planPreview.settingChangesCount === 1 ? 'setting' : 'settings'} ·{' '}
              {planPreview.bucketChangesCount} {planPreview.bucketChangesCount === 1 ? 'bucket' : 'buckets'}</>)}</div>
            <div className="text-[11px] text-muted">
              {t('Snapshot otomatis dibuat sebelum jalan', 'A snapshot is saved before it runs')}
            </div>
          </div>
          <DmButton
            type="button"
            variant="primary"
            disabled={
              applying ||
              planPreview.operations.length === 0 ||
              (isNative && status?.state !== 'connected')
            }
            onClick={() => setShowPreviewModal(true)}
          >
            <Sparkles className="h-4 w-4" />
            <span>{applying ? t('Memproses...', 'Working...') : t('Aktifkan', 'Turn on')}</span>
          </DmButton>
        </div>
      </DmCard>

      {/* Pre-Flight Preview Bottom Sheet */}
      <DmBottomSheet
        open={showPreviewModal}
        onClose={() => setShowPreviewModal(false)}
        title={t(`Konfirmasi ${DUMBPHONE_PRESETS[presetId].name}`, `Confirm ${DUMBPHONE_PRESETS[presetId].name}`)}
        badge={t('Snapshot otomatis', 'Auto snapshot')}
        tone="lime"
        footer={
          <>
            <DmButton
              type="button"
              variant="secondary"
              className="flex-1"
              onClick={() => setShowPreviewModal(false)}
            >
              {t('Batal', 'Cancel')}
            </DmButton>
            <DmButton
              type="button"
              variant="primary"
              className="flex-1"
              onClick={() => void handleApply()}
            >
              {t('Jalankan', 'Run')}
            </DmButton>
          </>
        }
      >
        <p>{t('Kakas bakal simpan Snapshot kondisi sekarang sebelum jalan:', 'Before it runs, Kakas saves a snapshot of how things are now:')}</p>
        <ul className="mt-3 space-y-1.5 rounded-2xl border border-line bg-well p-3">
          <li>{t(<>
            • Bekukan sementara{' '} <strong className="text-brand-ink"> {planPreview.packagesToFreeze.length} aplikasi </strong>{' '} (aman, data nggak hilang)
          </>, <>• Temporarily freeze{' '} <strong className="text-brand-ink"> {planPreview.packagesToFreeze.length} {planPreview.packagesToFreeze.length === 1 ? 'app' : 'apps'} </strong>{' '} (safe, no data lost)</>)}</li>
          <li>{t(<>
            • Ubah{' '} <strong className="text-brand-ink"> {planPreview.settingChangesCount} pengaturan sistem </strong>{' '} (grayscale / animasi)
          </>, <>• Change{' '} <strong className="text-brand-ink"> {planPreview.settingChangesCount} system {planPreview.settingChangesCount === 1 ? 'setting' : 'settings'} </strong>{' '} (grayscale / animations)</>)}</li>
          <li>{t(<>
            • Batasi background{' '} <strong className="text-brand-ink"> {planPreview.bucketChangesCount} aplikasi whitelist </strong>
          </>, <>• Limit background for{' '} <strong className="text-brand-ink"> {planPreview.bucketChangesCount} whitelisted {planPreview.bucketChangesCount === 1 ? 'app' : 'apps'} </strong></>)}</li>
        </ul>
        {planPreview.packagesToFreeze.length > 0 && (
          <div className="mt-2 max-h-28 overflow-y-auto rounded-xl bg-canvas p-2.5 text-[11px] text-muted">
            {planPreview.packagesToFreeze.map((p) => p.label).join(', ')}
          </div>
        )}
      </DmBottomSheet>
    </div>
  );
};
