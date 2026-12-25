import React, { useEffect, useState } from 'react';
import type { AutopilotScript, AutopilotState } from '@shared/rpc';
import { KodokApi } from '../bridge/transport';
import { bacaBagikan, rapikanPerintah, teksBagikan } from '../logic/terminal';
import { useKotakTampak } from './useKotakTampak';
import { DmBottomSheet, DmButton, DmCard, DmSectionHeader } from './ui/Primitives';

const MAKS_NAMA = 40;
const MAKS_ISI = 8000;

interface TerminalSkripProps {
  bisaJalan: boolean;
  onJalankan: (skrip: AutopilotScript) => void;
  onActionSuccess: (msg: string) => void;
  onActionError: (msg: string) => void;
}

interface Draf {
  id?: string;
  name: string;
  body: string;
}

const pesan = (e: unknown) => (e instanceof Error ? e.message : String(e));

export const TerminalSkrip: React.FC<TerminalSkripProps> = ({
  bisaJalan,
  onJalankan,
  onActionSuccess,
  onActionError,
}) => {
  const [skrip, setSkrip] = useState<AutopilotScript[] | null>(null);
  const [gagal, setGagal] = useState<string | null>(null);
  const [draf, setDraf] = useState<Draf | null>(null);
  const [hapus, setHapus] = useState<AutopilotScript | null>(null);
  const [sibuk, setSibuk] = useState(false);
  const bingkai = useKotakTampak(draf !== null);

  useEffect(() => {
    KodokApi.getScripts()
      .then((s) => setSkrip(s.scripts))
      .catch((e) => setGagal(pesan(e)));
  }, []);

  /** True kalau berhasil. */
  const ubah = async (aksi: () => Promise<AutopilotState>) => {
    setSibuk(true);
    try {
      setSkrip((await aksi()).scripts);
      return true;
    } catch (e) {
      onActionError(pesan(e));
      return false;
    } finally {
      setSibuk(false);
    }
  };

  const simpan = async () => {
    if (!draf) return;
    const name = draf.name.trim();
    const body = rapikanPerintah(draf.body);
    if (!name) return onActionError('Kasih nama dulu.');
    if (!body.trim()) return onActionError('Isinya masih kosong.');
    if (body.length > MAKS_ISI) return onActionError(`Kepanjangan. Maksimal ${MAKS_ISI} karakter.`);
    if (await ubah(() => KodokApi.saveScript({ id: draf.id, name, body }))) {
      setDraf(null);
      onActionSuccess(`Skrip "${name}" disimpan.`);
    }
  };

  const bagikan = async (s: AutopilotScript) => {
    try {
      await navigator.clipboard.writeText(teksBagikan(s.name, s.body));
      onActionSuccess('Tersalin. Tinggal tempel ke teman.');
    } catch {
      onActionError('Nggak bisa nyalin. Buka "Ubah", lalu salin manual.');
    }
  };

  return (
    <DmCard className="space-y-3">
      <DmSectionHeader title="Skrip" />

      {gagal && <p className="text-xs text-danger-ink">{gagal}</p>}
      {skrip?.length === 0 && (
        <p className="text-xs text-muted">
          Belum ada skrip. Simpan beberapa perintah jadi satu, nanti tinggal pencet.
        </p>
      )}
      {skrip?.map((s) => (
        <div key={s.id} className="rounded-2xl border border-line bg-well p-3">
          <div className="truncate text-xs font-bold text-ink">{s.name}</div>
          <code className="mt-0.5 block truncate text-[11px] text-muted">{s.body.split('\n')[0]}</code>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <DmButton type="button" size="sm" variant="primary" disabled={!bisaJalan} onClick={() => onJalankan(s)}>
              Jalankan
            </DmButton>
            <DmButton type="button" size="sm" onClick={() => setDraf({ id: s.id, name: s.name, body: s.body })}>
              Ubah
            </DmButton>
            <DmButton type="button" size="sm" onClick={() => void bagikan(s)}>
              Bagikan
            </DmButton>
            <DmButton type="button" size="sm" variant="ghost" onClick={() => setHapus(s)}>
              Hapus
            </DmButton>
          </div>
        </div>
      ))}

      <DmButton type="button" className="w-full" disabled={!skrip} onClick={() => setDraf({ name: '', body: '' })}>
        Skrip baru
      </DmButton>

      <DmBottomSheet
        open={draf !== null}
        onClose={() => setDraf(null)}
        title={draf?.id ? 'Ubah skrip' : 'Skrip baru'}
        bingkai={bingkai}
        footer={
          <>
            <DmButton type="button" className="flex-1" onClick={() => setDraf(null)}>
              Batal
            </DmButton>
            <DmButton type="button" variant="primary" className="flex-1" disabled={sibuk} onClick={() => void simpan()}>
              Simpan
            </DmButton>
          </>
        }
      >
        {draf && (
          <div className="space-y-2">
            <input
              value={draf.name}
              maxLength={MAKS_NAMA}
              onChange={(e) => setDraf({ ...draf, name: e.target.value })}
              placeholder="Nama skrip"
              aria-label="Nama skrip"
              className="w-full rounded-xl border border-line bg-canvas px-3 py-2 text-[16px] text-ink"
            />
            <textarea
              value={draf.body}
              rows={6}
              onChange={(e) => {
                const tempelan = bacaBagikan(e.target.value);
                setDraf(
                  tempelan
                    ? { ...draf, name: tempelan.nama, body: tempelan.isi }
                    : { ...draf, body: e.target.value },
                );
              }}
              placeholder="Satu perintah per baris"
              aria-label="Isi skrip"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="block w-full resize-none rounded-xl border border-line bg-canvas px-3 py-2 font-mono text-[16px] font-normal leading-6 text-ink"
            />
          </div>
        )}
      </DmBottomSheet>

      <DmBottomSheet
        open={hapus !== null}
        onClose={() => setHapus(null)}
        title={`Hapus "${hapus?.name ?? ''}"?`}
        tone="red"
        footer={
          <>
            <DmButton type="button" className="flex-1" onClick={() => setHapus(null)}>
              Batal
            </DmButton>
            <DmButton
              type="button"
              variant="danger"
              className="flex-1"
              disabled={sibuk}
              onClick={() => {
                const s = hapus;
                setHapus(null);
                if (s) void ubah(() => KodokApi.deleteScript(s.id));
              }}
            >
              Hapus
            </DmButton>
          </>
        }
      >
        Skripnya hilang. Aturan yang pakai skrip ini dimatikan, tile-nya dikosongkan.
      </DmBottomSheet>
    </DmCard>
  );
};
