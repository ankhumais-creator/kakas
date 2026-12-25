import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GRUP_SIAP_PAKAI,
  SIAP_PAKAI,
  SIAP_PAKAI_BAWAAN,
  SIAP_PAKAI_URL,
  VERSI_SIAP_PAKAI,
  bacaSiapPakai,
  saringSiapPakai,
  segarkanSiapPakai,
} from '../siapPakai';

/** Modul yang sama, dimuat ulang dalam bahasa Inggris. */
async function versiInggris() {
  vi.stubGlobal('BAHASA', 'en');
  vi.resetModules();
  const modul = await import('../siapPakai');
  vi.unstubAllGlobals();
  vi.resetModules();
  return modul;
}

/** Isi berkas situs: kolom lama (Indonesia, dibaca juga oleh Kakas versi lama) ditambah kolom `*En`. */
async function berkasSitus() {
  const en = (await versiInggris()).SIAP_PAKAI_BAWAAN;
  const { versi, grup, daftar } = SIAP_PAKAI_BAWAAN;
  return {
    versi,
    grup,
    grupEn: en.grup,
    daftar: daftar.map(({ grup, judul, ket, pilihan, ...sisa }, n) => ({
      grup,
      judul,
      judulEn: en.daftar[n].judul,
      ket,
      ketEn: en.daftar[n].ket,
      pilihan: pilihan.map(({ label, perintah }, k) => ({ label, labelEn: en.daftar[n].pilihan[k].label, perintah })),
      ...sisa,
    })),
  };
}

const judul = (cari: string, grup: string | null, sdkInt: number, isXiaomi: boolean) =>
  saringSiapPakai(cari, grup, { sdkInt, isXiaomi }).map((i) => i.judul);

describe('siapPakai', () => {
  it('tiap item punya grup dikenal, perintah terisi, dan label unik', () => {
    for (const i of SIAP_PAKAI) {
      expect(GRUP_SIAP_PAKAI).toContain(i.grup);
      expect(i.pilihan.length).toBeGreaterThan(0);
      for (const p of i.pilihan) expect(p.perintah.trim()).not.toBe('');
      expect(new Set(i.pilihan.map((p) => p.label)).size).toBe(i.pilihan.length);
    }
    const kunci = SIAP_PAKAI.map((i) => `${i.grup}/${i.judul}`);
    expect(new Set(kunci).size).toBe(kunci.length);
  });

  it('menyaring merek dan versi Android', () => {
    expect(judul('', null, 34, true)).toContain('Kelas HP');
    expect(judul('', null, 34, true)).not.toContain('Detik di jam');
    expect(judul('', null, 34, false)).toContain('Detik di jam');
    expect(judul('', null, 34, false)).not.toContain('Kelas HP');
    expect(judul('', null, 30, false)).not.toContain('Efek blur');
    expect(judul('', null, 31, false)).toContain('Efek blur');
  });

  it('mencari di judul, ket, dan perintah tanpa peduli huruf besar', () => {
    expect(judul('UKURAN HURUF', null, 34, false)).toEqual(['Ukuran huruf']);
    expect(judul('hp kentang', null, 34, false)).toEqual(['Efek blur']);
    expect(judul('run_any_in_background', null, 34, false)).toEqual(['Larang jalan di background']);
    expect(judul('', 'Jaringan', 34, false)).toEqual(['Wi-Fi', 'Data seluler', 'Mode pesawat', 'Tes koneksi']);
    expect(judul('zzz', null, 34, false)).toEqual([]);
  });
});

const contoh = () => ({
  versi: VERSI_SIAP_PAKAI + 1,
  grup: ['A'],
  daftar: [{ grup: 'A', judul: 'J', pilihan: [{ label: 'L', perintah: 'ls\npwd' }] }],
});

