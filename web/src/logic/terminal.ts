import type { RpcEvent, TerminalOutputEvent } from '@shared/rpc';
import { KodokApi, getKodokTransport, getRpcTarget } from '../bridge/transport';
import { t } from './bahasa';

const MAKS_BARIS = 4000;
const MAKS_KELUARAN = 100_000;
const MAKS_BLOK = 50;
const MAKS_RIWAYAT = 100;
const TUNGGU_PENANDA_MS = 10_000;
const KUNCI_RIWAYAT = 'kakas_terminal_riwayat';

const PESAN_PANJANG = t('Kepanjangan. Maksimal 4000 karakter per baris.', 'Too long. 4000 characters per line max.');
const PESAN_DIAM = t('Terminal nggak nyahut. Cek sambungan ADB, lalu coba lagi.', 'The terminal isn’t answering. Check the ADB connection, then try again.');
const PESAN_TUTUP = t('Sesi terminal sudah ditutup.', 'The terminal session is closed.');
const PESAN_MASIH_JALAN = t('Masih ada yang jalan. Pencet Stop dulu.', 'Something is still running. Tap Stop first.');
/** Native mengirim calon Tab paling banyak segini; kalau penuh, daftarnya mungkin terpotong. */
export const MAKS_CALON = 50;

// --- Merapikan perintah tempelan ---

/** `"isi"` atau `'isi'` yang membungkus seluruh teks dikupas seperti oleh shell komputer. */
function kupasKutip(s: string): string {
  if (/^'[^']*'$/.test(s)) return s.slice(1, -1);
  if (/^"(?:\\.|[^"\\])*"$/.test(s)) return s.slice(1, -1).replace(/\\(["\\$`])/g, '$1');
  return s;
}

/** Null = barisnya dibuang. */
function rapikanBaris(asli: string): string | null {
  const baris = asli.replace(/^\s*\$ /, '');
  const adb = /^\s*adb(?:\s+-s\s+\S+)?\s+(shell|logcat|reboot)(?:\s+(.*))?$/.exec(baris);
  if (!adb) return baris;
  const [, sub, sisa = ''] = adb;
  if (sub !== 'shell') return sisa ? `${sub} ${sisa}` : sub;
  const isi = sisa.trim();
  return isi ? kupasKutip(isi) : null;
}

export function rapikanPerintah(teks: string): string {
  return teks
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map(rapikanBaris)
    .filter((b) => b !== null)
    .join('\n')
    .replace(/\n+$/, '');
}

function cekPanjang(perintah: string): void {
  if (perintah.split('\n').some((b) => b.length > MAKS_BARIS)) throw new Error(PESAN_PANJANG);
}

// --- Lengkapi otomatis (Tab) ---

const PEMISAH = /[\s;|&()<>]/;

export interface KataKursor {
  /** Awal kata di teks mentah (termasuk kutip dan `\`). */
  awal: number;
  /** Isi kata setelah kutip dan `\` dikupas. */
  kata: string;
  /** Kata pertama sebuah perintah. */
  perintah: boolean;
}

/** Kata yang sedang diketik, dari awalnya sampai posisi kursor. */
export function kataDiKursor(teks: string, kursor: number): KataKursor {
  let awal = 0;
  let kata = '';
  let perintah = true;
  let kutip = '';
  for (let i = 0; i < kursor; i++) {
    const c = teks[i];
    if (c === '\\' && kutip !== "'" && i + 1 < kursor) kata += teks[++i];
    else if (kutip) {
      if (c === kutip) kutip = '';
      else kata += c;
    } else if (c === '"' || c === "'") kutip = c;
    else if (!PEMISAH.test(c)) kata += c;
    else {
      if (i > awal) perintah = false;
      if (c === '<' || c === '>') perintah = false;
      // `2>&1` itu pengalihan, bukan perintah baru.
      else if (/[;|(\n]/.test(c) || (c === '&' && !/[<>]/.test(teks[i - 1] ?? ''))) perintah = true;
      awal = i + 1;
      kata = '';
    }
  }
  return { awal, kata, perintah };
}

/** Ganti [awal, kursor) dengan calon. `selesai` = katanya sudah utuh, jadi diberi spasi (kecuali folder). */
export function isiCalon(teks: string, awal: number, kursor: number, calon: string, selesai: boolean) {
  const sisip =
    calon.replace(/[\s\\'"`$*?[\](){}<>|&;#!~]/g, '\\$&') + (selesai && !calon.endsWith('/') ? ' ' : '');
  return { teks: teks.slice(0, awal) + sisip + teks.slice(kursor), kursor: awal + sisip.length };
}

