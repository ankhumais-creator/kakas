import React, { useMemo, useState } from 'react';
import { Gauge } from 'lucide-react';
import type { AppPackageInfo, GfxInfoResult } from '@shared/rpc';
import { KodokApi } from '../../bridge/transport';
import { DmBadge, DmButton, DmCard, DmSectionHeader } from '../ui/Primitives';
import { t } from '../../logic/bahasa';

/** Kelancaran layar (jank). */
export const Layar: React.FC<{ packages: AppPackageInfo[] }> = ({ packages }) => {
  const [selectedPkg, setSelectedPkg] = useState('');
  const [gfx, setGfx] = useState<GfxInfoResult | null>(null);
  const [loadingGfx, setLoadingGfx] = useState(false);
  const [gfxError, setGfxError] = useState<string | null>(null);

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

  return (
    <DmCard className="space-y-3">
      <DmSectionHeader
        title={t('Kelancaran layar (jank)', 'Screen smoothness (jank)')}
        right={<Gauge className="h-4 w-4 text-brand-ink" />}
      />
      <div className="flex gap-2">
        <select
          value={selectedPkg}
          onChange={(e) => setSelectedPkg(e.target.value)}
          className="min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink"
        >
          <option value="">{t('Pilih aplikasi buat diukur', 'Pick an app to measure')}</option>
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
          {loadingGfx ? t('Mengukur...', 'Measuring...') : t('Ukur jank', 'Measure jank')}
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
  );
};
