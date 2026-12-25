import React, { useMemo, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  Flame,
  Gauge,
  HardDrive,
  PackageX,
  RefreshCw,
  Zap,
} from 'lucide-react';
import type {
  AppPackageInfo,
  DiagnosticsMetricsResult,
  GfxInfoResult,
  WakelockAuditResult,
} from '@shared/rpc';
import { KodokApi, getRpcTarget, isSilentRpcError } from '../bridge/transport';
import { computeDiagnosticsDelta } from '../logic/dumbphone';
import { dozeModeOps } from '../logic/autopilot';
import { DmBadge, DmButton, DmCard, DmSectionHeader, cn } from './ui/Primitives';
import { PisauKakas } from './ui/PisauKakas';

interface DiagnosticsTabProps {
  metrics: DiagnosticsMetricsResult | null;
  baseline: DiagnosticsMetricsResult | null;
  packages: AppPackageInfo[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onActionSuccess?: (msg: string) => void;
  onActionError?: (msg: string) => void;
}

export const DiagnosticsTab: React.FC<DiagnosticsTabProps> = ({
  metrics,
  baseline,
  packages,
  loading,
  onRefresh,
  onActionSuccess,
  onActionError,
}) => {
  const [selectedPkg, setSelectedPkg] = useState('');
  const [gfx, setGfx] = useState<GfxInfoResult | null>(null);
  const [loadingGfx, setLoadingGfx] = useState(false);
  const [gfxError, setGfxError] = useState<string | null>(null);

  const [wakelocks, setWakelocks] = useState<WakelockAuditResult | null>(null);
  const [loadingWl, setLoadingWl] = useState(false);

  const selectableApps = useMemo(
    () =>
      packages
        .filter(
          (p) =>
            p.isEnabled &&
            !p.packageName.includes('.overlay') &&
            !p.packageName.includes('.rro'),
        )
        .sort((a, b) => {
          if (a.isSystem !== b.isSystem) return a.isSystem ? 1 : -1;
          return a.label.localeCompare(b.label);
        }),
    [packages],
  );

  const auditWakelocks = async () => {
    setLoadingWl(true);
    try {
      const res = await KodokApi.wakelocks();
      setWakelocks(res);
    } catch (e) {
      onActionError?.(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingWl(false);
    }
  };

  const restrictFromWakelock = async (pkg: string, label: string) => {
    try {
      await KodokApi.applyProfile({
        profileId: 'wakelock_lock',
        profileName: `Batasi Wakelock ${label}`,
        operations: dozeModeOps(pkg, 'restricted', getRpcTarget() !== 'local'),
      });
      onActionSuccess?.(`${label} (${pkg}) dibatasi di latar belakang (mode restricted, wake lock diabaikan).`);
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError?.(e instanceof Error ? e.message : String(e));
    }
  };

  const measureGfx = async () => {
    const pkg = selectedPkg || selectableApps[0]?.packageName;
    if (!pkg) return;
    setLoadingGfx(true);
    setGfxError(null);
    try {
      const res = await KodokApi.gfxInfo(pkg);
      setGfx(res);
    } catch (e) {
      setGfxError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingGfx(false);
    }
  };

  const delta = metrics && baseline ? computeDiagnosticsDelta(baseline, metrics) : null;
  const ramPercent =
    metrics && metrics.memory.totalMb > 0
      ? Math.round((metrics.memory.usedMb / metrics.memory.totalMb) * 100)
      : 0;

  return (
    <div className="space-y-4">
      <DmCard>
        <DmSectionHeader
          title="Diagnostik perangkat"
          subtitle="Data langsung dari HP: memori, baterai, suhu, dan daftar paket aplikasi."
          right={
            <DmButton
              type="button"
              size="sm"
              variant="secondary"
              disabled={loading}
              onClick={() => void onRefresh()}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
              <span>Segarkan</span>
            </DmButton>
          }
        />
      </DmCard>

      {!metrics ? (
        <DmCard dashed className="flex flex-col items-center gap-2 py-6 text-center text-xs text-muted">
          <PisauKakas className="h-16 w-16" />
          <span>Sambung ADB lalu pencet Segarkan buat cek kondisi sistem.</span>
        </DmCard>
      ) : (
        <>
          {delta && (
            <DmCard tone="lime">
              <div className="mb-2 flex items-center gap-2">
                <Activity className="h-4 w-4 text-brand-ink" />
                <span className="font-dot text-sm text-brand-ink">
                  Perbandingan sebelum vs sesudah mode
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-2xl border border-line bg-well p-2.5">
                  <div className="text-[11px] text-muted">RAM bebas</div>
                  <div className="font-dot mt-1 text-sm text-brand-ink">
                    {delta.availableRamDeltaMb >= 0 ? '+' : ''}
                    {delta.availableRamDeltaMb} MB
                  </div>
                </div>
                <div className="rounded-2xl border border-line bg-well p-2.5">
                  <div className="text-[11px] text-muted">App beku</div>
                  <div className="font-dot mt-1 text-sm text-ink">
                    {delta.disabledPackagesDelta >= 0 ? '+' : ''}
                    {delta.disabledPackagesDelta}
                  </div>
                </div>
                <div className="rounded-2xl border border-line bg-well p-2.5">
                  <div className="text-[11px] text-muted">Suhu baterai</div>
                  <div className="font-dot mt-1 text-sm text-ink">
                    {delta.batteryTempDeltaC >= 0 ? '+' : ''}
                    {delta.batteryTempDeltaC}°C
                  </div>
                </div>
              </div>
            </DmCard>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <DmCard>
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-bold text-muted">
                  <HardDrive className="h-4 w-4 text-brand-ink" />
                  <span>Memori (RAM)</span>
                </span>
                <span className="font-dot text-sm text-brand-ink">{ramPercent}%</span>
              </div>
              <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full border border-line bg-well">
                <div
                  className="h-full bg-brand transition-all"
                  style={{ width: `${Math.min(100, ramPercent)}%` }}
                />
              </div>
              <div className="mt-2 flex justify-between text-[11px] text-muted">
                <span>Terpakai: {metrics.memory.usedMb} MB</span>
                <span>
                  Bebas: {metrics.memory.availableMb} / {metrics.memory.totalMb} MB
                </span>
              </div>
            </DmCard>

            <DmCard>
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-bold text-muted">
                  <BatteryCharging className="h-4 w-4 text-brand-ink" />
                  <span>Baterai</span>
                </span>
                <span className="font-dot text-sm text-ink">{metrics.battery.level}%</span>
              </div>
              <div className="mt-2 text-xs text-ink-2">
                Status: <strong className="text-ink">{metrics.battery.status}</strong>
              </div>
              <div className="mt-1 text-[11px] text-muted">
                Suhu {metrics.battery.tempC.toFixed(1)}°C · Tegangan {metrics.battery.voltageMv} mV
              </div>
            </DmCard>

            <DmCard>
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-bold text-muted">
                  <Flame className="h-4 w-4 text-warn-ink" />
                  <span>Suhu sistem (thermal)</span>
                </span>
                <DmBadge tone={metrics.thermal.status === 'NONE' ? 'ok' : 'amber'}>
                  {metrics.thermal.status === 'NONE' ? 'Normal' : metrics.thermal.status}
                </DmBadge>
              </div>
              <div className="mt-2 text-xs text-ink-2">
                Sensor tertinggi:{' '}
                <strong className="text-ink">
                  {metrics.thermal.maxTempC !== null
                    ? `${metrics.thermal.maxTempC.toFixed(1)}°C`
                    : 'Tidak tersedia'}
                </strong>
              </div>
            </DmCard>

            <DmCard>
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-1.5 font-bold text-muted">
                  <PackageX className="h-4 w-4 text-brand-ink" />
                  <span>Paket &amp; tampilan</span>
                </span>
                <DmBadge tone="neutral">{metrics.packages.disabledCount} beku</DmBadge>
              </div>
              <div className="mt-2 text-xs text-ink-2">
                Total paket: {metrics.packages.total} ({metrics.packages.userTotal} app user)
              </div>
              <div className="mt-1 text-[11px] text-muted">
                Monokrom: {metrics.settings.daltonizerEnabled === '1' ? 'aktif' : 'mati'} · Animasi:{' '}
                {metrics.settings.windowAnimationScale ?? '1.0'}x
              </div>
            </DmCard>
          </div>

          {/* Kelancaran layar (jank) */}
          <DmCard className="space-y-3">
            <DmSectionHeader
              title="Kelancaran layar (jank)"
              right={<Gauge className="h-4 w-4 text-brand-ink" />}
            />
            <div className="flex gap-2">
              <select
                value={selectedPkg}
                onChange={(e) => setSelectedPkg(e.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink"
              >
                <option value="">Pilih aplikasi buat diukur</option>
                {selectableApps.map((app) => (
                  <option key={app.packageName} value={app.packageName}>
                    {app.label} ({app.packageName})
                  </option>
                ))}
              </select>
              <DmButton
                type="button"
                variant="primary"
                disabled={loadingGfx || (!selectedPkg && selectableApps.length === 0)}
                onClick={() => void measureGfx()}
              >
                {loadingGfx ? 'Mengukur...' : 'Ukur jank'}
              </DmButton>
            </div>

            {gfxError && <div className="text-xs text-danger-ink">{gfxError}</div>}

            {gfx && (
              <div className="space-y-2 rounded-2xl border border-line bg-well p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <code className="truncate text-xs font-bold text-ink">
                    {gfx.packageName}
                  </code>
                  <DmBadge tone={gfx.jankyPercent > 10 ? 'red' : 'ok'}>
                    Jank {gfx.jankyPercent.toFixed(1)}% ({gfx.jankyFrames}/{gfx.totalFrames})
                  </DmBadge>
                </div>
                <div className="grid grid-cols-4 gap-2 text-[11px]">
                  {[
                    { label: 'p50', val: gfx.p50Ms },
                    { label: 'p90', val: gfx.p90Ms },
                    { label: 'p95', val: gfx.p95Ms },
                    { label: 'p99', val: gfx.p99Ms },
                  ].map((pct) => (
                    <div
                      key={pct.label}
                      className="rounded-xl border border-line bg-canvas p-2"
                    >
                      <div className="text-[11px] text-muted">{pct.label}</div>
                      <div className="font-bold text-ink">
                        {pct.val ?? '-'} ms
                      </div>
                    </div>
                  ))}
                </div>
                <pre className="overflow-x-auto text-[11px] text-muted">{gfx.rawSnippet}</pre>
              </div>
            )}
          </DmCard>

          {/* Audit wakelock */}
          <DmCard className="space-y-3">
            <DmSectionHeader
              title="Audit wakelock"
              subtitle="Aplikasi yang paling lama bikin CPU bangun saat layar mati."
              right={
                <DmButton
                  type="button"
                  size="sm"
                  variant="amber"
                  disabled={loadingWl}
                  onClick={() => void auditWakelocks()}
                >
                  <Zap className="h-3.5 w-3.5" />
                  <span>{loadingWl ? 'Pindai...' : 'Audit'}</span>
                </DmButton>
              }
            />

            {wakelocks && (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {wakelocks.entries.length === 0 ? (
                  <div className="text-xs text-muted">
                    Nggak ada data wakelock parsial tercatat.
                  </div>
                ) : (
                  wakelocks.entries.map((w, idx) => (
                    <div
                      key={`${w.uid}-${w.tag}-${idx}`}
                      className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-well p-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-ink">
                          {w.label}{' '}
                          <span className="text-[11px] text-warn-ink">
                            ({w.durationText})
                          </span>
                        </div>
                        <code className="block truncate text-[11px] text-muted">
                          {w.tag} · {w.count}×
                        </code>
                      </div>
                      {w.packageName && (
                        <DmButton
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => void restrictFromWakelock(w.packageName!, w.label)}
                        >
                          Batasi
                        </DmButton>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}
          </DmCard>
        </>
      )}
    </div>
  );
};
