import React, { useEffect, useState } from 'react';
import type { AppPackageInfo, DiagNetworkResult } from '@shared/rpc';
import { formatBytes } from '../../logic/installer';
import { DmChip } from '../ui/KartuPrimitives';
import { DmCard, DmSectionHeader } from '../ui/Primitives';
import { BarisApp, Kosong, StatusMuat, TombolSegarkan, type Sumber } from './Bersama';
import { t } from '../../logic/bahasa';

interface InternetProps {
  sumber: Sumber<DiagNetworkResult>;
  packages: AppPackageInfo[];
  onInspectApp: (app: AppPackageInfo) => void;
}

export const Internet: React.FC<InternetProps> = ({ sumber, packages, onInspectApp }) => {
  const [periode, setPeriode] = useState<'today' | 'week'>('today');
  const { data, muatSekali } = sumber;
  useEffect(muatSekali, [muatSekali]);

  const pilihan = data?.[periode];
  const terbesar = Math.max(0, ...(pilihan?.entries.map((e) => e.wifiBytes + e.mobileBytes) ?? []));

  return (
    <DmCard className="space-y-3">
      <DmSectionHeader title={t('Internet per aplikasi', 'Internet per app')} right={<TombolSegarkan sumber={sumber} />} />
      <div className="flex flex-wrap gap-2">
        <DmChip active={periode === 'today'} onClick={() => setPeriode('today')}>
          {t('Hari ini', 'Today')}
        </DmChip>
        <DmChip active={periode === 'week'} onClick={() => setPeriode('week')}>
          {t('7 hari', '7 days')}
        </DmChip>
      </div>
      <StatusMuat sumber={sumber} />
      {pilihan && (
        <>
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: 'Wi-Fi', bytes: pilihan.wifiBytes },
              { label: t('Seluler', 'Mobile data'), bytes: pilihan.mobileBytes },
            ].map((t) => (
              <div key={t.label} className="rounded-2xl border border-line bg-well p-2.5">
                <div className="text-[11px] text-muted">{t.label}</div>
                <div className="font-dot mt-1 text-sm text-ink">{formatBytes(t.bytes)}</div>
              </div>
            ))}
          </div>
          {pilihan.entries.length === 0 && <Kosong />}
          <ul className="space-y-3">
            {pilihan.entries.map((e) => (
              <BarisApp
                key={e.uid}
                packageName={e.packageName}
                label={e.label}
                nilai={formatBytes(e.wifiBytes + e.mobileBytes)}
                porsi={(e.wifiBytes + e.mobileBytes) / terbesar}
                keterangan={t(`Wi-Fi ${formatBytes(e.wifiBytes)} · Seluler ${formatBytes(e.mobileBytes)}`, `Wi-Fi ${formatBytes(e.wifiBytes)} · Mobile ${formatBytes(e.mobileBytes)}`)}
                packages={packages}
                onInspectApp={onInspectApp}
              />
            ))}
          </ul>
        </>
      )}
    </DmCard>
  );
};
