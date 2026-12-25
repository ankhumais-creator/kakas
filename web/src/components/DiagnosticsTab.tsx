import React, { useState } from 'react';
import { Activity, BatteryCharging, Gauge, Globe, LayoutGrid, RefreshCw } from 'lucide-react';
import type { AppPackageInfo, DiagnosticsMetricsResult } from '@shared/rpc';
import { KodokApi } from '../bridge/transport';
import { DmButton, DmCard, DmSectionHeader, cn } from './ui/Primitives';
import { PisauKakas } from './ui/PisauKakas';
import { Aplikasi } from './stats/Aplikasi';
import { Baterai } from './stats/Baterai';
import { useMuat } from './stats/Bersama';
import { Internet } from './stats/Internet';
import { Langsung } from './stats/Langsung';
import { Layar } from './stats/Layar';
import { t } from '../logic/bahasa';

interface DiagnosticsTabProps {
  metrics: DiagnosticsMetricsResult | null;
  baseline: DiagnosticsMetricsResult | null;
  packages: AppPackageInfo[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onInspectApp: (app: AppPackageInfo) => void;
  onActionSuccess?: (msg: string) => void;
  onActionError?: (msg: string) => void;
}

type StatsSubTab = 'live' | 'battery' | 'apps' | 'network' | 'screen';

export const DiagnosticsTab: React.FC<DiagnosticsTabProps> = ({
  metrics,
  baseline,
  packages,
  loading,
  onRefresh,
  onInspectApp,
  onActionSuccess,
  onActionError,
}) => {
  const [sub, setSub] = useState<StatsSubTab>('live');
  // Ganti HP sasaran me-remount seluruh aplikasi (AppKakas), jadi data HP lama ikut hilang.
  const baterai = useMuat(KodokApi.diagBattery);
  const pemakaian = useMuat(KodokApi.diagUsage);
  const ram = useMuat(KodokApi.diagMemory);
  const internet = useMuat(KodokApi.diagNetwork);

  return (
    <div className="space-y-4">
      <DmCard>
        <DmSectionHeader
          title={t('Diagnostik perangkat', 'Device diagnostics')}
          subtitle={t('Data langsung dari HP: CPU, RAM, baterai, internet, dan screen time.', 'Live data from your phone: CPU, RAM, battery, internet, and screen time.')}
          right={
            // Sub-tab lain punya tombol Segarkan sendiri.
            (!metrics || sub === 'live') && (
              <DmButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={loading}
                onClick={() => void onRefresh()}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
                <span>{t('Segarkan', 'Refresh')}</span>
              </DmButton>
            )
          }
        />
      </DmCard>

      {!metrics ? (
        <DmCard dashed className="flex flex-col items-center gap-2 py-6 text-center text-xs text-muted">
          <PisauKakas className="h-16 w-16" />
          <span>{t('Sambung ADB lalu pencet Segarkan buat cek kondisi sistem.', 'Connect ADB, then tap Refresh to check your system.')}</span>
        </DmCard>
      ) : (
        <>
          {/* Turun baris, bukan digeser: di 360px kelima tombol harus kelihatan. */}
          <div className="flex flex-wrap gap-1.5 rounded-2xl border border-line bg-surface p-1.5 shadow-[0_6px_20px_rgba(20,66,84,0.08)]">
            {[
              { id: 'live' as const, label: t('Langsung', 'Live'), icon: Activity },
              { id: 'battery' as const, label: t('Baterai', 'Battery'), icon: BatteryCharging },
              { id: 'apps' as const, label: t('Aplikasi', 'Apps'), icon: LayoutGrid },
              { id: 'network' as const, label: 'Internet', icon: Globe },
              { id: 'screen' as const, label: t('Layar', 'Screen'), icon: Gauge },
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

          {sub === 'live' && <Langsung metrics={metrics} baseline={baseline} />}
          {sub === 'battery' && (
            <Baterai
              sumber={baterai}
              packages={packages}
              onInspectApp={onInspectApp}
              onActionSuccess={onActionSuccess}
              onActionError={onActionError}
            />
          )}
          {sub === 'apps' && (
            <Aplikasi pakai={pemakaian} ram={ram} packages={packages} onInspectApp={onInspectApp} />
          )}
          {sub === 'network' && (
            <Internet sumber={internet} packages={packages} onInspectApp={onInspectApp} />
          )}
          {sub === 'screen' && <Layar packages={packages} />}
        </>
      )}
    </div>
  );
};
