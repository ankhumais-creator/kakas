import React, { useState } from 'react';
import { History, RotateCcw, ShieldAlert } from 'lucide-react';
import type { SnapshotSummary } from '@shared/rpc';
import { KodokApi } from '../bridge/transport';
import { DmBadge, DmButton, DmCard, DmSectionHeader, cn } from './ui/Primitives';
import { PisauKakas } from './ui/PisauKakas';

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
        `Snapshot ${snapshotId} dipulihkan (${res.restoredCount} item kembali, ${res.failedCount} gagal).`,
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
              Tombol darurat offline (Panic Restore)
            </p>
            <p className="mt-1 leading-relaxed text-ink-2">
              Jika suatu saat halaman web tidak terbuka atau internet mati saat mode Dumbphone aktif, tombol{' '}
              <strong className="text-danger-ink">Panic Restore</strong> di bar atas Kakas tetap bisa
              memulihkan seluruh HP secara offline.
            </p>
          </div>
        </div>
      </DmCard>

      <DmCard>
        <DmSectionHeader
          title="Riwayat snapshot lokal"
          right={
            <DmButton type="button" size="sm" variant="secondary" onClick={() => void onRefresh()}>
              Muat ulang
            </DmButton>
          }
        />

        {snapshots.length === 0 ? (
          <div className="mt-3 flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-6 text-center text-xs text-muted">
            <PisauKakas className="h-16 w-16" />
            <span>Belum ada snapshot tersimpan. Snapshot otomatis dibuat sebelum mutasi Dumbphone atau Debloat.</span>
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
                    {snap.isActive && <DmBadge tone="ok">Aktif</DmBadge>}
                  </div>
                  <div className="mt-1 text-[11px] text-muted">
                    {new Date(snap.createdAt).toLocaleString('id-ID')} · {snap.packageCount} paket ·{' '}
                    {snap.settingCount} setelan
                  </div>
                </div>

                <DmButton
                  type="button"
                  size="sm"
                  variant={snap.isActive ? 'primary' : 'secondary'}
                  disabled={restoringId !== null}
                  onClick={() => void handleRestore(snap.snapshotId)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{restoringId === snap.snapshotId ? 'Pulih...' : 'Pulihkan'}</span>
                </DmButton>
              </div>
            ))}
          </div>
        )}
      </DmCard>
    </div>
  );
};
