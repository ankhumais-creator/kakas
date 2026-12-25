/** Pasangan alamat Indonesia dan Inggris, dan aturan pengalihannya. Murni: dipakai situs dan functions/_middleware.js. */

export const PASANGAN: Record<string, string> = {
  '/': '/en',
  '/kakas': '/en/kakas',
  '/manki': '/en/manki',
  '/remote-tv': '/en/remote-tv',
  '/adzan': '/en/adzan',
  '/fibud': '/en/fibud',
  '/jembatan-file-ai': '/en/jembatan-file-ai',
  '/hayolo': '/en/hayolo',
  '/dukung': '/en/support',
  '/saran': '/en/feedback',
  '/panduan': '/en/guide',
  '/syarat-ketentuan': '/en/terms',
  '/privasi': '/en/privacy',
  '/kontak': '/en/contact',
  '/hapus-iklan-hyperos': '/en/remove-hyperos-ads',
  '/debloat-android': '/en/debloat-android-without-root',
  '/mode-dumbphone': '/en/dumbphone-mode-android',
  '/hapus-aplikasi-bawaan-xiaomi': '/en/remove-xiaomi-bloatware',
  '/hapus-aplikasi-bawaan-samsung': '/en/remove-samsung-bloatware',
  '/hapus-aplikasi-bawaan-oppo-realme': '/en/remove-oppo-realme-bloatware',
  '/hapus-aplikasi-bawaan-vivo': '/en/remove-vivo-bloatware',
  '/hapus-aplikasi-bawaan-infinix-tecno': '/en/remove-infinix-tecno-bloatware',
  '/blokir-internet-aplikasi-tanpa-vpn': '/en/block-app-internet-without-vpn',
  '/only-root-can-delete-system-app': '/en/only-root-can-delete-system-app',
  '/aplikasi-bawaan-yang-boleh-dihapus': '/en/safe-to-remove-android-apps',
  '/hapus-iklan-di-hp': '/en/stop-ads-on-android',
  '/dns-anti-iklan': '/en/ad-blocking-dns',
  '/aplikasi-tidak-bisa-dihapus': '/en/cant-uninstall-app-android',
  '/cara-install-xapk': '/en/install-xapk-apks-apkm',
  '/cara-mengubah-dpi-hp': '/en/change-dpi-android',
  '/aplikasi-kasir-tanpa-internet': '/en/offline-pos-app',
  '/catat-stok-warung-di-hp': '/en/track-shop-inventory-on-phone',
  '/adzan-tidak-bunyi-di-hp': '/en/adhan-not-playing-on-android',
  '/arah-kiblat-pakai-hp': '/en/find-qibla-with-phone',
  '/remote-tv-android-hilang': '/en/lost-android-tv-remote',
  '/remote-tv-android-dari-iphone': '/en/control-android-tv-from-iphone',
  '/catat-keuangan-harian': '/en/track-daily-spending',
  '/cek-hp-bekas-sebelum-beli': '/en/check-used-phone-before-buying',
  '/cek-hp-bekas-masih-kredit': '/en/check-used-phone-still-financed',
  '/cek-kesehatan-baterai-hp': '/en/check-android-battery-health',
};

const BALIK = Object.fromEntries(Object.entries(PASANGAN).map(([id, en]) => [en, id]));

/** Alamat yang sama dalam bahasa lain, atau undefined kalau halamannya tidak berpasangan. */
export const pasangan = (jalur: string): string | undefined => PASANGAN[jalur] ?? BALIK[jalur];

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|lighthouse|inspectiontool/i;

export interface Pengunjung {
  jalur: string;
  /** Kode negara dari Cloudflare. */
  negara?: string;
  bahasaBrowser: string;
  agen: string;
  /** Isi cookie `bahasa`: pilihan pengunjung sendiri. */
  pilihan?: string;
}

/** Alamat tujuan kalau pengunjung perlu dialihkan ke bahasa lain. */
export function alihan(p: Pengunjung): string | undefined {
  const inggris = p.jalur === '/en' || p.jalur.startsWith('/en/');
  if (p.pilihan === 'id') return inggris ? pasangan(p.jalur) : undefined;
  if (p.pilihan === 'en') return inggris ? undefined : pasangan(p.jalur);
  // Yang sengaja membuka alamat Inggris dibiarkan. Bot harus bisa membaca kedua bahasa.
  if (inggris || !p.bahasaBrowser || BOT.test(p.agen)) return undefined;
  const indonesia = p.negara === 'ID' || /(^|,)\s*(id|in)\b/i.test(p.bahasaBrowser);
  return indonesia ? undefined : pasangan(p.jalur);
}
