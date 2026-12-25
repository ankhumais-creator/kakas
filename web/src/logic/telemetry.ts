export const BILLING_API_BASE =
  (import.meta.env.VITE_BILLING_API_BASE as string | undefined)?.replace(/\/+$/, '') ||
  'https://api.kodokapp.com';

// Funnel anonim: hanya hitungan harian + merek/versi Android/versi aplikasi. Tanpa ID perangkat.

interface TelemetryContext {
  brand?: string;
  android?: string;
  appVersion?: string;
}

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const ATTRIBUTION_STORAGE_KEY = 'kodok_utm_ref';

let context: TelemetryContext = {};
let enabled = true;

export function sanitizeAttributionRef(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 16);
}

export function buildWebBrand(ref?: string): string {
  const clean = sanitizeAttributionRef(ref);
  return (clean ? `web_${clean}` : 'web').slice(0, 24);
}

/** Asal kunjungan dari alamat perujuk; hanya nama mesin pencari yang diambil, alamat lengkapnya dibuang. */
export function referrerSource(referrer: string): string {
  let host = '';
  try {
    host = new URL(referrer).hostname.toLowerCase();
  } catch {
    return '';
  }
  if (/^(www\.)?google\.[a-z.]+$/.test(host) || host === 'com.google.android.googlequicksearchbox') return 'google';
  if (/(^|\.)bing\.com$/.test(host)) return 'bing';
  if (/(^|\.)duckduckgo\.com$/.test(host)) return 'duckduckgo';
  if (/(^|\.)search\.yahoo\.com$/.test(host)) return 'yahoo';
  return '';
}

export function captureAttributionRef(
  search?: string,
  storage?: KeyValueStorage | null,
  referrer: string = typeof document !== 'undefined' ? document.referrer : '',
): string {
  let queryRef = '';
  try {
    const rawSearch =
      typeof search === 'string'
        ? search
        : typeof location !== 'undefined'
          ? location.search
          : '';
    if (rawSearch) {
      const params = new URLSearchParams(rawSearch);
      queryRef = sanitizeAttributionRef(params.get('utm_source') ?? params.get('ref'));
    }
  } catch {
    queryRef = '';
  }

  let st: KeyValueStorage | null = storage ?? null;
  if (storage === undefined) {
    try {
      st = typeof sessionStorage === 'undefined' ? null : sessionStorage;
    } catch {
      st = null;
    }
  }

  const newRef = queryRef || referrerSource(referrer);
  if (newRef) {
    try {
      st?.setItem(ATTRIBUTION_STORAGE_KEY, newRef);
    } catch {
      // abaikan
    }
    return newRef;
  }

  try {
    return sanitizeAttributionRef(st?.getItem(ATTRIBUTION_STORAGE_KEY));
  } catch {
    return '';
  }
}

/** Nama halaman untuk statistik: "/hayolo" jadi "hayolo", "/" jadi "beranda". */
export function namaHalaman(path: string): string {
  // /en/kakas dicatat sebagai en-kakas: server hanya menerima huruf, angka, dan tanda hubung.
  return path.replace(/^\/+|\/+$/g, '').replace(/\.html$/, '').replace(/\//g, '-') || 'beranda';
}

const ROBOT = /bot|crawl|spider|slurp|lighthouse|headless|inspectiontool/i;

export function trackWebVisit(fallbackRef?: string): void {
  if (typeof navigator !== 'undefined' && ROBOT.test(navigator.userAgent)) {
    setTelemetryEnabled(false);
    return;
  }
  const ref = captureAttributionRef() || sanitizeAttributionRef(fallbackRef);
  let android = '';
  try {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const m = /Android (\d+(\.\d+)?)/.exec(ua);
    android = m?.[1] ?? '';
  } catch {
    android = '';
  }
  // Kolom appVersion dipakai untuk nama halaman; situs tidak punya versi.
  const appVersion = typeof location !== 'undefined' ? namaHalaman(location.pathname) : '';
  setTelemetryContext({ brand: buildWebBrand(ref), android, appVersion });
  trackEvent('landing_view');
}

export function setTelemetryContext(ctx: TelemetryContext): void {
  context = { ...context, ...ctx };
}

export function setTelemetryEnabled(value: boolean): void {
  enabled = value;
}

function isActive(): boolean {
  if (!enabled) return false;
  if (import.meta.env.DEV) return false;
  try {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('preview')) {
      return false;
    }
  } catch {
    // abaikan
  }
  return true;
}

