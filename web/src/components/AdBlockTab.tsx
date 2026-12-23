import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Globe, Info, ShieldAlert, Sparkles } from 'lucide-react';
import type {
  AppPackageInfo,
  BridgeStatusResult,
  DeviceInventoryResult,
  ProfileApplyParams,
} from '@shared/rpc';
import {
  type BloatwareCatalogItem,
  type MatchedBloatwareItem,
  PRIVATE_DNS_PRESETS,
  type PrivateDnsPresetId,
  buildAdTelemetryOperations,
  buildDebloatOperations,
  buildPrivateDnsOperations,
  buildQuickAdCleanOperations,
  matchInstalledBloatware,
} from '../logic/optimizer';
import { isAndroid17OrNewer } from '../logic/profileFeedback';
import { getKodokTransport } from '../bridge/transport';
import { AppIcon } from './AppIcon';
import { type ConfirmAppItem, ConfirmAppsSheet } from './ConfirmAppsSheet';
import { DmBadge, DmButton, DmCard, DmCheck, DmChip, DmSectionHeader, cn } from './ui/KartuPrimitives';
import { PisauKakas } from './ui/PisauKakas';

interface AdBlockTabProps {
  status: BridgeStatusResult | null;
  inventory: DeviceInventoryResult | null;
  busy: boolean;
  progressText: string | null;
  onGoToConnection: () => void;
  onInspectApp: (app: AppPackageInfo, meta?: BloatwareCatalogItem) => void;
  onExecuteGatedProfile: (params: ProfileApplyParams, summary: string) => Promise<void>;
}

