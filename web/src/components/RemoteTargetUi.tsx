import React, { useRef, useState } from 'react';
import { AlertTriangle, Smartphone } from 'lucide-react';
import type { RemoteTargetInfo } from '@shared/rpc';
import { KodokApi } from '../bridge/transport';
import { targetDisplayName } from '../logic/target';
import { DmBottomSheet, DmButton, cn } from './ui/Primitives';
import { t } from '../logic/bahasa';

interface RemoteTargetBannerProps {
  target: RemoteTargetInfo;
  onTargetUpdate: (info: RemoteTargetInfo) => void;
  onBackToLocal: () => void;
  onError: (msg: string) => void;
}

/** Banner lengket di mode HP Lain: oranye saat tersambung, merah saat terputus. */
export const RemoteTargetBanner: React.FC<RemoteTargetBannerProps> = ({
  target,
  onTargetUpdate,
  onBackToLocal,
  onError,
}) => {
  const [reconnecting, setReconnecting] = useState(false);
  const lost = target.state === 'disconnected';
  const name = targetDisplayName(target);

  const reconnect = async () => {
    setReconnecting(true);
    try {
      const res = await KodokApi.targetReconnect(target.serial);
      onTargetUpdate(res.target);
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setReconnecting(false);
    }
  };

  return (
    <div
      role="status"
      className={cn(
        'border-t',
        lost ? 'border-danger/50 bg-danger-tint text-danger-ink' : 'border-warn/60 bg-warn-tint text-warn-ink',
      )}
    >
      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-4 py-2">
        <span className="flex min-w-0 items-center gap-2 text-xs font-bold">
          {lost ? (
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="min-w-0 truncate">
            {lost ? t(`HP lain terputus: ${name}`, `Other phone disconnected: ${name}`) : t(`Ngatur HP lain: ${name} · ${target.host}`, `Managing the other phone: ${name} · ${target.host}`)}
          </span>
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {lost && (
            <DmButton
              type="button"
              size="sm"
              variant="primary"
              disabled={reconnecting}
              onClick={() => void reconnect()}
            >
              {reconnecting ? t('Menyambung...', 'Connecting...') : t('Sambungkan ulang', 'Reconnect')}
            </DmButton>
          )}
          <DmButton type="button" size="sm" variant="secondary" onClick={onBackToLocal}>
            {t('Kembali ke HP ini', 'Back to this phone')}
          </DmButton>
        </div>
      </div>
    </div>
  );
};

interface RemoteConfirmSheetProps {
  target: RemoteTargetInfo | null;
  /** Ringkasan aksi yang menunggu konfirmasi; null = sheet tertutup. */
  summary: string | null;
  onResolve: (ok: boolean) => void;
}

/** Konfirmasi sebelum aksi yang mengubah HP lain, menyebut nama HP itu. */
export const RemoteConfirmSheet: React.FC<RemoteConfirmSheetProps> = ({
  target,
  summary,
  onResolve,
}) => {
  // Pertahankan teks terakhir selama animasi tutup.
  const lastSummary = useRef('');
  const lastName = useRef('');
  if (summary !== null) lastSummary.current = summary;
  if (target) lastName.current = targetDisplayName(target);
  const name = lastName.current || t('HP lain', 'Other phone');

  return (
    <DmBottomSheet
      open={summary !== null}
      onClose={() => onResolve(false)}
      title={t(`Ubah ${name}?`, `Change ${name}?`)}
      badge={t('HP lain', 'Other phone')}
      tone="amber"
      footer={
        <>
          <DmButton type="button" variant="secondary" className="flex-1" onClick={() => onResolve(false)}>
            {t('Batal', 'Cancel')}
          </DmButton>
          <DmButton type="button" variant="amber" className="flex-1" onClick={() => onResolve(true)}>{t(<>
            Jalankan di {name}
          </>, <>Run on {name}</>)}</DmButton>
        </>
      }
    >
      <p className="text-[13px] font-semibold text-ink">{lastSummary.current}</p>
      <p className="mt-1.5">{t(<>
        Aksi ini dijalankan di <strong className="text-warn-ink">{name}</strong>
        {target ? ` (${target.host})` : ''}, bukan di HP ini.
      </>, <>This runs on <strong className="text-warn-ink">{name}</strong>
        {target ? ` (${target.host})` : ''}, not on this phone.</>)}</p>
    </DmBottomSheet>
  );
};
