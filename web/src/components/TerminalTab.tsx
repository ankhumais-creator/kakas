import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { ArrowDown, ArrowUp, LayoutGrid, Maximize2, Minimize2, Search, WifiOff } from 'lucide-react';
import type { AutopilotScript, BridgeStatusResult, DeviceInventoryResult } from '@shared/rpc';
import { KodokApi, getKodokTransport, isSilentRpcError } from '../bridge/transport';
import { POLA_ISIAN } from '../logic/isian';
import { saringSiapPakai, segarkanSiapPakai, siapPakaiTersimpan } from '../logic/siapPakai';
import {
  type Blok,
  MAKS_CALON,
  awalanBersama,
  bacaRiwayat,
  isiCalon,
  kataDiKursor,
  sesiTerminal,
} from '../logic/terminal';
import { PilihAplikasi } from './PilihAplikasi';
import { TerminalSkrip } from './TerminalSkrip';
import { useKotakTampak } from './useKotakTampak';
import { DmButton, DmCard, DmSectionHeader, cn } from './ui/Primitives';
import { t } from '../logic/bahasa';

const KUNCI_PAHAM = 'kakas_terminal_paham';
const KUNCI_HURUF = 'kakas_terminal_huruf';
const UKURAN_HURUF = [9, 10, 11, 12, 13, 14, 16];
const SIMBOL = ['/', '-', '|', '>', '<', '$', '~', '*', '&', ';', '"', "'", '`'];
const PAKET = t('<paket>', '<package>');

function sudahPaham(): boolean {
  try {
    return localStorage.getItem(KUNCI_PAHAM) === '1';
  } catch {
    return false;
  }
}

function bacaHuruf(): number {
  try {
    const n = Number(localStorage.getItem(KUNCI_HURUF));
    return UKURAN_HURUF.includes(n) ? n : 11;
  } catch {
    return 11;
  }
}

/** Mencegah fokus pindah, supaya keyboard HP nggak menutup. */
const tahanFokus = {
  onPointerDown: (e: React.SyntheticEvent) => e.preventDefault(),
  onMouseDown: (e: React.SyntheticEvent) => e.preventDefault(),
};

interface TerminalTabProps {
  status: BridgeStatusResult | null;
  inventory: DeviceInventoryResult | null;
  onMuatAplikasi: () => Promise<void>;
  onGoToConnection: () => void;
  onActionSuccess: (msg: string) => void;
  onActionError: (msg: string) => void;
}

const BlokLayar = React.memo(function BlokLayar({
  blok,
  onSalin,
  onSimpan,
}: {
  blok: Blok;
  onSalin: (teks: string) => Promise<boolean>;
  onSimpan: (teks: string) => Promise<void>;
}) {
  const [tersalin, setTersalin] = useState(false);
  useEffect(() => setTersalin(false), [blok.keluaran]);
  const tombol = 'select-none rounded-md border border-white/20 px-2 py-0.5 text-[10px] font-bold text-white/70';
  return (
    <div>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 font-bold text-warn">
          {blok.perintah && (blok.cwd ? `${blok.cwd} $ ${blok.perintah}` : blok.perintah)}
        </div>
        {blok.keluaran && (
          <div className="flex shrink-0 gap-1">
            <button type="button" onClick={() => void onSalin(blok.keluaran).then(setTersalin)} className={tombol}>
              {tersalin ? t('Tersalin', 'Copied') : t('Salin', 'Copy')}
            </button>
            <button type="button" onClick={() => void onSimpan(`${blok.perintah}\n${blok.keluaran}`)} className={tombol}>
              {t('Simpan', 'Save')}
            </button>
          </div>
        )}
      </div>
      {blok.keluaran && <div>{blok.keluaran}</div>}
      {blok.kode !== null && blok.kode !== 0 && <div className="text-[10px] text-warn">{t(<>kode {blok.kode}</>, <>code {blok.kode}</>)}</div>}
    </div>
  );
});

