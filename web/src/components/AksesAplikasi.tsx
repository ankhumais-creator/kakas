import React, { useCallback, useEffect, useState } from 'react';
import type { AksesStatusResult } from '@shared/rpc';
import { KodokApi, getKodokTransport } from '../bridge/transport';
import { AppIcon } from './AppIcon';
import { DmButton, DmCard, DmSectionHeader } from './ui/Primitives';
import { Switch } from './ui/Switch';
import { t } from '../logic/bahasa';

interface AksesAplikasiProps {
  adbReady: boolean;
  disabled: boolean;
  onActionSuccess: (msg: string) => void;
  onActionError: (msg: string) => void;
}

const pesan = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Aplikasi lain yang mendukung Shizuku memakai akses ADB lewat Kakas, seizin pengguna. */
export const AksesAplikasi: React.FC<AksesAplikasiProps> = ({ adbReady, disabled, onActionSuccess, onActionError }) => {
  const [akses, setAkses] = useState<AksesStatusResult | null>(null);
  const [sibuk, setSibuk] = useState(false);

  const muat = useCallback(() => KodokApi.aksesStatus().then(setAkses).catch(() => {}), []);

  useEffect(() => {
    void muat();
    // Balik dari aplikasi lain: bisa saja ada yang baru dipasang atau baru diizinkan.
    const saatTampil = () => document.visibilityState === 'visible' && void muat();
    document.addEventListener('visibilitychange', saatTampil);
    const lepas = getKodokTransport().subscribe((evt) => {
      if (evt.event === 'akses.changed') void muat();
    });
    return () => {
      document.removeEventListener('visibilitychange', saatTampil);
      lepas();
    };
  }, [muat]);

  const jalankan = async (aksi: () => Promise<AksesStatusResult>, ok?: string) => {
    setSibuk(true);
    try {
      setAkses(await aksi());
      if (ok) onActionSuccess(ok);
    } catch (e) {
      onActionError(pesan(e));
      await muat();
    } finally {
      setSibuk(false);
    }
  };

  const mati = disabled || sibuk;
  const nyala = akses?.enabled ?? false;
  const jalan = nyala && akses!.running;

  return (
    <DmCard className="space-y-3">
      <DmSectionHeader
        title={t('Akses aplikasi', 'App access')}
        subtitle={t('Aplikasi yang bisa pakai Shizuku dapat akses ADB lewat Kakas. Tiap aplikasi harus kamu izinkan dulu.', 'Apps that support Shizuku can get ADB access through Kakas. You have to allow each app first.')}
        right={
          <Switch
            label={t('Akses aplikasi', 'App access')}
            checked={nyala}
            disabled={mati || !akses || (!nyala && !adbReady)}
            onChange={(v) =>
              void jalankan(() => KodokApi.aksesSetEnabled(v), v ? t('Akses aplikasi nyala.', 'App access is on.') : t('Akses aplikasi mati.', 'App access is off.'))
            }
          />
        }
      />

      {!nyala && (
        <p className="text-xs leading-relaxed text-muted">
          {t('Nggak semua aplikasi cocok. Yang cuma mau aplikasi Shizuku asli tetap nolak.', 'Not every app works. Ones that only accept the real Shizuku app will still refuse.')}
        </p>
      )}

      {nyala && !jalan && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-warn/60 bg-warn-tint p-2.5 text-xs text-warn-ink">
          <span>{adbReady ? t('Layanannya lagi mati.', 'The service is off.') : t('Layanannya lagi mati. Hubungkan ADB dulu.', 'The service is off. Connect ADB first.')}</span>
          {adbReady && (
            <DmButton
              type="button"
              size="sm"
              variant="amber"
              disabled={mati}
              onClick={() => void jalankan(() => KodokApi.aksesSetEnabled(true), t('Akses aplikasi nyala.', 'App access is on.'))}
            >
              {t('Nyalakan', 'Turn on')}
            </DmButton>
          )}
        </div>
      )}

      {nyala && !akses!.usbDebugging && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-warn/60 bg-warn-tint p-2.5 text-xs text-warn-ink">
          <span>{t('Debugging USB mati. Aksesnya bisa putus kalau Debugging nirkabel ikut mati.', 'USB debugging is off. Access can drop if Wireless debugging turns off too.')}</span>
          <DmButton
            type="button"
            size="sm"
            variant="amber"
            disabled={mati || !adbReady}
            onClick={() => void jalankan(KodokApi.aksesEnableUsbDebugging)}
          >
            {t('Nyalakan', 'Turn on')}
          </DmButton>
        </div>
      )}

      {jalan && (
        <div className="space-y-2">
          {akses!.apps.length === 0 && (
            <p className="text-xs text-muted">{t('Belum ada aplikasi yang cocok. Pasang dulu, nanti muncul di sini.', 'No compatible apps yet. Install one and it shows up here.')}</p>
          )}
          {akses!.apps.map((a) => (
            <div key={a.packageName} className="flex items-center gap-2.5 rounded-2xl border border-line bg-well px-2.5 py-2">
              <AppIcon packageName={a.packageName} label={a.label} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-bold text-ink">{a.label}</span>
                <code className="block truncate text-[10px] text-muted">{a.packageName}</code>
              </span>
              <Switch
                label={t(`Izinkan ${a.label}`, `Allow ${a.label}`)}
                checked={a.allowed}
                disabled={mati}
                onChange={(v) => void jalankan(() => KodokApi.aksesSetAllowed(a.uid, v))}
              />
            </div>
          ))}
          <p className="text-[11px] leading-relaxed text-muted">
            {t('Yang diizinkan bisa ubah setelan, pasang, dan hapus aplikasi tanpa nanya lagi.', 'Allowed apps can change settings, install, and uninstall apps without asking again.')}
          </p>
          {akses!.apps.some((a) => a.allowed) && (
            <DmButton
              type="button"
              size="sm"
              className="w-full"
              disabled={mati}
              onClick={() => void jalankan(KodokApi.aksesRevokeAll, t('Semua izin dicabut.', 'All access revoked.'))}
            >
              {t('Cabut semua izin', 'Revoke all')}
            </DmButton>
          )}
        </div>
      )}
    </DmCard>
  );
};