export const AdBlockTab: React.FC<AdBlockTabProps> = ({
  status,
  inventory,
  busy,
  progressText,
  onGoToConnection,
  onInspectApp,
  onExecuteGatedProfile,
}) => {
  const [adActionMode, setAdActionMode] = useState<'uninstall' | 'freeze'>('uninstall');
  const userChoseActionRef = useRef(false);
  const [includeDns, setIncludeDns] = useState(true);
  const [includeFlags, setIncludeFlags] = useState(true);
  const [customDns, setCustomDns] = useState('');
  const [customDnsError, setCustomDnsError] = useState<string | null>(null);
  const [selectedAds, setSelectedAds] = useState<Set<string>>(new Set());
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
  const byPkg = useMemo(() => new Map(packages.map((p) => [p.packageName, p])), [packages]);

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
      lines.push('Pasang Private DNS AdGuard (dns.adguard-dns.com)');
    }
    if (quickPlan.flagsIncluded) {
      lines.push('Matikan rekomendasi jaringan Android');
      if (isMiui) {
        lines.push('Matikan iklan personalisasi HyperOS (personalized_ad_enabled=0)');
      }
    }
    if (quickPlan.adPackages.length > 0) {
      lines.push(
        adActionMode === 'uninstall'
          ? `Hapus User 0 untuk ${quickPlan.adPackages.length} paket adware (termasuk MSA jika ada)`
          : `Bekukan sementara ${quickPlan.adPackages.length} paket adware`,
      );
    }
    return lines;
  }, [quickPlan, isMiui, adActionMode]);

  const toggleAdPkg = (pkg: string) => {
    setSelectedAds((prev) => {
      const next = new Set(prev);
      if (next.has(pkg)) next.delete(pkg);
      else next.add(pkg);
      return next;
    });
  };

  const openDetailForMatched = (item: MatchedBloatwareItem) => {
    const pkgInfo: AppPackageInfo = byPkg.get(item.packageName) ?? {
      packageName: item.packageName,
      label: item.title,
      isSystem: item.isSystem,
      isEnabled: item.isEnabled,
      isUninstalled: item.isUninstalled,
      isProtected: false,
      category: 'Sistem',
    };
    onInspectApp(pkgInfo, item);
  };

  const dnsMode = inventory?.settings.privateDnsMode;
  const dnsSpec = inventory?.settings.privateDnsSpecifier;
  const dnsBadgeText =
    dnsMode === 'hostname' && dnsSpec
      ? dnsSpec
      : dnsMode === 'off'
        ? 'Mati'
        : dnsMode === 'opportunistic'
          ? 'Otomatis'
          : dnsMode || 'Belum dipindai';

  const netRecOff = inventory?.settings.networkRecommendationsEnabled === '0';
  const hyperAdOff = inventory?.settings.personalizedAdEnabled === '0';

  return (
    <div className="space-y-4">
      {!isConnected && (
        <DmCard tone="amber">
          <div className="flex items-center gap-3">
            <PisauKakas className="h-16 w-16 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="font-dot text-sm text-ink">Belum terhubung</div>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-2">
                Sambungkan Debugging nirkabel (Wireless Debugging) 1× dulu agar Kakas bisa memindai iklan &amp; bloatware.
              </p>
              <DmButton
                type="button"
                size="sm"
                variant="amber"
                className="mt-2"
                onClick={onGoToConnection}
              >
                Hubungkan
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
          title="Bersihkan iklan 1 klik"
          subtitle="Gabungkan AdGuard DNS, matikan flag iklan sistem, dan bersihkan paket pengiklan seperti MSA HyperOS dalam 1 snapshot aman."
          right={
            <DmBadge tone={activeAdPackages.length > 0 ? 'amber' : 'ok'}>
              {activeAdPackages.length} adware aktif
            </DmBadge>
          }
        />

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-line bg-surface px-3 py-2.5 text-xs">
            <div className="pr-2">
              <div className="font-bold text-ink">Pasang AdGuard DNS</div>
              <div className="text-[11px] text-muted">Blokir domain iklan sistem &amp; browser</div>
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
              <div className="font-bold text-ink">Matikan flag iklan OS</div>
              <div className="text-[11px] text-muted">
                {isMiui ? 'Personalisasi HyperOS + Universal' : 'Rekomendasi jaringan Android'}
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
            <span className="text-xs font-bold text-ink-2">Aksi untuk paket adware (MSA, dll)</span>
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
                Bekukan saja
              </DmChip>
            </div>
          </div>
          <p className="text-[11px] leading-snug text-muted">
            Pada Android 17+ / HyperOS 4 tanpa root, sistem membatasi uninstall aplikasi bawaan
            sehingga Kakas otomatis membekukannya (tetap aman &amp; bisa dipulihkan).
          </p>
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
          <span>
            Bersihkan iklan sekarang ({quickPlan.operations.length} aksi)
          </span>
        </DmButton>
      </DmCard>

      {/* Private DNS 1-Klik */}
      <DmCard className="space-y-3">
        <DmSectionHeader
          title="Private DNS anti-iklan"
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
                    `Memasang Private DNS ${p.name} (${p.hostname})`,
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
                  profileName: 'Matikan Private DNS',
                  operations: buildPrivateDnsOperations('off'),
                },
                'Mematikan Private DNS (kembali ke default)',
              )
            }
            className="rounded-2xl border border-line bg-well p-3 text-left transition hover:border-line-strong active:scale-[0.98] disabled:opacity-45"
          >
            <div className="text-[13px] font-bold text-ink">Matikan (Off)</div>
            <div className="mt-0.5 text-[11px] text-muted">DNS standar operator/Wi-Fi</div>
          </button>
        </div>

        <div className="flex gap-2">
          <input
            value={customDns}
            onChange={(e) => {
              setCustomDns(e.target.value);
              if (customDnsError) setCustomDnsError(null);
            }}
            placeholder="DNS kustom (mis. xxx.dns.nextdns.io)"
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
                  `Memasang Private DNS Custom (${customDns.trim()})`,
                );
              } catch (e) {
                setCustomDnsError(e instanceof Error ? e.message : String(e));
              }
            }}
          >
            Pasang
          </DmButton>
        </div>
        {customDnsError && (
          <p className="text-xs font-semibold text-danger-ink">{customDnsError}</p>
        )}
      </DmCard>

      {/* Flag Iklan Sistem (Live Status) */}
      <DmCard className="space-y-3">
        <DmSectionHeader title="Iklan & telemetri sistem" />
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="rounded-2xl border border-line bg-well p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-ink">Rekomendasi jaringan</span>
              <DmBadge tone={netRecOff ? 'ok' : 'neutral'}>
                {netRecOff ? 'Mati (aman)' : 'Aktif'}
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
                      profileName: 'Matikan rekomendasi jaringan',
                      operations: buildAdTelemetryOperations('universal', true),
                    },
                    'Mematikan flag rekomendasi jaringan Android',
                  )
                }
              >
                Matikan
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
                      profileName: 'Kembalikan rekomendasi jaringan',
                      operations: buildAdTelemetryOperations('universal', false),
                    },
                    'Mengembalikan flag rekomendasi jaringan',
                  )
                }
              >
                Default
              </DmButton>
            </div>
          </div>

          <div className="rounded-2xl border border-warn/50 bg-warn-tint p-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-ink">Iklan HyperOS / MIUI</span>
              <DmBadge tone={hyperAdOff ? 'ok' : isMiui ? 'amber' : 'info'}>
                {hyperAdOff ? 'Mati (aman)' : isMiui ? 'Aktif' : 'Khusus Xiaomi'}
              </DmBadge>
            </div>
            <p className="mt-1 text-[11px] text-muted">
              Khusus Xiaomi/POCO/Redmi (<code>personalized_ad_enabled</code>)
            </p>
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
                      profileName: 'Matikan iklan personalisasi HyperOS',
                      operations: buildAdTelemetryOperations('xiaomi_hyperos', true),
                    },
                    'Mematikan personalized_ad_enabled pada HyperOS/MIUI',
                  )
                }
              >
                Matikan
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
                      profileName: 'Kembalikan iklan HyperOS',
                      operations: buildAdTelemetryOperations('xiaomi_hyperos', false),
                    },
                    'Mengembalikan personalized_ad_enabled default',
                  )
                }
              >
                Default
              </DmButton>
            </div>
          </div>
        </div>
      </DmCard>

      {/* Paket Pengiklan Terdeteksi */}
      <DmCard className="space-y-3">
        <DmSectionHeader
          title={`Paket pengiklan terpasang (${adPackages.length})`}
          subtitle="Ketuk ikon (i) untuk detail aplikasi, atau centang untuk hapus/bekukan secara terpisah."
        />

        {adPackages.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line-strong py-6 text-center text-xs text-muted">
            {packages.length === 0
              ? 'Belum memindai perangkat.'
              : 'Tidak ada paket adware katalog yang terpasang di perangkat ini.'}
          </div>
        ) : (
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {adPackages.map((item) => {
              const checked = selectedAds.has(item.packageName);
              return (
                <div
                  key={item.packageName}
                  onClick={() => toggleAdPkg(item.packageName)}
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-2 rounded-2xl border p-2.5 transition',
                    checked
                      ? 'border-brand/50 bg-brand-tint'
                      : 'border-line bg-well hover:border-line-strong',
                  )}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <AppIcon packageName={item.packageName} label={item.title} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[13px] font-bold text-ink">
                          {item.title}
                        </span>
                        {item.isUninstalled ? (
                          <DmBadge tone="red">Terhapus</DmBadge>
                        ) : !item.isEnabled ? (
                          <DmBadge tone="amber">Beku</DmBadge>
                        ) : (
                          <DmBadge tone="amber">Aktif</DmBadge>
                        )}
                      </div>
                      <code className="block truncate text-[11px] text-muted">
                        {item.packageName}
                      </code>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={`Detail ${item.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        openDetailForMatched(item);
                      }}
                      className="rounded-full border border-line bg-surface p-1.5 text-muted transition hover:border-brand/60 hover:text-brand-ink"
                    >
                      <Info className="h-3.5 w-3.5" />
                    </button>
                    <DmCheck checked={checked} />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {selectedAds.size > 0 && (
          <div className="flex flex-wrap gap-2">
            <DmButton
              type="button"
              variant="primary"
              size="sm"
              className="flex-1"
              disabled={busy || !isConnected}
              onClick={() =>
                void onExecuteGatedProfile(
                  {
                    profileId: 'ad_freeze_selected',
                    profileName: `Bekukan adware (${selectedAds.size})`,
                    operations: buildDebloatOperations(Array.from(selectedAds), 'freeze'),
                  },
                  `Membekukan ${selectedAds.size} paket iklan`,
                )
              }
            >
              Bekukan ({selectedAds.size})
            </DmButton>
            <DmButton
              type="button"
              variant="danger"
              size="sm"
              className="flex-1"
              disabled={busy || !isConnected}
              onClick={() =>
                void onExecuteGatedProfile(
                  {
                    profileId: 'ad_uninstall_selected',
                    profileName: `Uninstall adware (${selectedAds.size})`,
                    operations: buildDebloatOperations(Array.from(selectedAds), 'uninstall'),
                  },
                  `Menghapus User 0 untuk ${selectedAds.size} paket iklan`,
                )
              }
            >
              Uninstall ({selectedAds.size})
            </DmButton>
            <DmButton
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              disabled={busy || !isConnected}
              onClick={() =>
                void onExecuteGatedProfile(
                  {
                    profileId: 'ad_restore_selected',
                    profileName: `Pulihkan adware (${selectedAds.size})`,
                    operations: buildDebloatOperations(Array.from(selectedAds), 'restore', packages),
                  },
                  `Memulihkan ${selectedAds.size} paket`,
                )
              }
            >
              Pulihkan
            </DmButton>
          </div>
        )}
      </DmCard>

      {/* Honest Non-Root Notice */}
      <DmCard tone="muted">
        <div className="flex items-start gap-2.5 text-xs leading-relaxed text-muted-2">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
          <div>
            <strong className="text-ink">Cakupan tanpa root:</strong> Private DNS + hapus{' '}
            <code>msa</code> memblokir iklan sistem HyperOS, browser, dan banyak banner iklan aplikasi pihak ketiga. Tanpa root/mod aplikasi, iklan video di dalam aplikasi resmi YouTube/TikTok/Instagram yang berasal dari domain konten yang sama tidak dapat diblokir lewat DNS. Di Android 17+ / HyperOS 4 tanpa root, uninstall paket sistem dibatasi OS sehingga Kakas otomatis mengalihkannya ke mode Bekukan (disable-user / suspend).
          </div>
        </div>
      </DmCard>

      <ConfirmAppsSheet
        open={confirmQuickOpen}
        onClose={() => setConfirmQuickOpen(false)}
        title="Konfirmasi bersihkan iklan"
        badge={adActionMode === 'uninstall' ? 'Uninstall User 0 + DNS' : 'Bekukan + DNS'}
        tone="brand"
        description={
          <span>
            Snapshot otomatis dibuat sebelum eksekusi sehingga semua perubahan dapat dipulihkan 1-klik.
          </span>
        }
        apps={quickConfirmApps}
        extraLines={quickExtraLines}
        confirmLabel="Jalankan sekarang"
        confirmVariant="primary"
        busy={busy}
        onConfirm={() => {
          setConfirmQuickOpen(false);
          void onExecuteGatedProfile(
            {
              profileId: 'quick_ad_clean',
              profileName: 'Bersihkan iklan 1 klik',
              operations: quickPlan.operations,
            },
            `Membersihkan iklan (${quickPlan.operations.length} aksi${quickPlan.adPackages.length ? `, termasuk ${quickPlan.adPackages.length} paket adware` : ''})`,
          );
        }}
      />
    </div>
  );
};
