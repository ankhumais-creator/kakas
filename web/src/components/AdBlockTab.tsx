import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Globe, ShieldAlert, Sparkles } from 'lucide-react';
import type {
  BridgeStatusResult,
  DeviceInventoryResult,
  ProfileApplyParams,
} from '@shared/rpc';
import {
  PRIVATE_DNS_PRESETS,
  type PrivateDnsPresetId,
  buildAdTelemetryOperations,
  buildPrivateDnsOperations,
  buildQuickAdCleanOperations,
  matchInstalledBloatware,
} from '../logic/optimizer';
import { isAndroid17OrNewer } from '../logic/profileFeedback';
import { getKodokTransport } from '../bridge/transport';
import { type ConfirmAppItem, ConfirmAppsSheet } from './ConfirmAppsSheet';
import { DmBadge, DmButton, DmCard, DmChip, DmSectionHeader, cn } from './ui/KartuPrimitives';
import { PisauKakas } from './ui/PisauKakas';
import { t } from '../logic/bahasa';

interface AdBlockTabProps {
  status: BridgeStatusResult | null;
  inventory: DeviceInventoryResult | null;
  busy: boolean;
  progressText: string | null;
  onGoToConnection: () => void;
  onExecuteGatedProfile: (params: ProfileApplyParams, summary: string) => Promise<void>;
  onPilihSatuSatu: () => void;
}