export function awalanBersama(daftar: string[]): string {
  let awalan = daftar[0] ?? '';
  for (const s of daftar) while (!s.startsWith(awalan)) awalan = awalan.slice(0, -1);
  return awalan;
}

// --- Bagikan skrip ---

const AWALAN_BAGIKAN = '# kakas-skrip: ';

export const teksBagikan = (nama: string, isi: string) => `${AWALAN_BAGIKAN}${nama}\n${isi}`;

/** Tempelan hasil "Bagikan": pisahkan nama dari isinya. Null = bukan tempelan begitu. */
export function bacaBagikan(teks: string): { nama: string; isi: string } | null {
  const m = /^# kakas-skrip: (.*)\r?\n/.exec(teks);
  return m ? { nama: m[1].trim().slice(0, 40), isi: teks.slice(m[0].length) } : null;
}

// --- Pengurai aliran PTY ---

export type Potongan =
  | { jenis: 'teks'; teks: string }
  | { jenis: 'bersih' }
  | { jenis: 'penanda'; kode: number; cwd: string };

// Urutan ANSI (CSI, OSC, lainnya) atau penanda prompt.
const TOKEN =
  /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b\r\n]*(?:\x07|\x1b\\)|[ -/]+[0-~]|[0-Z\\^-~])|@@KKS:(\d+):([^\r\n]*?)@@/g;
// Ekor yang mungkin urutan ANSI atau penanda yang belum utuh.
const ANSI_BELUM_UTUH = /\x1b(?:\[[0-?]*[ -/]*|\][^\x07\x1b\r\n]*\x1b?|[ -/]*)$/;
const PENANDA_BELUM_UTUH = /@(?:@(?:K(?:K(?:S(?::(?:\d+(?::[^\r\n]*)?)?)?)?)?)?)?$/;

/** Fungsi murni (tanpa transport): potongan data mentah masuk, teks bersih dan penanda keluar. */
export class PenguraiTerminal {
  private sisa = '';
  /** Sebelum penanda pertama isinya gema baris init: dibuang. */
  private siap = false;

  dorong(data: string): Potongan[] {
    const masuk = this.sisa + data;
    const hasil: Potongan[] = [];
    let teks = '';
    let posisi = 0;
    const keluarkan = () => {
      if (this.siap && teks) hasil.push({ jenis: 'teks', teks: teks.replace(/\r+\n/g, '\n') });
      teks = '';
    };

    for (const m of masuk.matchAll(TOKEN)) {
      teks += masuk.slice(posisi, m.index);
      posisi = m.index + m[0].length;
      if (m[1] !== undefined) {
        keluarkan();
        this.siap = true;
        hasil.push({ jenis: 'penanda', kode: Number(m[1]), cwd: m[2] });
      } else if (m[0] === '\x1b[H' || m[0] === '\x1b[2J') {
        keluarkan();
        if (this.siap) hasil.push({ jenis: 'bersih' });
      }
    }

    const ekor = masuk.slice(posisi);
    const tahan = ANSI_BELUM_UTUH.exec(ekor) ?? PENANDA_BELUM_UTUH.exec(ekor);
    let ditahan = tahan ? ekor.slice(tahan.index) : '';
    teks += tahan ? ekor.slice(0, tahan.index) : ekor;
    // `\r` di ujung bisa jadi awal `\r\n`.
    const cr = /\r+$/.exec(teks);
    if (cr) {
      ditahan = cr[0] + ditahan;
      teks = teks.slice(0, cr.index);
    }
    this.sisa = ditahan;
    keluarkan();
    return hasil;
  }
}