export function localDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** True bila event sudah tercatat terkirim hari ini. Storage error -> false (boleh kirim). */
export function alreadySentToday(
  event: string,
  storage: KeyValueStorage | null,
  today: string,
): boolean {
  try {
    return !!storage && storage.getItem(`kodok_ev_${event}`) === today;
  } catch {
    return false;
  }
}

export function markSent(event: string, storage: KeyValueStorage | null, today: string): void {
  try {
    storage?.setItem(`kodok_ev_${event}`, today);
  } catch {
    // abaikan
  }
}

function getStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function post(payload: Record<string, unknown>): Promise<Response> {
  return fetch(`${BILLING_API_BASE}/api/events`, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'text/plain' },
    body: JSON.stringify(payload),
  });
}

export function trackEvent(event: string): void {
  if (!isActive()) return;
  const storage = getStorage();
  const today = localDay();
  if (alreadySentToday(event, storage, today)) return;
  try {
    void post({
      event,
      brand: context.brand,
      android: context.android,
      appVersion: context.appVersion,
    })
      .then((res) => {
        if (res.ok) markSent(event, storage, today);
      })
      .catch(() => {});
  } catch {
    // telan semua error
  }
}

// Hitungan pemakaian: pasang dan tetap sekali seumur pemasangan, aktif per hari, bulan per bulan.
// Penandanya hanya disimpan di perangkat.

export interface Pakai {
  mulai?: string;
  aktif?: string;
  bulan?: string;
  tetap?: boolean;
}

export type JenisPakai = 'pasang' | 'aktif' | 'bulan' | 'tetap';

export function perluDikirim(p: Pakai, hariIni: string): JenisPakai[] {
  const hasil: JenisPakai[] = [];
  if (!p.mulai) hasil.push('pasang');
  if (p.aktif !== hariIni) hasil.push('aktif');
  if (p.bulan !== hariIni.slice(0, 7)) hasil.push('bulan');
  if (p.mulai && !p.tetap && Date.parse(hariIni) - Date.parse(p.mulai) >= 7 * 86_400_000) hasil.push('tetap');
  return hasil;
}

const KUNCI_PAKAI = 'kodok_pakai';

function bacaPakai(storage: KeyValueStorage): Pakai {
  try {
    return (JSON.parse(storage.getItem(KUNCI_PAKAI) ?? '{}') as Pakai | null) ?? {};
  } catch {
    return {};
  }
}

let sedangCatat = false;

export async function catatPakai(app: 'kakas'): Promise<void> {
  if (!isActive() || sedangCatat) return;
  const storage = getStorage();
  if (!storage) return;
  sedangCatat = true;
  try {
    const hariIni = localDay();
    const tanda: Record<JenisPakai, Pakai> = {
      pasang: { mulai: hariIni },
      aktif: { aktif: hariIni },
      bulan: { bulan: hariIni.slice(0, 7) },
      tetap: { tetap: true },
    };
    for (const jenis of perluDikirim(bacaPakai(storage), hariIni)) {
      const res = await post({
        event: `${jenis}_${app}`,
        brand: context.brand,
        android: context.android,
        appVersion: context.appVersion,
      });
      if (res.ok) storage.setItem(KUNCI_PAKAI, JSON.stringify({ ...bacaPakai(storage), ...tanda[jenis] }));
    }
  } catch {
    // diam: dicoba lagi pada pemakaian berikutnya
  } finally {
    sedangCatat = false;
  }
}
