import React, { useCallback, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { AppPackageInfo } from '@shared/rpc';
import { isSilentRpcError } from '../../bridge/transport';
import { AppIcon } from '../AppIcon';
import { DmButton, cn } from '../ui/Primitives';
import { t } from '../../logic/bahasa';

/** Data yang dimuat saat pertama dibuka; disimpan di induk supaya nggak diulang tiap ganti sub-tab. */
export function useMuat<T>(ambil: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [memuat, setMemuat] = useState(false);
  const diminta = useRef(false);

  const muat = useCallback(async () => {
    diminta.current = true;
    setMemuat(true);
    setGalat(null);
    try {
      setData(await ambil());
    } catch (e) {
      if (!isSilentRpcError(e)) setGalat(e instanceof Error ? e.message : String(e));
    } finally {
      setMemuat(false);
    }
  }, [ambil]);

  const muatSekali = useCallback(() => {
    if (!diminta.current) void muat();
  }, [muat]);

  return { data, galat, memuat, muat, muatSekali };
}

export type Sumber<T> = ReturnType<typeof useMuat<T>>;

export const StatusMuat: React.FC<{ sumber: Sumber<unknown> }> = ({ sumber }) => {
  if (sumber.galat) {
    return (
      <div className="flex items-center justify-between gap-2 text-xs text-danger-ink">
        <span className="min-w-0 break-words">{sumber.galat}</span>
        <DmButton type="button" size="sm" className="shrink-0" onClick={() => void sumber.muat()}>
          {t('Coba lagi', 'Try again')}
        </DmButton>
      </div>
    );
  }
  if (sumber.memuat && !sumber.data) return <div className="text-xs text-muted">{t('Memuat...', 'Loading...')}</div>;
  return null;
};

export const TombolSegarkan: React.FC<{ sumber: Sumber<unknown> }> = ({ sumber }) => (
  <DmButton type="button" size="sm" disabled={sumber.memuat} onClick={() => void sumber.muat()}>
    <RefreshCw className={cn('h-3.5 w-3.5', sumber.memuat && 'animate-spin')} />
    <span>{t('Segarkan', 'Refresh')}</span>
  </DmButton>
);

export const Kosong: React.FC = () => <div className="text-xs text-muted">{t('Belum ada data.', 'No data yet.')}</div>;

export const Batang: React.FC<{ porsi: number }> = ({ porsi }) => (
  <div className="h-1.5 w-full overflow-hidden rounded-full bg-sunken">
    <div
      className="h-full rounded-full bg-brand"
      style={{ width: `${Math.max(0, Math.min(1, porsi || 0)) * 100}%` }}
    />
  </div>
);

interface BarisAppProps {
  packageName: string | null;
  label: string;
  nilai: string;
  /** 0..1 dibanding yang terbesar. */
  porsi: number;
  keterangan?: React.ReactNode;
  aksi?: React.ReactNode;
  packages: AppPackageInfo[];
  onInspectApp: (app: AppPackageInfo) => void;
}

export const BarisApp: React.FC<BarisAppProps> = ({
  packageName,
  label,
  nilai,
  porsi,
  keterangan,
  aksi,
  packages,
  onInspectApp,
}) => {
  const app = packageName ? packages.find((p) => p.packageName === packageName) : undefined;
  const nama = (
    <>
      <AppIcon packageName={packageName ?? label} label={label} size="sm" />
      <span className="min-w-0 truncate text-xs font-semibold text-ink">{label}</span>
    </>
  );

  return (
    <li className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        {app ? (
          <button type="button" onClick={() => onInspectApp(app)} className="flex min-w-0 items-center gap-2 text-left">
            {nama}
          </button>
        ) : (
          <div className="flex min-w-0 items-center gap-2">{nama}</div>
        )}
        <span className="shrink-0 text-xs font-bold text-ink">{nilai}</span>
      </div>
      <Batang porsi={porsi} />
      {(keterangan || aksi) && (
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 break-words text-[11px] leading-relaxed text-muted">{keterangan}</div>
          {aksi}
        </div>
      )}
    </li>
  );
};