/** Tambah keluaran; `\r` sendirian menimpa baris yang sedang berjalan. */
export function tambahKeluaran(lama: string, teks: string): string {
  let hasil = lama;
  teks.split('\r').forEach((bagian, i) => {
    if (i > 0 && bagian) hasil = hasil.slice(0, hasil.lastIndexOf('\n') + 1);
    hasil += bagian;
  });
  return hasil.slice(-MAKS_KELUARAN);
}

// --- Riwayat perintah (hanya di perangkat, tidak pernah dikirim ke mana pun) ---

export function bacaRiwayat(): string[] {
  try {
    const isi: unknown = JSON.parse(localStorage.getItem(KUNCI_RIWAYAT) ?? '[]');
    return Array.isArray(isi) ? isi.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function tambahRiwayat(perintah: string): void {
  const lama = bacaRiwayat();
  if (lama[lama.length - 1] === perintah) return;
  try {
    localStorage.setItem(KUNCI_RIWAYAT, JSON.stringify([...lama, perintah].slice(-MAKS_RIWAYAT)));
  } catch {
    // penyimpanan penuh/tidak tersedia: riwayat dilewati
  }
}

// --- Sesi (tingkat modul, supaya sesi & isi layar tetap ada saat pindah tab) ---

export interface Blok {
  id: number;
  cwd: string;
  perintah: string;
  keluaran: string;
  kode: number | null;
}

export type StatusTerminal = 'tutup' | 'membuka' | 'siap' | 'jalan';

export interface KeadaanTerminal {
  blok: Blok[];
  cwd: string;
  status: StatusTerminal;
}

type UkurCols = () => number;

export class SesiTerminal {
  private keadaan: KeadaanTerminal = { blok: [], cwd: '/', status: 'tutup' };
  private pendengar = new Set<() => void>();
  private sesi: string | null = null;
  /** Target RPC saat sesi dibuka. */
  private target = 'local';
  private pengurai = new PenguraiTerminal();
  /** Event yang tiba sebelum balasan `terminal.open` (sessionId belum diketahui). */
  private tertahan: RpcEvent[] = [];
  /** Penunggu penanda pertama; ada isinya hanya saat membuka sesi. */
  private menunggu: ((gagal?: Error) => void) | null = null;
  private berlangganan = false;
  private nomor = 0;
  /** Lebar kolom PTY saat ini. */
  private cols = 0;
  /** Penunggu penanda milik `stty cols` yang disisipkan: bukan hasil perintah. */
  private lewati: (() => void) | null = null;

  subscribe = (f: () => void) => {
    this.pendengar.add(f);
    return () => {
      this.pendengar.delete(f);
    };
  };

  getSnapshot = () => this.keadaan;

  private ubah(sebagian: Partial<KeadaanTerminal>) {
    this.keadaan = { ...this.keadaan, ...sebagian };
    this.pendengar.forEach((f) => f());
  }

  private blokBaru(perintah: string): Blok {
    return { id: ++this.nomor, cwd: this.keadaan.cwd, perintah, keluaran: '', kode: null };
  }

  /** Ubah blok terakhir (yang sedang aktif). */
  private blokAkhir(ubahan: (b: Blok) => Partial<Blok>, blok = this.keadaan.blok): Blok[] {
    const akhir = blok[blok.length - 1];
    return akhir ? [...blok.slice(0, -1), { ...akhir, ...ubahan(akhir) }] : blok;
  }

  private terima = (evt: RpcEvent) => {
    if (evt.event !== 'terminal.output' && evt.event !== 'terminal.exit') return;
    const { sessionId, data } = evt.params as TerminalOutputEvent;
    if (this.sesi === null) {
      if (this.keadaan.status === 'membuka') this.tertahan.push(evt);
      return;
    }
    if (sessionId !== this.sesi) return;
    if (evt.event === 'terminal.exit') {
      this.sesi = null;
      this.menunggu?.(new Error(PESAN_TUTUP));
      this.ubah({ status: 'tutup' });
      return;
    }

    let { blok, cwd, status } = this.keadaan;
    for (const p of this.pengurai.dorong(data)) {
      if (p.jenis === 'penanda') {
        // Penanda pertama milik sesi baru, bukan hasil perintah di blok lama.
        if (this.menunggu) this.menunggu();
        else if (this.lewati) {
          this.lewati();
          this.lewati = null;
          continue;
        } else blok = this.blokAkhir(() => ({ kode: p.kode }), blok);
        cwd = p.cwd;
        status = 'siap';
        continue;
      }
      status = 'jalan';
      if (blok.length === 0) blok = [this.blokBaru('')];
      blok = this.blokAkhir(
        (b) => ({ keluaran: p.jenis === 'bersih' ? '' : tambahKeluaran(b.keluaran, p.teks) }),
        blok,
      );
    }
    this.ubah({ blok, cwd, status });
  };

  private tutup() {
    const sesi = this.sesi;
    this.sesi = null;
    if (sesi !== null) void KodokApi.terminalClose(sesi).catch(() => {});
    this.ubah({ status: 'tutup' });
  }

  /** Buka sesi baru (native menutup sesi lama), lalu tunggu shell-nya siap. */
  private async buka(ukurCols: UkurCols): Promise<void> {
    if (!this.berlangganan) {
      this.berlangganan = true;
      getKodokTransport().subscribe(this.terima);
    }
    this.samakanTarget();
    this.sesi = null;
    this.pengurai = new PenguraiTerminal();
    this.tertahan = [];
    this.lewati = null;
    this.cols = ukurCols();
    this.ubah({ status: 'membuka', cwd: '/' });
    try {
      const { sessionId } = await KodokApi.terminalOpen(this.cols);
      this.sesi = sessionId;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => this.menunggu?.(new Error(PESAN_DIAM)), TUNGGU_PENANDA_MS);
        this.menunggu = (gagal) => {
          clearTimeout(timer);
          this.menunggu = null;
          if (gagal) reject(gagal);
          else resolve();
        };
        this.tertahan.splice(0).forEach(this.terima);
      });
    } catch (e) {
      this.tutup();
      throw e;
    }
  }

  /** Target berganti (HP ini <-> HP lain): sesi dan isi layar milik HP sebelumnya dibuang. */
  samakanTarget(): void {
    const target = getRpcTarget();
    if (target === this.target) return;
    this.tutup();
    this.target = target;
    this.ubah({ blok: [], cwd: '/' });
  }

  /** Ada program jalan di sesi milik target sekarang. */
  private sedangJalan(): boolean {
    return this.keadaan.status === 'jalan' && this.target === getRpcTarget();
  }

  /** Id sesi yang siap pakai; buka baru kalau belum ada atau target berganti. */
  private async pastikan(ukurCols: UkurCols): Promise<string> {
    if (this.sesi === null || this.target !== getRpcTarget()) await this.buka(ukurCols);
    if (this.sesi === null) throw new Error(PESAN_TUTUP);
    return this.sesi;
  }

  private async tulis(sesi: string, data: string): Promise<void> {
    try {
      await KodokApi.terminalWrite(sesi, data);
    } catch (e) {
      this.tutup();
      throw e;
    }
  }

  /** Blok perintah baru, lalu kirim. Lebar layar yang berubah disetel dulu. */
  private async mulai(sesi: string, blok: Blok, data: string, ukurCols: UkurCols): Promise<void> {
    this.ubah({ blok: [...this.keadaan.blok, blok].slice(-MAKS_BLOK), status: 'jalan' });
    const cols = ukurCols();
    if (cols !== this.cols) {
      this.cols = cols;
      // `stty` di Android membuang ketikan yang masih antre: perintahnya baru dikirim setelah stty selesai.
      const selesai = new Promise<void>((resolve) => {
        this.lewati = resolve;
        setTimeout(resolve, 2000);
      });
      await this.tulis(sesi, `stty cols ${cols}\n`);
      await selesai;
    }
    await this.tulis(sesi, data);
  }

  async jalankan(teks: string, ukurCols: UkurCols = () => 80): Promise<void> {
    const perintah = rapikanPerintah(teks);
    // Program yang sedang jalan boleh dikirimi baris kosong (minta "tekan Enter").
    if ((!perintah.trim() && !this.sedangJalan()) || this.keadaan.status === 'membuka') return;
    cekPanjang(perintah);
    const sesi = await this.pastikan(ukurCols);

    if (this.keadaan.status !== 'jalan') {
      tambahRiwayat(perintah);
      await this.mulai(sesi, this.blokBaru(perintah), `${perintah}\n`, ukurCols);
      return;
    }
    // Masukan buat program yang sedang berjalan.
    const gema = perintah.replace(/^/gm, '› ') + '\n';
    this.ubah({
      blok: this.blokAkhir((b) => ({
        keluaran: tambahKeluaran(b.keluaran, (b.keluaran && !b.keluaran.endsWith('\n') ? '\n' : '') + gema),
      })),
    });
    await this.tulis(sesi, `${perintah}\n`);
  }

  /** `{ ... }` supaya seluruh skrip terbaca dulu: satu kode keluar, `cd` dan variabel tetap berlaku. */
  async jalankanSkrip(nama: string, isi: string, ukurCols: UkurCols = () => 80): Promise<void> {
    const perintah = rapikanPerintah(isi);
    if (!perintah.trim() || this.keadaan.status === 'membuka') return;
    if (this.sedangJalan()) throw new Error(PESAN_MASIH_JALAN);
    cekPanjang(perintah);
    const sesi = await this.pastikan(ukurCols);
    const blok = { ...this.blokBaru(t(`Skrip: ${nama}`, `Script: ${nama}`)), cwd: '' };
    await this.mulai(sesi, blok, `{\n${perintah}\n}\n`, ukurCols);
  }

  /** Ctrl+D dan kawan-kawan: dikirim mentah ke program yang sedang jalan. */
  async kirimMentah(data: string): Promise<void> {
    if (this.sesi !== null && this.keadaan.status === 'jalan') await this.tulis(this.sesi, data);
  }

  /** Calon Tab. Jalan di luar sesi, jadi program yang sedang jalan nggak terganggu. */
  async lengkapi(kata: string, perintah: boolean, ukurCols: UkurCols = () => 80): Promise<string[]> {
    if (this.keadaan.status === 'membuka') return [];
    const sesi = await this.pastikan(ukurCols);
    const { candidates } = await KodokApi.terminalComplete(sesi, kata, this.keadaan.cwd, perintah);
    return candidates;
  }

  /** Ctrl+C. */
  async hentikan(): Promise<void> {
    if (this.sesi === null) return;
    try {
      await KodokApi.terminalInterrupt(this.sesi);
    } catch (e) {
      this.tutup();
      throw e;
    }
  }

  /** Kosongkan layar; blok yang masih jalan tetap ada supaya keluarannya lanjut tampil. */
  bersihkan(): void {
    const { status, blok } = this.keadaan;
    this.ubah({ blok: status === 'jalan' ? blok.slice(-1).map((b) => ({ ...b, keluaran: '' })) : [] });
  }

  async mulaiUlang(ukurCols: UkurCols = () => 80): Promise<void> {
    if (this.keadaan.status === 'membuka') return;
    await this.buka(ukurCols);
  }
}

export const sesiTerminal = new SesiTerminal();
