import type { KodokTransport } from '../bridge/transport';

/** Semua teks dan tautan donasi/saran Kakas ada di sini. */
export const TEKS_DONASI = {
  judul: 'Aplikasi ini gratis',
  isi: 'Kalau kepake, boleh dukung pakai donasi. Jumlahnya bebas.',
  qris: 'Donasi lewat QRIS',
  nanti: 'Nanti aja',
  sudah: 'Aku sudah donasi',
  saran: 'Kirim saran',
  dukung: 'Dukung pakai donasi',
};

export const TAUTAN_DUKUNG = 'https://kodokapp.com/dukung';

export function tautanSaran(versi: string | undefined): string {
  const v = (versi ?? '').replace(/^v/, '');
  return `https://kodokapp.com/saran?app=kakas&v=${encodeURIComponent(v)}`;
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
