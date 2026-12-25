import React, { useEffect, useRef, useState } from 'react';
import {
  TAUTAN_DUKUNG,
  TEKS_DONASI,
  adaPerintahBerjalan,
  saatPerintahSelesai,
  sudahDonasi,
  tandaiSudahDonasi,
} from '../logic/donasi';
import { bahasa } from '../logic/bahasa';
import { DmBottomSheet, DmButton } from './ui/Primitives';

/** Jeda tenang sesudah perintah/lembar terakhir sebelum popup dibuka. */
export const JEDA_DONASI_MS = 600;

interface PopupDonasiProps {
  /** Tampilan utama siap dan tidak ada hal yang lebih penting. */
  siap: boolean;
  /** Sembunyikan sementara popup yang sudah terbuka. */
  sembunyikan: boolean;
  onSelesai: () => void;
}

export const PopupDonasi: React.FC<PopupDonasiProps> = ({ siap, sembunyikan, onSelesai }) => {
  const [muncul, setMuncul] = useState(false);
  const tautanRef = useRef<HTMLAnchorElement>(null);
  const terbuka = muncul && !sembunyikan;

  useEffect(() => {
    // Donasi lewat QRIS cuma buat Indonesia.
    if (muncul || !siap || bahasa === 'en' || sudahDonasi()) return;
    let timer: number | undefined;
    const jadwalkan = () => {
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        // Masih sibuk atau ada lembar lain: tunggu pemicu berikutnya.
        if (adaPerintahBerjalan() || document.querySelector('[role="dialog"]')) return;
        setMuncul(true);
      }, JEDA_DONASI_MS);
    };
    jadwalkan();
    const berhenti = saatPerintahSelesai(jadwalkan);
    const pengamat = new MutationObserver(jadwalkan);
    pengamat.observe(document.body, { childList: true, subtree: true });
    return () => {
      window.clearTimeout(timer);
      berhenti();
      pengamat.disconnect();
    };
  }, [muncul, siap]);

  useEffect(() => {
    if (!terbuka) return;
    tautanRef.current?.focus();
    const tekan = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSelesai();
    };
    window.addEventListener('keydown', tekan);
    return () => window.removeEventListener('keydown', tekan);
  }, [terbuka, onSelesai]);

  return (
    <DmBottomSheet open={terbuka} onClose={onSelesai} title={TEKS_DONASI.judul}>
      <p className="text-[13px]">{TEKS_DONASI.isi}</p>
      <div className="mt-4 flex flex-col gap-2">
        <a
          ref={tautanRef}
          href={TAUTAN_DUKUNG}
          target="_blank"
          rel="noopener noreferrer"
          // Ditutup sesudah klik diproses, supaya tautan sempat dibuka.
          onClick={() => window.setTimeout(onSelesai, 0)}
          className="inline-flex min-h-11 items-center justify-center rounded-xl border border-brand bg-brand px-4 text-sm font-bold text-on-brand transition hover:border-brand-hover hover:bg-brand-hover"
        >
          {TEKS_DONASI.qris}
        </a>
        <DmButton type="button" variant="secondary" className="min-h-11" onClick={onSelesai}>
          {TEKS_DONASI.nanti}
        </DmButton>
        <DmButton
          type="button"
          variant="ghost"
          className="min-h-11"
          onClick={() => {
            tandaiSudahDonasi();
            onSelesai();
          }}
        >
          {TEKS_DONASI.sudah}
        </DmButton>
      </div>
    </DmBottomSheet>
  );
};
