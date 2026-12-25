import { describe, expect, it } from 'vitest';
import {
  alreadySentToday,
  buildWebBrand,
  captureAttributionRef,
  markSent,
  namaHalaman,
  perluDikirim,
  sanitizeAttributionRef,
} from '../telemetry';

function memStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    m,
  };
}

describe('dedup harian', () => {
  it('belum terkirim sampai ditandai; setelah ditandai tidak kirim lagi hari itu', () => {
    const st = memStorage();
    expect(alreadySentToday('app_open', st, '2026-12-16')).toBe(false);
    expect(alreadySentToday('app_open', st, '2026-12-16')).toBe(false);
    markSent('app_open', st, '2026-12-16');
    expect(alreadySentToday('app_open', st, '2026-12-16')).toBe(true);
    expect(st.m.get('kodok_ev_app_open')).toBe('2026-12-16');
  });

  it('event berbeda dihitung terpisah', () => {
    const st = memStorage();
    markSent('app_open', st, '2026-12-16');
    expect(alreadySentToday('scan_ok', st, '2026-12-16')).toBe(false);
  });

  it('kirim lagi di hari berikutnya', () => {
    const st = memStorage();
    markSent('app_open', st, '2026-12-16');
    expect(alreadySentToday('app_open', st, '2026-12-17')).toBe(false);
  });

  it('storage melempar error -> tetap boleh kirim, tanpa throw', () => {
    const bad = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    };
    expect(alreadySentToday('app_open', bad, '2026-12-16')).toBe(false);
    expect(() => markSent('app_open', bad, '2026-12-16')).not.toThrow();
    expect(alreadySentToday('app_open', null, '2026-12-16')).toBe(false);
    expect(() => markSent('app_open', null, '2026-12-16')).not.toThrow();
  });
});

describe('hitungan pemakaian', () => {
  it('pertama kali: pasang, aktif, bulan', () => {
    expect(perluDikirim({}, '2026-12-23')).toEqual(['pasang', 'aktif', 'bulan']);
  });

  it('sudah tercatat hari ini -> tidak ada', () => {
    expect(perluDikirim({ mulai: '2026-12-23', aktif: '2026-12-23', bulan: '2026-12' }, '2026-12-23')).toEqual([]);
  });

  it('tetap sesudah 7 hari, sekali saja', () => {
    const p = { mulai: '2026-12-28', aktif: '2027-01-03', bulan: '2027-01' };
    expect(perluDikirim(p, '2027-01-03')).toEqual([]);
    expect(perluDikirim(p, '2027-01-04')).toEqual(['aktif', 'tetap']);
    expect(perluDikirim({ ...p, tetap: true }, '2027-01-04')).toEqual(['aktif']);
  });
});

it('nama halaman dari alamat', () => {
  expect(namaHalaman('/')).toBe('beranda');
  expect(namaHalaman('/hayolo')).toBe('hayolo');
  expect(namaHalaman('/dns-anti-iklan.html')).toBe('dns-anti-iklan');
});

describe('atribusi UTM web', () => {
  it('menyaring karakter, mempertahankan ke sessionStorage, dan membentuk brand web', () => {
    const ss = memStorage();
    expect(sanitizeAttributionRef(' FB-Ojol!! ')).toBe('fb-ojol');
    expect(buildWebBrand('fb_ojol')).toBe('web_fb_ojol');
    expect(buildWebBrand('')).toBe('web');

    expect(captureAttributionRef('?utm_source=fb_xiaomi', ss)).toBe('fb_xiaomi');
    // Navigasi berikutnya tanpa query tetap memakai sumber sesi.
    expect(captureAttributionRef('', ss)).toBe('fb_xiaomi');
  });

  it('mencatat kunjungan dari mesin pencari, utm tetap diutamakan, situs lain diabaikan', () => {
    const ss = memStorage();
    expect(captureAttributionRef('', memStorage(), 'https://mail.google.com/')).toBe('');
    expect(captureAttributionRef('', memStorage(), 'https://kodokapp.com/lite')).toBe('');
    expect(captureAttributionRef('?utm_source=fb', memStorage(), 'https://www.google.com/')).toBe('fb');
    expect(captureAttributionRef('', ss, 'https://www.google.co.id/')).toBe('google');
    expect(captureAttributionRef('', ss, 'https://kodokapp.com/')).toBe('google');
    expect(
      captureAttributionRef('', memStorage(), 'android-app://com.google.android.googlequicksearchbox/'),
    ).toBe('google');
  });
});
