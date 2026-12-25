import type { KodokTransport } from '../bridge/transport';
import { t } from './bahasa';
import { tautanSitus } from './tautanSitus';

/** Semua teks dan tautan donasi/saran Kakas ada di sini. */
export const TEKS_DONASI = {
  judul: t('Aplikasi ini gratis', 'This app is free'),
  isi: t('Kalau kepake, boleh dukung pakai donasi. Jumlahnya bebas.', 'If it helps you, you can chip in. Any amount.'),
  qris: t('Donasi lewat QRIS', 'Donate with QRIS'),
  nanti: t('Nanti aja', 'Not now'),
  sudah: t('Aku sudah donasi', 'I already donated'),
  saran: t('Kirim saran', 'Send feedback'),
  dukung: t('Dukung pakai donasi', 'Support with a donation'),
};

export const TAUTAN_DUKUNG = tautanSitus('https://kodokapp.com/dukung');

export function tautanSaran(versi: string | undefined): string {
  const v = (versi ?? '').replace(/^v/, '');
  return tautanSitus(`https://kodokapp.com/saran?app=kakas&v=${encodeURIComponent(v)}`);
}

const KUNCI = 'sudah_donasi';

export function sudahDonasi(): boolean {
  try {
    return localStorage.getItem(KUNCI) === '1';
  } catch {
    return false;
  }
}

export function tandaiSudahDonasi(): void {
  try {
    localStorage.setItem(KUNCI, '1');
  } catch {
    // penyimpanan tidak tersedia: popup muncul lagi lain kali
  }
}

// Hitungan perintah ADB yang sedang berjalan, supaya popup tidak muncul di tengah aksi.
let berjalan = 0;
const pendengar = new Set<() => void>();
const dipantau = new WeakSet<KodokTransport>();

export function pantauPerintah(transport: KodokTransport): void {
  if (dipantau.has(transport)) return;
  dipantau.add(transport);
  const asli = transport.call.bind(transport);
  const kabari = () => pendengar.forEach((f) => f());
  transport.call = <R, P>(method: string, params?: P, timeoutMs?: number) => {
    berjalan++;
    return asli<R, P>(method, params, timeoutMs).finally(() => {
      berjalan--;
      kabari();
    });
  };
}

export const adaPerintahBerjalan = () => berjalan > 0;

export function saatPerintahSelesai(f: () => void): () => void {
  pendengar.add(f);
  return () => {
    pendengar.delete(f);
  };
}