describe('siap-pakai.json', () => {
  it('berkas situs sama dengan sumbernya (perbarui: npx vitest run -u)', async () => {
    await expect(`${JSON.stringify(await berkasSitus(), null, 1)}\n`).toMatchFileSnapshot(
      '../../../public/downloads/siap-pakai.json',
    );
  });

  it('daftar bawaan lolos pemeriksaan', () => {
    expect(bacaSiapPakai(JSON.stringify(SIAP_PAKAI_BAWAAN))).toEqual(SIAP_PAKAI_BAWAAN);
  });

  it('di Inggris memakai kolom *En', async () => {
    const json = JSON.stringify(await berkasSitus());
    const en = await versiInggris();
    expect(en.bacaSiapPakai(json)).toEqual(en.SIAP_PAKAI_BAWAAN);
    const kunci = en.SIAP_PAKAI.map((i) => `${i.grup}/${i.judul}`);
    expect(new Set(kunci).size).toBe(kunci.length);
    for (const i of en.SIAP_PAKAI) expect(new Set(i.pilihan.map((p) => p.label)).size).toBe(i.pilihan.length);
  });

  it('membuang kolom tak dikenal', () => {
    const d = contoh();
    Object.assign(d.daftar[0], { jalankanOtomatis: true });
    expect(bacaSiapPakai(JSON.stringify(d))).toEqual(contoh());
  });

  it('menolak seluruh berkas kalau ada yang salah', () => {
    const rusak = (ubah: (d: any) => void) => {
      const d = contoh();
      ubah(d);
      return bacaSiapPakai(JSON.stringify(d));
    };
    for (const karakter of ['\r', '\t', '\x1b', '\u202e', '\u2066', '\u200b', '\ufeff']) {
      expect(rusak((d) => (d.daftar[0].pilihan[0].perintah = `ls${karakter}`))).toBeNull();
      expect(rusak((d) => (d.daftar[0].judul = `J${karakter}`))).toBeNull();
    }
    expect(rusak((d) => (d.versi = '2'))).toBeNull();
    expect(rusak((d) => (d.grup = Array(21).fill('A')))).toBeNull();
    expect(rusak((d) => (d.daftar = Array(301).fill(d.daftar[0])))).toBeNull();
    expect(rusak((d) => (d.daftar[0].pilihan = Array(21).fill(d.daftar[0].pilihan[0])))).toBeNull();
    expect(rusak((d) => (d.daftar[0].pilihan[0].perintah = 'x'.repeat(2001)))).toBeNull();
    expect(rusak((d) => (d.daftar[0].grup = 'B'))).toBeNull();
    expect(rusak((d) => (d.daftar[0].hanya = 'samsung'))).toBeNull();
    expect(rusak((d) => (d.daftar[0].minSdk = '31'))).toBeNull();
    expect(rusak((d) => (d.grupEn = ['A', 'B']))).toBeNull();
    expect(rusak((d) => (d.daftar[0].judulEn = 'J\u202e'))).toBeNull();
    expect(bacaSiapPakai('bukan json')).toBeNull();
    expect(bacaSiapPakai(JSON.stringify(contoh()) + ' '.repeat(200 * 1024))).toBeNull();
  });
});

describe('segarkanSiapPakai', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('paling sering sekali per 12 jam, pakai versi paling besar, gagal = diam', async () => {
    const simpanan = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => simpanan.get(k) ?? null,
      setItem: (k: string, v: string) => simpanan.set(k, v),
    });
    const JAM = 60 * 60 * 1000;
    const ambil = vi.fn().mockResolvedValue({ ok: true, text: async () => JSON.stringify(contoh()) });

    expect((await segarkanSiapPakai(ambil, 100 * JAM)).versi).toBe(VERSI_SIAP_PAKAI + 1);
    expect(ambil.mock.calls[0][0]).toBe(SIAP_PAKAI_URL);
    expect((await segarkanSiapPakai(ambil, 111 * JAM)).versi).toBe(VERSI_SIAP_PAKAI + 1);
    expect(ambil).toHaveBeenCalledTimes(1);

    ambil.mockRejectedValue(new Error('offline'));
    expect((await segarkanSiapPakai(ambil, 113 * JAM)).versi).toBe(VERSI_SIAP_PAKAI + 1);
    expect(ambil).toHaveBeenCalledTimes(2);

    simpanan.clear();
    expect(await segarkanSiapPakai(ambil, 200 * JAM)).toBe(SIAP_PAKAI_BAWAAN);
  });
});
