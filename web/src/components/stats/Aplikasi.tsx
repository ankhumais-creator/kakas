import React, { useEffect, useState } from 'react';
import type { AppPackageInfo, DiagMemoryResult, DiagUsageResult } from '@shared/rpc';
import { formatAngka, formatDurasi } from '../../logic/stats';
import { DmChip } from '../ui/KartuPrimitives';
import { DmCard, DmSectionHeader } from '../ui/Primitives';
import { BarisApp, Kosong, StatusMuat, TombolSegarkan, type Sumber } from './Bersama';
import { LOKAL, t } from '../../logic/bahasa';

interface AplikasiProps {
  pakai: Sumber<DiagUsageResult>;
  ram: Sumber<DiagMemoryResult>;
  packages: AppPackageInfo[];
  onInspectApp: (app: AppPackageInfo) => void;
}

export const Aplikasi: React.FC<AplikasiProps> = ({ pakai, ram, packages, onInspectApp }) => {
  const [periode, setPeriode] = useState<'today' | 'week'>('today');
  useEffect(pakai.muatSekali, [pakai.muatSekali]);
  useEffect(ram.muatSekali, [ram.muatSekali]);

  const lama = pakai.data?.[periode] ?? [];
  const lamaMax = Math.max(0, ...lama.map((e) => e.ms));
  const weekStart = pakai.data?.weekStart;
  const memori = ram.data?.entries ?? [];
  const memoriMax = Math.max(0, ...memori.map((e) => e.mb));

  return (
    <div className="space-y-4">
      <DmCard className="space-y-3">
        <DmSectionHeader title={t('Lama dipakai', 'Screen time')} right={<TombolSegarkan sumber={pakai} />} />
        <div className="flex flex-wrap items-center gap-2">
          <DmChip active={periode === 'today'} onClick={() => setPeriode('today')}>
            {t('Hari ini', 'Today')}
          </DmChip>
          <DmChip active={periode === 'week'} onClick={() => setPeriode('week')}>
            {t('Minggu ini', 'This week')}
          </DmChip>
          {periode === 'week' && weekStart ? (
            <span className="text-[11px] text-muted">
              {t('Sejak ', 'Since ')}{new Date(weekStart).toLocaleDateString(LOKAL, { day: 'numeric', month: 'short' })}
            </span>
          ) : null}
        </div>
        <StatusMuat sumber={pakai} />
        {pakai.data && lama.length === 0 && <Kosong />}
        <ul className="space-y-3">
          {lama.map((e) => (
            <BarisApp
              key={e.packageName}
              packageName={e.packageName}
              label={e.label}
              nilai={formatDurasi(e.ms)}
              porsi={e.ms / lamaMax}
              packages={packages}
              onInspectApp={onInspectApp}
            />
          ))}
        </ul>
      </DmCard>

      <DmCard className="space-y-3">
        <DmSectionHeader
          title={t('Pemakan RAM', 'RAM hogs')}
          subtitle={t('Perkiraan. Memori yang dipakai bareng ikut kehitung.', 'An estimate. Shared memory is counted too.')}
          right={<TombolSegarkan sumber={ram} />}
        />
        <StatusMuat sumber={ram} />
        {ram.data && memori.length === 0 && <Kosong />}
        <ul className="space-y-3">
          {memori.map((e) => (
            <BarisApp
              key={e.packageName ?? e.label}
              packageName={e.packageName}
              label={e.label}
              nilai={`${formatAngka(e.mb)} MB`}
              porsi={e.mb / memoriMax}
              packages={packages}
              onInspectApp={onInspectApp}
            />
          ))}
        </ul>
      </DmCard>
    </div>
  );
};
