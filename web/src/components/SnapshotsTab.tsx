import React, { useState } from 'react';
import { History, RotateCcw, ShieldAlert } from 'lucide-react';
import type { SnapshotSummary } from '@shared/rpc';
import { KodokApi } from '../bridge/transport';
import { DmBadge, DmButton, DmCard, DmSectionHeader, cn } from './ui/Primitives';
import { PisauKakas } from './ui/PisauKakas';
import { LOKAL, t } from '../logic/bahasa';

interface SnapshotsTabProps {
  snapshots: SnapshotSummary[];
  onRefresh: () => Promise<void>;
  onActionSuccess: (msg: string) => void;
  onActionError: (msg: string) => void;
}

export const SnapshotsTab: React.FC<SnapshotsTabProps> = ({
  snapshots,
  onRefresh,
  onActionSuccess,
  onActionError,
}) => {
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const handleRestore = async (snapshotId: string) => {
    setRestoringId(snapshotId);
    try {
      const res = await KodokApi.rollbackProfile({ snapshotId });
      await onRefresh();
      onActionSuccess(
        t(`Snapshot ${snapshotId} dipulihkan (${res.restoredCount} item kembali, ${res.failedCount} gagal).`, `Restored snapshot ${snapshotId}: ${res.restoredCount} ${res.restoredCount === 1 ? 'item' : 'items'} (${res.failedCount} failed).`),
      );
    } catch (e) {
      onActionError(e instanceof Error ? e.message : String(e));
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <div className="space-y-4">
      <DmCard tone="amber">
        <div className="flex items-start gap-2.5 text-xs">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn-ink" />
          <div>
            <p className="font-dot text-sm text-ink">
              {t('Tombol darurat Panic Restore', 'Panic Restore emergency button')}
            </p>
            <p className="mt-1 leading-relaxed text-ink-2">{t(<>
              Kalau web nggak kebuka atau internet mati saat mode Dumbphone aktif, tombol{' '} <strong className="text-danger-ink">Panic Restore</strong> di bar atas tetap bisa balikin semuanya tanpa internet.
            </>, <>If the web view won’t open or the internet is off while Dumbphone mode is on, the{' '} <strong className="text-danger-ink">Panic Restore</strong> button in the top bar still undoes everything offline.</>)}</p>
          </div>
        </div>
      </DmCard>

      <DmCard>
        <DmSectionHeader
          title={t('Riwayat snapshot lokal', 'Local snapshot history')}
          right={
            <DmButton type="button" size="sm" variant="secondary" onClick={() => void onRefresh()}>
              {t('Muat ulang', 'Reload')}
            </DmButton>
          }
        />

        {snapshots.length === 0 ? (
          <div className="mt-3 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-6 text-center text-xs text-muted">
            <PisauKakas className="h-16 w-16" />
            <span>{t('Belum ada Snapshot tersimpan. Snapshot otomatis dibuat sebelum Dumbphone atau Debloat.', 'No snapshots yet. One is saved automatically before Dumbphone or Debloat.')}</span>
          </div>
        ) : (
          <div className="mt-3 space-y-2.5">
            {snapshots.map((snap) => (
              <div
                key={snap.snapshotId}
                className={cn(
                  'flex items-center justify-between gap-3 rounded-2xl border p-3',
                  snap.isActive
                    ? 'border-ok/40 bg-ok-tint'
                    : 'border-line bg-well',
                )}
              >
                <div className="min-w-0 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <History className={cn('h-3.5 w-3.5 shrink-0', snap.isActive ? 'text-ok-ink' : 'text-brand-ink')} />
                    <span className="truncate font-semibold text-ink">
                      {snap.profileName}
                    </span>
                    {snap.isActive && <DmBadge tone="ok">{t('Aktif', 'Active')}</DmBadge>}
                  </div>
                  <div className="mt-1 text-[11px] text-muted">{t(<>
                    {new Date(snap.createdAt).toLocaleString(LOKAL)} · {snap.packageCount} paket ·{' '}
                    {snap.settingCount} setelan
                  </>, <>{new Date(snap.createdAt).toLocaleString(LOKAL)} · {snap.packageCount} {snap.packageCount === 1 ? 'package' : 'packages'} ·{' '}
                      {snap.settingCount} {snap.settingCount === 1 ? 'setting' : 'settings'}</>)}</div>
                </div>

                <DmButton
                  type="button"
                  size="sm"
                  variant={snap.isActive ? 'primary' : 'secondary'}
                  disabled={restoringId !== null}
                  onClick={() => void handleRestore(snap.snapshotId)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{restoringId === snap.snapshotId ? t('Memulihkan...', 'Restoring...') : t('Pulihkan', 'Restore')}</span>
                </DmButton>
              </div>
            ))}
          </div>
        )}
      </DmCard>
    </div>
  );
};
