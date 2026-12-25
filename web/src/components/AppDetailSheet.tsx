import React, { useEffect, useState } from 'react';
import { BatteryCharging, ExternalLink, Lock, RotateCcw, Snowflake, Trash2, WifiOff } from 'lucide-react';
import type { AppInspectResult, AppPackageInfo } from '@shared/rpc';
import { KodokApi } from '../bridge/transport';
import type { BloatwareCatalogItem } from '../logic/optimizer';
import { AppIcon } from './AppIcon';
import { DmBadge, DmButton, LiteBottomSheet, RISK_LABEL } from './ui/KartuPrimitives';
import { t } from '../logic/bahasa';

interface AppDetailSheetProps {
  open: boolean;
  app: AppPackageInfo | null;
  catalogMeta?: BloatwareCatalogItem | null;
  busy?: boolean;
  onClose: () => void;
  onSingleAction?: (pkg: string, action: 'uninstall' | 'freeze' | 'restore') => void;
  /** Blokir internet per app. Tidak dirender kalau tidak diberikan. */
  firewall?: { blocked: boolean; label: string; busy?: boolean; onToggle: () => void };
  /** Mode baterai/Doze per app. Tidak dirender kalau tidak diberikan. */
  doze?: {
    mode: 'unrestricted' | 'optimized' | 'restricted' | null;
    busy?: boolean;
    onSetMode: (mode: 'unrestricted' | 'optimized' | 'restricted') => void;
  };
}