const TombolBantu: React.FC<{
  aktif?: boolean;
  label?: string;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ aktif = true, label, onClick, children }) => (
  // `aria-disabled`, bukan `disabled`: tombol mati pun nggak boleh menutup keyboard.
  <button
    type="button"
    aria-label={label}
    aria-disabled={!aktif}
    onClick={() => aktif && onClick()}
    className={cn(
      'flex min-h-8 min-w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-sunken px-2.5 font-mono text-xs font-bold text-ink',
      !aktif && 'opacity-45',
    )}
  >
    {children}
  </button>
);

export const TerminalTab: React.FC<TerminalTabProps> = (props) => {
  const [paham, setPaham] = useState(sudahPaham);
  if (paham) return <Terminal {...props} />;
  return (
    <DmCard tone="amber" className="space-y-3">
      <h2 className="font-dot text-base text-ink">{t('Sebelum mulai', 'Before you start')}</h2>
      <div className="space-y-2 text-xs leading-relaxed text-ink-2">
        <p>
          {t('Terminal ini buat yang sudah paham perintah ADB. Semua perintah langsung jalan, nggak ada yang diblokir dan nggak ditanya lagi.', 'This terminal is for people who know ADB commands. Every command runs right away. Nothing is blocked, and it won’t ask to confirm.')}
        </p>
        <p>
          {t('Salah perintah bisa menghapus data, bikin aplikasi rusak, atau HP nggak bisa nyala. Jangan jalankan perintah yang nggak kamu paham.', 'A wrong command can delete data, break apps, or stop your phone from booting. Don’t run commands you don’t understand.')}
        </p>
        <p>{t('Risikonya kamu tanggung sendiri.', 'Use at your own risk.')}</p>
      </div>
      <DmButton
        type="button"
        variant="primary"
        className="w-full"
        onClick={() => {
          try {
            localStorage.setItem(KUNCI_PAHAM, '1');
          } catch {
            // penyimpanan tidak tersedia: peringatan muncul lagi lain kali
          }
          setPaham(true);
        }}
      >
        {t('Aku paham, buka', 'I understand, open it')}
      </DmButton>
    </DmCard>
  );
};

