import React, { useEffect, useState } from 'react';
import type { DeviceInventoryResult } from '@shared/rpc';
import { AppIcon } from './AppIcon';
import { useKotakTampak } from './useKotakTampak';
import { DmBottomSheet } from './ui/Primitives';
import { t } from '../logic/bahasa';

const MAKS_BARIS = 80;

interface PilihAplikasiProps {
  open: boolean;
  inventory: DeviceInventoryResult | null;
  adbReady: boolean;
  onMuat: () => Promise<void>;
  onPilih: (paket: string) => void;
  onClose: () => void;
}

export const PilihAplikasi: React.FC<PilihAplikasiProps> = ({ open, inventory, adbReady, onMuat, onPilih, onClose }) => {
  const [cari, setCari] = useState('');
  const bingkai = useKotakTampak(open);

  useEffect(() => {
    if (!open) return;
    setCari('');
    if (!inventory && adbReady) void onMuat().catch(() => {});
    // Hanya saat lembar dibuka.
  }, [open]);

  const q = cari.trim().toLowerCase();
  // Yang sudah dicopot ikut tampil: perlu buat "Pasang lagi".
  const daftar = (inventory?.packages ?? [])
    .filter((a) => a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q))
    .sort((a, b) => Number(a.isSystem) - Number(b.isSystem) || a.label.localeCompare(b.label));

  return (
    <DmBottomSheet open={open} onClose={onClose} title={t('Pilih aplikasi', 'Pick an app')} bingkai={bingkai}>
      <input
        value={cari}
        onChange={(e) => setCari(e.target.value)}
        placeholder={t('Cari nama atau paket', 'Search name or package')}
        aria-label={t('Cari aplikasi', 'Search apps')}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-[16px] text-ink"
      />
      <div className="mt-2 max-h-[45vh] space-y-1.5 overflow-y-auto">
        {daftar.slice(0, MAKS_BARIS).map((a) => (
          <button
            key={a.packageName}
            type="button"
            onClick={() => onPilih(a.packageName)}
            className="flex w-full items-center gap-2.5 rounded-2xl border border-line bg-well px-2.5 py-2 text-left"
          >
            <AppIcon packageName={a.packageName} label={a.label} size="sm" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-bold text-ink">{a.label}</span>
              <code className="block truncate text-[10px] text-muted">{a.packageName}</code>
            </span>
          </button>
        ))}
        {daftar.length === 0 && (
          <p className="text-xs text-muted">
            {inventory
              ? t('Nggak ada aplikasi yang cocok.', 'No matching apps.')
              : adbReady
                ? t('Memuat daftar aplikasi...', 'Loading app list...')
                : t('Daftar aplikasi belum ada. Hubungkan ADB dulu.', 'No app list yet. Connect ADB first.')}
          </p>
        )}
        {daftar.length > MAKS_BARIS && (
          <p className="text-center text-[11px] text-muted">{t(<>
            Tampil {MAKS_BARIS} dari {daftar.length}. Ketik buat cari.
          </>, <>Showing {MAKS_BARIS} of {daftar.length}. Type to search.</>)}</p>
        )}
      </div>
    </DmBottomSheet>
  );
};