const DOZE_OPTIONS: Array<{ mode: 'unrestricted' | 'optimized' | 'restricted'; label: string }> = [
  { mode: 'unrestricted', label: t('Tanpa batas', 'Unrestricted') },
  { mode: 'optimized', label: t('Optimal', 'Optimized') },
  { mode: 'restricted', label: t('Dibatasi', 'Restricted') },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '-';
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const AppDetailSheet: React.FC<AppDetailSheetProps> = ({
  open,
  app,
  catalogMeta,
  busy = false,
  onClose,
  onSingleAction,
  firewall,
  doze,
}) => {
  const [inspect, setInspect] = useState<AppInspectResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [tanyaHapus, setTanyaHapus] = useState(false);

  useEffect(() => {
    setTanyaHapus(false);
    if (!open || !app) {
      setInspect(null);
      return;
    }
    let active = true;
    setLoading(true);
    KodokApi.appInspect(app.packageName)
      .then((res) => {
        if (active) setInspect(res);
      })
      .catch(() => {
        if (active) setInspect(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, app]);

  if (!app) return null;

  const isUninstalled = inspect?.isUninstalled ?? Boolean(app.isUninstalled);
  const isEnabled = inspect?.isEnabled ?? app.isEnabled;
  const isProtected = inspect?.isProtected ?? app.isProtected;

  return (
    <LiteBottomSheet
      open={open}
      onClose={onClose}
      title={app.label}
      badge={catalogMeta ? `${catalogMeta.vendor} · ${RISK_LABEL[catalogMeta.risk] ?? catalogMeta.risk}` : app.isSystem ? t('Aplikasi sistem', 'System app') : t('Aplikasi pengguna', 'User app')}
      tone={catalogMeta?.risk === 'Caution' ? 'amber' : 'default'}
    >
      <div className="space-y-3">
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-well p-3">
          <AppIcon packageName={app.packageName} label={app.label} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-ink">{app.label}</div>
            <code className="mt-0.5 block break-all text-[11px] text-muted">
              {app.packageName}
            </code>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {isProtected && (
                <DmBadge tone="outline">
                  <Lock className="h-3 w-3" />
                  <span>{t('Dilindungi', 'Protected')}</span>
                </DmBadge>
              )}
              {isUninstalled ? (
                <DmBadge tone="red">{t('Terhapus (User 0)', 'Removed (user 0)')}</DmBadge>
              ) : !isEnabled ? (
                <DmBadge tone="amber">{t('Dibekukan', 'Frozen')}</DmBadge>
              ) : (
                <DmBadge tone="ok">{t('Aktif', 'Active')}</DmBadge>
              )}
            </div>
          </div>
        </div>

        {catalogMeta && (
          <div className="rounded-2xl border border-line bg-sunken p-3 text-xs text-ink-2">
            {catalogMeta.description}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="rounded-2xl border border-line bg-well p-2.5">
            <div className="text-[11px] text-muted">{t('Versi', 'Version')}</div>
            <div className="mt-0.5 truncate font-semibold text-ink">
              {loading ? t('Memuat...', 'Loading...') : inspect ? `${inspect.versionName} (${inspect.versionCode})` : '-'}
            </div>
          </div>
          <div className="rounded-2xl border border-line bg-well p-2.5">
            <div className="text-[11px] text-muted">{t('Ukuran APK', 'APK size')}</div>
            <div className="mt-0.5 font-semibold text-ink">
              {loading ? t('Memuat...', 'Loading...') : inspect ? formatBytes(inspect.apkSizeBytes) : '-'}
            </div>
          </div>
          {inspect?.sourceDir && (
            <div className="col-span-2 rounded-2xl border border-line bg-well p-2.5">
              <div className="text-[11px] text-muted">{t('Lokasi paket', 'Package location')}</div>
              <code className="mt-0.5 block break-all text-[11px] text-muted-2">
                {inspect.sourceDir}
              </code>
            </div>
          )}
        </div>

        <DmButton
          type="button"
          variant="secondary"
          className="w-full"
          onClick={() => void KodokApi.openAppDetails(app.packageName)}
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>{t('Buka info aplikasi Android', 'Open Android app info')}</span>
        </DmButton>

        {firewall && (
          <div className="rounded-2xl border border-line bg-well p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                  <WifiOff className="h-3.5 w-3.5 text-warn-ink" />
                  <span>{t('Blokir internet', 'Block internet')}</span>
                  {firewall.blocked && <DmBadge tone="red">{t('Diblokir', 'Blocked')}</DmBadge>}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-muted">{firewall.label}</p>
              </div>
              <DmButton
                type="button"
                size="sm"
                variant={firewall.blocked ? 'primary' : 'secondary'}
                disabled={busy || firewall.busy || (isProtected && !firewall.blocked)}
                onClick={firewall.onToggle}
              >
                {firewall.blocked ? t('Buka blokir', 'Unblock') : t('Blokir', 'Block')}
              </DmButton>
            </div>
          </div>
        )}

        {doze && (
          <div className="rounded-2xl border border-line bg-well p-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
              <BatteryCharging className="h-3.5 w-3.5 text-brand-ink" />
              <span>{t('Baterai di latar belakang', 'Background battery')}</span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {DOZE_OPTIONS.map((opt) => (
                <DmButton
                  key={opt.mode}
                  type="button"
                  size="sm"
                  className="px-1 text-[11px]"
                  variant={doze.mode === opt.mode ? 'primary' : 'secondary'}
                  disabled={busy || doze.busy}
                  onClick={() => doze.onSetMode(opt.mode)}
                >
                  {opt.label}
                </DmButton>
              ))}
            </div>
          </div>
        )}

        {onSingleAction && !isProtected && (
          <div className="space-y-2 pt-1">
            {isUninstalled || !isEnabled ? (
              <DmButton
                type="button"
                variant="primary"
                className="w-full"
                disabled={busy}
                onClick={() => {
                  onClose();
                  onSingleAction(app.packageName, 'restore');
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{t('Pulihkan aplikasi', 'Restore app')}</span>
              </DmButton>
            ) : tanyaHapus ? (
              <div className="space-y-2 rounded-2xl border border-danger/40 bg-danger-tint p-3">
                <div className="text-xs font-bold text-ink">Uninstall {app.label}?</div>
                <p className="text-[11px] leading-relaxed text-muted">
                  {app.isSystem
                    ? t('Bisa dipulihkan lewat Snapshot. Di Android 17+ tanpa root, aplikasi sistem otomatis dibekukan, bukan dihapus.', 'You can restore it from Snapshot. On Android 17+ without root, system apps get frozen instead of removed.')
                    : t('Kalau mau dipakai lagi, pasang ulang dari Play Store atau file APK-nya.', 'To use it again, reinstall it from the Play Store or its APK file.')}
                </p>
                <div className="flex gap-2">
                  <DmButton
                    type="button"
                    variant="secondary"
                    className="flex-1"
                    onClick={() => setTanyaHapus(false)}
                  >
                    {t('Batal', 'Cancel')}
                  </DmButton>
                  <DmButton
                    type="button"
                    variant="danger"
                    className="flex-1"
                    disabled={busy}
                    onClick={() => {
                      onClose();
                      onSingleAction(app.packageName, 'uninstall');
                    }}
                  >
                    {t('Ya, uninstall', 'Yes, uninstall')}
                  </DmButton>
                </div>
              </div>
            ) : (
              <div className="flex gap-2">
                <DmButton
                  type="button"
                  variant="secondary"
                  className="flex-1"
                  disabled={busy}
                  onClick={() => {
                    onClose();
                    onSingleAction(app.packageName, 'freeze');
                  }}
                >
                  <Snowflake className="h-3.5 w-3.5" />
                  <span>{t('Bekukan', 'Freeze')}</span>
                </DmButton>
                <DmButton
                  type="button"
                  variant="danger"
                  className="flex-1"
                  disabled={busy}
                  onClick={() => setTanyaHapus(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Uninstall</span>
                </DmButton>
              </div>
            )}
          </div>
        )}
      </div>
    </LiteBottomSheet>
  );
};