function Terminal({
  status,
  inventory,
  onMuatAplikasi,
  onGoToConnection,
  onActionSuccess,
  onActionError,
}: TerminalTabProps) {
  const isPreview = getKodokTransport().kind === 'preview';
  const adbReady = isPreview || status?.state === 'connected';
  const sesi = useSyncExternalStore(sesiTerminal.subscribe, sesiTerminal.getSnapshot);
  const jalan = sesi.status === 'jalan';
  const membuka = sesi.status === 'membuka';

  const [teks, setTeks] = useState('');
  const [cari, setCari] = useState('');
  const [grup, setGrup] = useState<string | null>(null);
  const [siap, setSiap] = useState(siapPakaiTersimpan);
  const [huruf, setHuruf] = useState(bacaHuruf);
  const [penuh, setPenuh] = useState(false);
  const [pilihBuka, setPilihBuka] = useState(false);
  /** Calon Tab; cuma tampil selama teksnya belum berubah. */
  const [calon, setCalon] = useState<{ teks: string; awal: number; kursor: number; daftar: string[] } | null>(null);
  const kotak = useKotakTampak(penuh);

  // Halaman di belakang layar penuh nggak boleh ikut tergulir.
  useEffect(() => {
    if (!penuh) return;
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.documentElement.style.overflow = '';
    };
  }, [penuh]);
  const layarRef = useRef<HTMLDivElement>(null);
  const hurufRef = useRef<HTMLSpanElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** False selama pengguna menggulir ke atas. */
  const menempel = useRef(true);
  /** Posisi di riwayat; null = sedang mengetik yang baru. */
  const posisi = useRef<number | null>(null);
  const draf = useRef('');

  useEffect(() => {
    sesiTerminal.samakanTarget();
    void segarkanSiapPakai().then(setSiap);
  }, []);

  useLayoutEffect(() => {
    const el = layarRef.current;
    if (el && menempel.current) el.scrollTop = el.scrollHeight;
  }, [sesi.blok, huruf, penuh, kotak?.height]);

  // Kotak membesar mengikuti isi (maks 6 baris, dibatasi max-height).
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [teks, penuh]);

  const lapor = (e: unknown) => {
    if (!isSilentRpcError(e)) onActionError(e instanceof Error ? e.message : String(e));
  };

  const ukurCols = () => {
    const layar = layarRef.current;
    const lebar = (hurufRef.current?.getBoundingClientRect().width ?? 0) / 10;
    return layar && lebar ? Math.min(400, Math.max(20, Math.floor((layar.clientWidth - 24) / lebar))) : 80;
  };

  const ubahHuruf = (arah: -1 | 1) => {
    const baru = UKURAN_HURUF[UKURAN_HURUF.indexOf(huruf) + arah];
    if (!baru) return;
    setHuruf(baru);
    try {
      localStorage.setItem(KUNCI_HURUF, String(baru));
    } catch {
      // penyimpanan tidak tersedia: ukuran balik ke bawaan lain kali
    }
  };

  const jalankan = () => {
    if (!adbReady || membuka || (!jalan && !teks.trim())) return;
    const dikirim = teks;
    setTeks('');
    posisi.current = null;
    menempel.current = true;
    sesiTerminal.jalankan(dikirim, ukurCols).catch((e) => {
      setTeks((kini) => kini || dikirim);
      lapor(e);
    });
  };

  const hentikan = () => void sesiTerminal.hentikan().catch(lapor);
  const kirimMentah = (data: string) => void sesiTerminal.kirimMentah(data).catch(lapor);

  const telusuri = (arah: -1 | 1) => {
    const riwayat = bacaRiwayat();
    const lama = posisi.current ?? riwayat.length;
    if (posisi.current === null) draf.current = teks;
    const baru = Math.min(riwayat.length, Math.max(0, lama + arah));
    posisi.current = baru === riwayat.length ? null : baru;
    setTeks(riwayat[baru] ?? draf.current);
  };

  /** Ganti isi kotak dan taruh kursor, tanpa memindah fokus. */
  const tulis = (baru: string, kursor: number) => {
    flushSync(() => setTeks(baru));
    inputRef.current?.setSelectionRange(kursor, kursor);
  };

  const sisip = (tambahan: string) => {
    const awal = inputRef.current?.selectionStart ?? teks.length;
    const akhir = inputRef.current?.selectionEnd ?? awal;
    tulis(teks.slice(0, awal) + tambahan + teks.slice(akhir), awal + tambahan.length);
  };

  /** Isi kotak masukan saja; `<...>` pertama langsung terpilih supaya gampang diganti. */
  const pakai = (perintah: string) => {
    flushSync(() => setTeks(perintah));
    posisi.current = null;
    const el = inputRef.current;
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.focus({ preventScroll: true });
    const isian = POLA_ISIAN.exec(perintah);
    el.setSelectionRange(isian?.index ?? perintah.length, isian ? isian.index + isian[0].length : perintah.length);
  };

  const lengkapi = async () => {
    const asal = teks;
    const kursor = inputRef.current?.selectionStart ?? asal.length;
    const { awal, kata, perintah } = kataDiKursor(asal, kursor);
    try {
      const daftar = await sesiTerminal.lengkapi(kata, perintah, ukurCols);
      // Teksnya sudah berubah selagi menunggu: calonnya basi.
      if (daftar.length === 0 || inputRef.current?.value !== asal) return;
      if (daftar.length === 1) {
        const hasil = isiCalon(asal, awal, kursor, daftar[0], true);
        tulis(hasil.teks, hasil.kursor);
        return;
      }
      const bersama = awalanBersama(daftar);
      // Daftar yang terpotong nggak bisa dipercaya awalan bersamanya.
      const hasil =
        daftar.length < MAKS_CALON && bersama.length > kata.length
          ? isiCalon(asal, awal, kursor, bersama, false)
          : { teks: asal, kursor };
      if (hasil.teks !== asal) tulis(hasil.teks, hasil.kursor);
      setCalon({ teks: hasil.teks, awal, kursor: hasil.kursor, daftar });
    } catch (e) {
      lapor(e);
    }
  };

  const pilihAplikasi = (paket: string) => {
    setPilihBuka(false);
    if (!teks.includes(PAKET)) return sisip(paket);
    const baru = teks.split(PAKET).join(paket);
    if (POLA_ISIAN.test(baru)) pakai(baru);
    else tulis(baru, baru.length);
  };

  const jalankanSkrip = (skrip: AutopilotScript) => {
    if (POLA_ISIAN.test(skrip.body)) return pakai(skrip.body);
    menempel.current = true;
    layarRef.current?.scrollIntoView({ block: 'center' });
    sesiTerminal.jalankanSkrip(skrip.name, skrip.body, ukurCols).catch(lapor);
  };

  // Harus stabil supaya BlokLayar (memo) nggak ikut render ulang; callback dari props boleh versi pertama.
  const salin = useCallback(async (isi: string) => {
    try {
      await navigator.clipboard.writeText(isi);
      return true;
    } catch {
      onActionError(t('Nggak bisa nyalin. Tahan teksnya buat salin manual.', 'Couldn’t copy. Hold the text to copy it manually.'));
      return false;
    }
  }, []);

  const simpanKeluaran = useCallback(async (isi: string) => {
    try {
      const { path } = await KodokApi.terminalSaveOutput(isi);
      onActionSuccess(t(`Tersimpan di ${path}.`, `Saved to ${path}.`));
    } catch (e) {
      lapor(e);
    }
  }, []);

  const daftar = saringSiapPakai(
    cari,
    grup,
    { sdkInt: status?.device.sdkInt ?? 0, isXiaomi: status?.device.isMiuiOrHyperOs ?? false },
    siap.daftar,
  );

  return (
    <div className="space-y-4">
      {!adbReady && (
        <DmCard tone="amber">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-warn-ink" />
              <div>
                <div className="font-dot text-sm text-ink">{t('ADB belum terhubung', 'ADB not connected')}</div>
                <p className="mt-0.5 text-xs text-muted-2">{t('Terminal butuh Debugging nirkabel.', 'Terminal needs Wireless debugging.')}</p>
              </div>
            </div>
            <DmButton type="button" size="sm" variant="amber" onClick={onGoToConnection}>
              {t('Hubungkan', 'Connect')}
            </DmButton>
          </div>
        </DmCard>
      )}

      {/* Layar penuh pakai elemen yang sama, supaya isi dan fokusnya nggak hilang. */}
      <DmCard
        role={penuh ? 'dialog' : undefined}
        aria-modal={penuh || undefined}
        aria-label={penuh ? t('Terminal layar penuh', 'Full screen terminal') : undefined}
        style={kotak}
        className={cn('flex flex-col gap-2 p-3', penuh && 'fixed inset-0 z-50 m-0 rounded-none border-0 p-2')}
      >
        <div className="flex shrink-0 items-center gap-1" {...tahanFokus}>
          <DmButton type="button" size="sm" variant="ghost" className="px-2" onClick={() => sesiTerminal.bersihkan()}>
            {t('Bersihkan', 'Clear')}
          </DmButton>
          <DmButton
            type="button"
            size="sm"
            variant="ghost"
            className="px-2"
            disabled={!adbReady || membuka}
            onClick={() => {
              menempel.current = true;
              sesiTerminal.mulaiUlang(ukurCols).catch(lapor);
            }}
          >
            {t('Mulai ulang', 'Restart')}
          </DmButton>
          <DmButton
            type="button"
            size="sm"
            variant="ghost"
            className="ml-auto px-2"
            aria-label={t('Kecilkan huruf', 'Smaller text')}
            disabled={huruf === UKURAN_HURUF[0]}
            onClick={() => ubahHuruf(-1)}
          >
            A-
          </DmButton>
          <DmButton
            type="button"
            size="sm"
            variant="ghost"
            className="px-2"
            aria-label={t('Besarkan huruf', 'Bigger text')}
            disabled={huruf === UKURAN_HURUF[UKURAN_HURUF.length - 1]}
            onClick={() => ubahHuruf(1)}
          >
            A+
          </DmButton>
          {/* "Tutup dialog" dicari tombol Kembali HP (MainActivity). */}
          <DmButton
            type="button"
            size="sm"
            variant="ghost"
            className="px-2"
            aria-label={penuh ? t('Tutup dialog', 'Close dialog') : t('Layar penuh', 'Full screen')}
            onClick={() => setPenuh(!penuh)}
          >
            {penuh ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </DmButton>
        </div>

        <div
          ref={layarRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            menempel.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }}
          style={{ fontSize: huruf }}
          className={cn(
            'relative select-text space-y-2 overflow-y-scroll [overflow-anchor:none] whitespace-pre-wrap break-all rounded-2xl bg-scrim p-3 font-mono font-normal leading-relaxed text-white/90',
            penuh ? 'min-h-0 flex-1 overscroll-contain' : 'h-[45vh]',
          )}
        >
          <span ref={hurufRef} aria-hidden="true" className="invisible absolute whitespace-pre">
            MMMMMMMMMM
          </span>
          {sesi.blok.length === 0 ? (
            <div className="break-normal text-white/60">{t('Ketik perintah di bawah, atau pilih yang siap pakai.', 'Type a command below, or pick a ready-made one.')}</div>
          ) : (
            sesi.blok.map((b) => <BlokLayar key={b.id} blok={b} onSalin={salin} onSimpan={simpanKeluaran} />)
          )}
        </div>

        <div
          className="flex shrink-0 gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          {...tahanFokus}
        >
          <TombolBantu aktif={adbReady && !membuka} onClick={() => void lengkapi()}>
            Tab
          </TombolBantu>
          <TombolBantu aktif={jalan} onClick={hentikan}>
            Ctrl+C
          </TombolBantu>
          <TombolBantu aktif={jalan} onClick={() => kirimMentah('\u0004')}>
            Ctrl+D
          </TombolBantu>
          <TombolBantu aktif={jalan} onClick={() => kirimMentah('\u001a')}>
            Ctrl+Z
          </TombolBantu>
          <TombolBantu aktif={jalan} onClick={() => kirimMentah('\u001b')}>
            Esc
          </TombolBantu>
          <TombolBantu label={t('Perintah sebelumnya', 'Previous command')} onClick={() => telusuri(-1)}>
            <ArrowUp className="h-4 w-4" />
          </TombolBantu>
          <TombolBantu label={t('Perintah berikutnya', 'Next command')} onClick={() => telusuri(1)}>
            <ArrowDown className="h-4 w-4" />
          </TombolBantu>
          <TombolBantu label={t('Sisipkan aplikasi', 'Insert app')} onClick={() => setPilihBuka(true)}>
            <LayoutGrid className="h-4 w-4" />
          </TombolBantu>
          {SIMBOL.map((s) => (
            <TombolBantu key={s} onClick={() => sisip(s)}>
              {s}
            </TombolBantu>
          ))}
        </div>

        {calon && calon.teks === teks && (
          <div className="flex max-h-24 shrink-0 flex-wrap gap-1.5 overflow-y-auto" {...tahanFokus}>
            {calon.daftar.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  const hasil = isiCalon(calon.teks, calon.awal, calon.kursor, c, true);
                  tulis(hasil.teks, hasil.kursor);
                  setCalon(null);
                }}
                className="max-w-full truncate rounded-lg border border-line bg-surface px-2 py-1 font-mono text-[11px] text-ink"
              >
                {/* Folder induknya sudah ada di kotak: cukup nama terakhir. */}
                {c.slice(c.lastIndexOf('/', c.length - 2) + 1)}
              </button>
            ))}
          </div>
        )}

        {teks.includes(PAKET) && (
          <DmButton type="button" size="sm" variant="amber" className="shrink-0" onClick={() => setPilihBuka(true)}>
            {t('Pilih aplikasi', 'Pick an app')}
          </DmButton>
        )}

        <textarea
          ref={inputRef}
          value={teks}
          rows={1}
          onChange={(e) => {
            setTeks(e.target.value);
            setCalon(null);
          }}
          onKeyDown={(e) => {
            // Tanpa cek isComposing: keyboard Android selalu "composing" saat tombol kirimnya dipencet.
            if (e.key !== 'Enter' || e.shiftKey) return;
            e.preventDefault();
            jalankan();
          }}
          placeholder={t('Ketik perintah', 'Type a command')}
          aria-label={t('Ketik perintah', 'Type a command')}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          className="block max-h-[162px] w-full shrink-0 resize-none rounded-xl border border-line bg-canvas px-3 py-2 font-mono text-[16px] font-normal leading-6 text-ink"
        />

        <div className="flex shrink-0 gap-2" {...(jalan && tahanFokus)}>
          <DmButton
            type="button"
            variant="primary"
            className="flex-1"
            disabled={!adbReady || membuka || (!jalan && !teks.trim())}
            onClick={jalankan}
          >
            {jalan ? t('Kirim', 'Send') : t('Jalankan', 'Run')}
          </DmButton>
          {jalan && (
            <DmButton type="button" variant="danger" onClick={hentikan}>
              Stop
            </DmButton>
          )}
        </div>

        {!penuh && <p className="text-[11px] text-muted">{t('Nilai lama dari settings put dicatat di tab Snapshot.', 'Old values from settings put are recorded in the Snapshot tab.')}</p>}
      </DmCard>

      <TerminalSkrip
        bisaJalan={adbReady && !membuka}
        onJalankan={jalankanSkrip}
        onActionSuccess={onActionSuccess}
        onActionError={onActionError}
      />

      <DmCard className="space-y-3">
        <DmSectionHeader
          title={t('Siap pakai', 'Ready-made')}
          subtitle={t('Pencet satu, perintahnya masuk ke kotak. Ubah dulu kalau perlu, lalu jalankan. Kalau nggak ngefek, berarti HP-mu nggak bisa.', 'Tap one and the command goes into the box. Edit it if needed, then run it. If nothing happens, your phone doesn’t support it.')}
        />
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            value={cari}
            onChange={(e) => setCari(e.target.value)}
            placeholder={t('Cari perintah', 'Search commands')}
            aria-label={t('Cari perintah', 'Search commands')}
            className="w-full rounded-xl border border-line bg-canvas py-2 pl-8 pr-3 text-xs text-ink"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {[null, ...siap.grup].map((g) => (
            <button
              key={g ?? 'Semua'}
              type="button"
              aria-pressed={grup === g}
              onClick={() => setGrup(g)}
              className={cn(
                'rounded-full border px-2.5 py-1 text-[11px] font-bold transition',
                grup === g ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface text-muted hover:bg-sunken',
              )}
            >
              {g ?? t('Semua', 'All')}
            </button>
          ))}
        </div>

        {daftar.length === 0 ? (
          <p className="text-xs text-muted">{t('Nggak ketemu. Coba kata lain.', 'Nothing found. Try another word.')}</p>
        ) : (
          <div className="space-y-2">
            {daftar.map((i) => (
              <div key={`${i.grup}/${i.judul}`} className="rounded-2xl border border-line bg-well p-3">
                <div className="text-xs font-bold text-ink">{i.judul}</div>
                {i.ket && <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{i.ket}</p>}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {i.pilihan.map((p) => (
                    <DmButton key={p.label} type="button" size="sm" onClick={() => pakai(p.perintah)}>
                      {p.label}
                    </DmButton>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </DmCard>

      <PilihAplikasi
        open={pilihBuka}
        inventory={inventory}
        adbReady={adbReady}
        onMuat={onMuatAplikasi}
        onPilih={pilihAplikasi}
        onClose={() => setPilihBuka(false)}
      />
    </div>
  );
}