export const AdBlockTab: React.FC<AdBlockTabProps> = ({
  status,
  inventory,
  busy,
  progressText,
  onGoToConnection,
  onExecuteGatedProfile,
  onPilihSatuSatu,
}) => {
  const [adActionMode, setAdActionMode] = useState<'uninstall' | 'freeze'>('uninstall');
  const userChoseActionRef = useRef(false);
  const [includeDns, setIncludeDns] = useState(true);
  const [includeFlags, setIncludeFlags] = useState(true);
  const [customDns, setCustomDns] = useState('');
  const [customDnsError, setCustomDnsError] = useState<string | null>(null);
  const [confirmQuickOpen, setConfirmQuickOpen] = useState(false);

  const packages = inventory?.packages ?? [];
  const isNative = getKodokTransport().isNative;
  const isConnected = !isNative || status?.state === 'connected';
  const isMiui = Boolean(status?.device.isMiuiOrHyperOs);
  const isAndroid17 = isAndroid17OrNewer(status?.device);

  useEffect(() => {
    if (isAndroid17 && !userChoseActionRef.current) {
      setAdActionMode('freeze');
    }
  }, [isAndroid17]);

  const matchedBloat = useMemo(() => matchInstalledBloatware(packages), [packages]);
  const adPackages = useMemo(
    () => matchedBloat.filter((item) => item.category === 'ads_telemetry'),
    [matchedBloat],
  );
  const activeAdPackages = useMemo(
    () => adPackages.filter((item) => item.isEnabled && !item.isUninstalled),
    [adPackages],
  );

  const quickPlan = useMemo(
    () =>
      buildQuickAdCleanOperations({
        packages,
        isMiuiOrHyperOs: isMiui,
        includePrivateDns: includeDns,
        dnsPreset: 'adguard',
        includeSystemFlags: includeFlags,
        adPackageAction: adActionMode,
      }),
    [packages, isMiui, includeDns, includeFlags, adActionMode],
  );

  const quickConfirmApps: ConfirmAppItem[] = useMemo(
    () =>
      quickPlan.adPackages.map((item) => ({
        packageName: item.packageName,
        label: item.title,
        subtitle: `${item.vendor} · ${item.packageName}`,
      })),
    [quickPlan.adPackages],
  );

  const quickExtraLines = useMemo(() => {
    const lines: string[] = [];
    if (quickPlan.dnsIncluded) {
      lines.push(t('Pasang Private DNS AdGuard (dns.adguard-dns.com)', 'Set AdGuard Private DNS (dns.adguard-dns.com)'));
    }
    if (quickPlan.flagsIncluded) {
      lines.push(t('Matikan rekomendasi jaringan Android', 'Turn off Android network recommendations'));
      if (isMiui) {
        lines.push(t('Matikan iklan personalisasi HyperOS (personalized_ad_enabled=0)', 'Turn off HyperOS personalized ads (personalized_ad_enabled=0)'));
      }
    }
    if (quickPlan.adPackages.length > 0) {
      lines.push(
        adActionMode === 'uninstall'
          ? t(`Hapus ${quickPlan.adPackages.length} paket adware dari User 0 (termasuk MSA kalau ada)`, `Remove ${quickPlan.adPackages.length} adware ${quickPlan.adPackages.length === 1 ? 'package' : 'packages'} for user 0 (MSA included if present)`)
          : t(`Bekukan sementara ${quickPlan.adPackages.length} paket adware`, `Freeze ${quickPlan.adPackages.length} adware ${quickPlan.adPackages.length === 1 ? 'package' : 'packages'} for now`),
      );
    }
    return lines;
  }, [quickPlan, isMiui, adActionMode]);

  const dnsMode = inventory?.settings.privateDnsMode;
  const dnsSpec = inventory?.settings.privateDnsSpecifier;
  const dnsBadgeText =
    dnsMode === 'hostname' && dnsSpec
      ? dnsSpec
      : dnsMode === 'off'
        ? t('Mati', 'Off')
        : dnsMode === 'opportunistic'
          ? t('Otomatis', 'Automatic')
          : dnsMode || t('Belum dipindai', 'Not scanned yet');

  const netRecOff = inventory?.settings.networkRecommendationsEnabled === '0';
  const hyperAdOff = inventory?.settings.personalizedAdEnabled === '0';

  return (
    <div className="space-y-4">
      {!isConnected && (
        <DmCard tone="amber">
          <div className="flex items-center gap-3">
            <PisauKakas className="h-16 w-16 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="font-dot text-sm text-ink">{t('Belum terhubung', 'Not connected')}</div>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-2">
                {t('Sambungkan Debugging nirkabel (Wireless debugging) sekali dulu biar Kakas bisa scan iklan & bloatware.', 'Connect Wireless debugging once so Kakas can scan for ads and bloatware.')}
              </p>
              <DmButton
                type="button"
                size="sm"
                variant="amber"
                className="mt-2"
                onClick={onGoToConnection}
              >
                {t('Hubungkan', 'Connect')}
              </DmButton>
            </div>
          </div>
        </DmCard>
      )}

      {progressText && (
        <div className="rounded-2xl bg-brand-tint px-3.5 py-2.5 text-xs text-brand-ink">
          {progressText}
        </div>
      )}

      {/* 1-Klik Bersihkan Iklan */}
      <DmCard tone="brand" className="space-y-3">
        <DmSectionHeader
          title={t('Bersihkan iklan sekali pencet', 'Clean up ads in one tap')}
          subtitle={t('Pasang AdGuard DNS, matikan flag iklan sistem, dan bersihkan paket seperti MSA HyperOS. Semuanya tercatat di 1 Snapshot aman.', 'Set up AdGuard DNS, turn off system ad flags, and clear out packages like HyperOS MSA. It’s all saved in one snapshot.')}
          right={
            <DmBadge tone={activeAdPackages.length > 0 ? 'amber' : 'ok'}>
              {activeAdPackages.length}{t(' adware aktif', ' active adware')}
            </DmBadge>
          }
        />

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-line bg-surface px-3 py-2.5 text-xs">
            <div className="pr-2">
              <div className="font-bold text-ink">{t('Pasang AdGuard DNS', 'Set up AdGuard DNS')}</div>
              <div className="text-[11px] text-muted">{t('Blokir domain iklan sistem & browser', 'Blocks system and browser ad domains')}</div>
            </div>
            <input
              type="checkbox"
              checked={includeDns}
              onChange={(e) => setIncludeDns(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-brand"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-line bg-surface px-3 py-2.5 text-xs">
            <div className="pr-2">
              <div className="font-bold text-ink">{t('Matikan flag iklan OS', 'Turn off OS ad flags')}</div>
              <div className="text-[11px] text-muted">
                {isMiui ? t('Personalisasi HyperOS + rekomendasi jaringan', 'HyperOS ads + network recommendations') : t('Rekomendasi jaringan Android', 'Android network recommendations')}
              </div>
            </div>
            <input
              type="checkbox"
              checked={includeFlags}
              onChange={(e) => setIncludeFlags(e.target.checked)}
              className="h-5 w-5 shrink-0 accent-brand"
            />
          </label>
        </div>

        <div className="space-y-1.5 rounded-2xl border border-line bg-surface px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-ink-2">{t('Aksi buat paket adware (MSA, dll)', 'Action for adware packages (like MSA)')}</span>
            <div className="flex gap-1.5">
              <DmChip
                active={adActionMode === 'uninstall'}
                onClick={() => {
                  userChoseActionRef.current = true;
                  setAdActionMode('uninstall');
                }}
              >
                Uninstall User 0
              </DmChip>
              <DmChip
                active={adActionMode === 'freeze'}
                onClick={() => {
                  userChoseActionRef.current = true;
                  setAdActionMode('freeze');
                }}
              >
                {t('Bekukan aja', 'Just freeze')}
              </DmChip>
            </div>
          </div>
        </div>

        <DmButton
          type="button"
          variant="primary"
          size="lg"
          className="w-full"
          disabled={busy || !isConnected || quickPlan.operations.length === 0}
          onClick={() => setConfirmQuickOpen(true)}
        >
          <Sparkles className="h-4 w-4" />
          <span>{t(<>
            Bersihkan iklan sekarang ({quickPlan.operations.length} aksi)
          </>, <>Clean up ads now ({quickPlan.operations.length} {quickPlan.operations.length === 1 ? 'action' : 'actions'})</>)}</span>
        </DmButton>
        <DmButton
          type="button"
          variant="ghost"
          size="sm"
          className="w-full"
          disabled={adPackages.length === 0}
          onClick={onPilihSatuSatu}
        >{t(<>
          Pilih satu-satu ({adPackages.length})
        </>, <>Pick one by one ({adPackages.length})</>)}</DmButton>
      </DmCard>

      {/* Private DNS 1-Klik */}
      <DmCard className="space-y-3">
        <DmSectionHeader
          title={t('Private DNS anti-iklan', 'Ad-blocking Private DNS')}
          right={<DmBadge tone={dnsMode === 'hostname' ? 'ok' : 'neutral'}>{dnsBadgeText}</DmBadge>}
        />

        <div className="grid grid-cols-2 gap-2">
          {(['adguard', 'cloudflare', 'quad9'] as const).map((id) => {
            const p = PRIVATE_DNS_PRESETS[id];
            const active = dnsMode === 'hostname' && dnsSpec === p.hostname;
            return (
              <button
                key={id}
                type="button"
                disabled={busy || !isConnected}
                onClick={() =>
                  void onExecuteGatedProfile(
                    {
                      profileId: `dns_${id}`,
                      profileName: `Private DNS: ${p.name}`,
                      operations: buildPrivateDnsOperations(id),
                    },
                    t(`Pasang Private DNS ${p.name} (${p.hostname})`, `Set Private DNS to ${p.name} (${p.hostname})`),
                  )
                }
                className={cn(
                  'rounded-2xl border p-3 text-left transition active:scale-[0.98] disabled:opacity-45',
                  active
                    ? 'border-brand bg-brand-tint'
                    : 'border-line bg-well hover:border-brand/60',
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[13px] font-bold text-ink">{p.name}</span>
                  <Globe className="h-3.5 w-3.5 shrink-0 text-brand-ink" />
                </div>
                <code className="mt-0.5 block truncate text-[11px] text-brand-ink">
                  {p.hostname}
                </code>
              </button>
            );
          })}
          <button
            type="button"
            disabled={busy || !isConnected}
            onClick={() =>
              void onExecuteGatedProfile(
                {
                  profileId: 'dns_off',
                  profileName: t('Matikan Private DNS', 'Turn off Private DNS'),
                  operations: buildPrivateDnsOperations('off'),
                },
                t('Matikan Private DNS (balik ke bawaan)', 'Turn off Private DNS (back to default)'),
              )
            }
            className="rounded-2xl border border-line bg-well p-3 text-left transition hover:border-line-strong active:scale-[0.98] disabled:opacity-45"
          >
            <div className="text-[13px] font-bold text-ink">{t('Matikan (Off)', 'Turn off')}</div>
            <div className="mt-0.5 text-[11px] text-muted">{t('DNS standar operator/Wi-Fi', 'Your carrier or Wi-Fi DNS')}</div>
          </button>
        </div>

        <div className="flex gap-2">
          <input
            value={customDns}
            onChange={(e) => {
              setCustomDns(e.target.value);
              if (customDnsError) setCustomDnsError(null);
            }}
            placeholder={t('DNS kustom (mis. xxx.dns.nextdns.io)', 'Custom DNS (e.g. xxx.dns.nextdns.io)')}
            className="min-w-0 flex-1 rounded-2xl border border-line bg-canvas px-3.5 py-2 text-[13px] text-ink focus:border-brand focus:outline-none"
          />
          <DmButton
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy || !isConnected || !customDns.trim()}
            onClick={() => {
              try {
                const ops = buildPrivateDnsOperations('custom' as PrivateDnsPresetId, customDns);
                setCustomDnsError(null);
                void onExecuteGatedProfile(
                  {
                    profileId: 'dns_custom',
                    profileName: `Private DNS: ${customDns.trim()}`,
                    operations: ops,
                  },
                  t(`Pasang Private DNS kustom (${customDns.trim()})`, `Set custom Private DNS (${customDns.trim()})`),
                );
              } catch (e) {
                setCustomDnsError(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            {t('Pasang', 'Set')}
          </DmButton>
        </div>
        {customDnsError && (
          <p className="text-xs font-semibold text-danger-ink">{customDnsError}</p>
        )}
      </DmCard>

      {/* Flag Iklan Sistem (Live Status) */}
      <DmCard className="space-y-3">
        <DmSectionHeader title={t('Iklan & telemetri sistem', 'System ads and telemetry')} />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-2xl border border-line bg-well p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-ink">{t('Rekomendasi jaringan', 'Network recommendations')}</span>
              <DmBadge tone={netRecOff ? 'ok' : 'neutral'}>
                {netRecOff ? t('Mati (aman)', 'Off (safe)') : t('Aktif', 'On')}
              </DmBadge>
            </div>
            <p className="mt-1 text-[11px] text-muted">
              Universal Android (<code>network_recommendations_enabled</code>)
            </p>
            <div className="mt-2.5 flex gap-2">
              <DmButton
                type="button"
                size="sm"
                variant="primary"
                className="flex-1"
                disabled={busy || !isConnected}
                onClick={() =>
                  void onExecuteGatedProfile(
                    {
                      profileId: 'ad_netrec_off',
                      profileName: t('Matikan rekomendasi jaringan', 'Turn off network recommendations'),
                      operations: buildAdTelemetryOperations('universal', true),
                    },
                    t('Matikan flag rekomendasi jaringan Android', 'Turn off the Android network recommendations flag'),
                  )
                }
              >
                {t('Matikan', 'Turn off')}
              </DmButton>
              <DmButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy || !isConnected}
                onClick={() =>
                  void onExecuteGatedProfile(
                    {
                      profileId: 'ad_netrec_on',
                      profileName: t('Balikin rekomendasi jaringan', 'Restore network recommendations'),
                      operations: buildAdTelemetryOperations('universal', false),
                    },
                    t('Balikin flag rekomendasi jaringan', 'Restore the network recommendations flag'),
                  )
                }
              >
                Default
              </DmButton>
            </div>
          </div>

          <div className="rounded-2xl border border-warn/50 bg-warn-tint p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-ink">{t('Iklan HyperOS / MIUI', 'HyperOS / MIUI ads')}</span>
              <DmBadge tone={hyperAdOff ? 'ok' : isMiui ? 'amber' : 'info'}>
                {hyperAdOff ? t('Mati (aman)', 'Off (safe)') : isMiui ? t('Aktif', 'On') : t('Khusus Xiaomi', 'Xiaomi only')}
              </DmBadge>
            </div>
            <p className="mt-1 text-[11px] text-muted">{t(<>
              Khusus Xiaomi/POCO/Redmi (<code>personalized_ad_enabled</code>)
            </>, <>Xiaomi/POCO/Redmi only (<code>personalized_ad_enabled</code>)</>)}</p>
            <div className="mt-2.5 flex gap-2">
              <DmButton
                type="button"
                size="sm"
                variant="amber"
                className="flex-1"
                disabled={busy || !isConnected}
                onClick={() =>
                  void onExecuteGatedProfile(
                    {
                      profileId: 'ad_miui_off',
                      profileName: t('Matikan iklan personalisasi HyperOS', 'Turn off HyperOS personalized ads'),
                      operations: buildAdTelemetryOperations('xiaomi_hyperos', true),
                    },
                    t('Matikan personalized_ad_enabled di HyperOS/MIUI', 'Turn off personalized_ad_enabled on HyperOS/MIUI'),
                  )
                }
              >
                {t('Matikan', 'Turn off')}
              </DmButton>
              <DmButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy || !isConnected}
                onClick={() =>
                  void onExecuteGatedProfile(
                    {
                      profileId: 'ad_miui_on',
                      profileName: t('Balikin iklan HyperOS', 'Restore HyperOS ads'),
                      operations: buildAdTelemetryOperations('xiaomi_hyperos', false),
                    },
                    t('Balikin personalized_ad_enabled ke bawaan', 'Restore personalized_ad_enabled to default'),
                  )
                }
              >
                Default
              </DmButton>
            </div>
          </div>
        </div>
      </DmCard>

      {/* Honest Non-Root Notice */}
      <DmCard tone="muted">
        <div className="flex items-start gap-2.5 text-xs leading-relaxed text-muted-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
          <div>{t(<>
            <strong className="text-ink">Yang bisa diblokir tanpa root:</strong> Private DNS dan hapus{' '} <code>msa</code> bisa blokir iklan sistem HyperOS, browser, dan banyak banner di aplikasi lain. Tanpa root atau mod, iklan video di aplikasi resmi YouTube/TikTok/Instagram nggak bisa diblokir lewat DNS karena domainnya sama.
          </>, <><strong className="text-ink">What works without root:</strong> Private DNS plus removing{' '}
            <code>msa</code> blocks HyperOS system ads, browser ads, and lots of banners in other apps. Without root or a
            mod, DNS can’t block video ads inside the official YouTube/TikTok/Instagram apps. They use the same domain.</>)}</div>
        </div>
      </DmCard>

      <ConfirmAppsSheet
        open={confirmQuickOpen}
        onClose={() => setConfirmQuickOpen(false)}
        title={t('Konfirmasi bersihkan iklan', 'Confirm ad cleanup')}
        badge={adActionMode === 'uninstall' ? 'Uninstall User 0 + DNS' : t('Bekukan + DNS', 'Freeze + DNS')}
        tone="brand"
        description={
          <span>{t(<>
            Snapshot otomatis dibuat dulu sebelum jalan. Semua perubahan bisa dipulihkan sekali pencet.
            {adActionMode === 'uninstall' && ' Di Android 17+ tanpa root, aplikasi sistem otomatis dibekukan, bukan dihapus.'}
          </>, <>A snapshot is saved first. You can undo every change in one tap.
            {adActionMode === 'uninstall' && ' On Android 17+ without root, system apps are frozen instead of removed.'}</>)}</span>
        }
        apps={quickConfirmApps}
        extraLines={quickExtraLines}
        confirmLabel={t('Jalankan sekarang', 'Run now')}
        confirmVariant="primary"
        busy={busy}
        onConfirm={() => {
          setConfirmQuickOpen(false);
          void onExecuteGatedProfile(
            {
              profileId: 'quick_ad_clean',
              profileName: t('Bersihkan iklan sekali pencet', 'One-tap ad cleanup'),
              operations: quickPlan.operations,
            },
            t(`Membersihkan iklan (${quickPlan.operations.length} aksi${quickPlan.adPackages.length ? `, termasuk ${quickPlan.adPackages.length} paket adware` : ''})`, `Cleaning up ads (${quickPlan.operations.length} ${quickPlan.operations.length === 1 ? 'action' : 'actions'}${quickPlan.adPackages.length ? `, including ${quickPlan.adPackages.length} adware ${quickPlan.adPackages.length === 1 ? 'package' : 'packages'}` : ''})`),
          );
        }}
      />
    </div>
  );
};
