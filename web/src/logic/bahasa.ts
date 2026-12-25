/** Bahasa situs dan aplikasi. Ditentukan sekali saat dimuat; menggantinya berarti memuat ulang. */
export type Bahasa = 'id' | 'en';
export type PilihanBahasa = 'auto' | Bahasa;

const ZONA_INDONESIA = ['Asia/Jakarta', 'Asia/Pontianak', 'Asia/Makassar', 'Asia/Ujung_Pandang', 'Asia/Jayapura'];

/** Bahasa Indonesia, atau berada di Indonesia: Indonesia. Selain itu Inggris. */
export function bahasaDari(kode: readonly string[], zona: string): Bahasa {
  return kode.some((k) => /^(id|in)\b/i.test(k)) || ZONA_INDONESIA.includes(zona) ? 'id' : 'en';
}

const sah = (v: unknown): v is Bahasa => v === 'id' || v === 'en';

function tentukan(): Bahasa {
  // Dipasang prerender dan tes sebelum modul ini dimuat.
  const paksa = (globalThis as { BAHASA?: unknown }).BAHASA;
  if (sah(paksa)) return paksa;
  if (import.meta.env.MODE === 'test' || typeof document === 'undefined') return 'id';
  // Situs: bahasa halaman yang di-prerender. Kakas: diteruskan Kotlin lewat ?bahasa=.
  const halaman = document.documentElement.dataset.bahasa;
  if (sah(halaman)) return halaman;
  const alamat = new URLSearchParams(location.search).get('bahasa');
  if (sah(alamat)) return alamat;
  return bahasaDari(navigator.languages ?? [navigator.language], Intl.DateTimeFormat().resolvedOptions().timeZone);
}

export const bahasa: Bahasa = tentukan();

/** Pilihan yang sedang dipakai Kakas, diteruskan Kotlin lewat ?pilihan=. */
export const pilihanBahasa = (): PilihanBahasa => {
  const p = new URLSearchParams(location.search).get('pilihan');
  return sah(p) ? p : 'auto';
};

/** Teks dua bahasa: t('Simpan', 'Save'). */
export const t = <T,>(id: T, en: T): T => (bahasa === 'en' ? en : id);

/** Untuk toLocaleString dan sejenisnya. */
export const LOKAL = t('id-ID', 'en-US');
