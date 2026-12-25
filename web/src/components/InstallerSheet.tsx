import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, FilePlus2, Trash2, XCircle } from 'lucide-react';
import type { InstallItemResult, InstallStagedItem, InstallerProgressEvent } from '@shared/rpc';
import { AppIcon } from './AppIcon';
import { canInstall, kindLabel, progressPercent, summarizeItem } from '../logic/installer';
import { DmBadge, DmBottomSheet, DmButton, cn } from './ui/Primitives';
import { PisauKakas } from './ui/PisauKakas';
import { t } from '../logic/bahasa';

/** Satu putaran pemasangan: item saat dimulai, progres per stageId, hasil akhir (null = masih jalan). */
export interface InstallRunState {
  items: InstallStagedItem[];
  progress: Record<string, InstallerProgressEvent>;
  results: InstallItemResult[] | null;
}

interface InstallerSheetProps {
  open: boolean;
  items: InstallStagedItem[];
  adbInstallAllowed: boolean | null;
  adbConnected: boolean;
  /** Ada job pemasangan yang sedang jalan (dari installer.list atau run lokal). */
  busy: boolean;
  run: InstallRunState | null;
  onClose: () => void;
  onPickMore: () => void;
  onRemove: (stageId: string) => void;
  onInstall: (opts: { grantAll: boolean; allowDowngrade: boolean }) => void;
  onUninstall: (packageName: string) => void;
  /** Tutup tampilan hasil dan kembali ke daftar (item gagal masih tersimpan). */
  onDismissResults: () => void;
  /** Mode HP Lain: nama HP lain tujuan pemasangan (null = HP ini). */
  targetName?: string | null;
}

const ItemIcon: React.FC<{ item: Pick<InstallStagedItem, 'iconDataUrl' | 'packageName' | 'label'> }> = ({
  item,
}) =>
  item.iconDataUrl ? (
    <img
      src={item.iconDataUrl}
      alt=""
      className="h-8 w-8 shrink-0 rounded-lg border border-line bg-well object-cover"
    />
  ) : (
    <AppIcon packageName={item.packageName} label={item.label} size="sm" />
  );

const Toggle: React.FC<{
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
  disabled?: boolean;
}> = ({ checked, onChange, label, hint, disabled }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className="flex w-full items-center justify-between gap-3 rounded-2xl border border-line bg-well px-3 py-2.5 text-left transition active:scale-[0.99] disabled:opacity-45"
  >
    <span className="min-w-0">
      <span className="block text-xs font-semibold text-ink">{label}</span>
      {hint && <span className="block text-[11px] leading-snug text-muted">{hint}</span>}
    </span>
    <span
      className={cn(
        'relative h-5 w-9 shrink-0 rounded-full border transition',
        checked ? 'border-brand bg-brand' : 'border-line-strong bg-sunken',
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 h-3.5 w-3.5 rounded-full transition-all',
          checked ? 'left-[18px] bg-surface' : 'left-0.5 bg-muted',
        )}
      />
    </span>
  </button>
);

const CONFIRM_HINT = t('HyperOS bisa munculin konfirmasi di layar. Pencet Instal.', 'HyperOS may ask you to confirm on screen. Tap Install.');

export const InstallerSheet: React.FC<InstallerSheetProps> = ({
  open,
  items,
  adbInstallAllowed,
  adbConnected,
  busy,
  run,
  onClose,
  onPickMore,
  onRemove,
  onInstall,
  onUninstall,
  onDismissResults,
  targetName = null,
}) => {
  const [grantAll, setGrantAll] = useState(false);
  const [allowDowngrade, setAllowDowngrade] = useState(false);

  const running = run !== null && run.results === null;
  const showResults = run?.results != null;
  const hasDowngrade = items.some((i) => i.kind === 'downgrade');
  const installOk = canInstall(items, adbConnected) && !busy && !running;

  let footer: React.ReactNode;
  if (running) {
    footer = (
      <DmButton type="button" variant="secondary" className="flex-1" onClick={onClose}>
        {t('Sembunyikan', 'Hide')}
      </DmButton>
    );
  } else if (showResults) {
    footer = (
      <>
        <DmButton type="button" variant="secondary" className="flex-1" onClick={onClose}>
          {t('Tutup', 'Close')}
        </DmButton>
        {items.length > 0 && (
          <DmButton type="button" variant="primary" className="flex-1" onClick={onDismissResults}>
            {t('Kembali ke daftar', 'Back to list')}
          </DmButton>
        )}
      </>
    );
  } else {
    footer = (
      <>
        <DmButton type="button" variant="secondary" className="flex-1" onClick={onPickMore}>
          <FilePlus2 className="h-3.5 w-3.5" />
          {t('Pilih file lagi', 'Pick more files')}
        </DmButton>
        <DmButton
          type="button"
          variant="primary"
          className="flex-1"
          disabled={!installOk}
          onClick={() => onInstall({ grantAll, allowDowngrade: hasDowngrade && allowDowngrade })}
        >
          {targetName
            ? items.length > 1
              ? t(`Pasang ${items.length} ke ${targetName}`, `Install ${items.length} on ${targetName}`)
              : t(`Pasang ke ${targetName}`, `Install on ${targetName}`)
            : items.length > 1
              ? t(`Pasang ${items.length}`, `Install ${items.length}`)
              : t('Pasang', 'Install')}
        </DmButton>
      </>
    );
  }

  return (
    <DmBottomSheet
      open={open}
      onClose={onClose}
      title={targetName ? t(`Pasang ke ${targetName}`, `Install on ${targetName}`) : t('Pasang APK', 'Install APK')}
      badge={running ? t('Memasang', 'Installing') : showResults ? t('Hasil', 'Results') : t('Pemasang ADB', 'ADB installer')}
      tone={showResults ? 'default' : 'lime'}
      footer={footer}
    >
      <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-0.5">
        {/* Hasil */}
        {showResults && run?.results && (
          <div className="space-y-1.5">
            {run.results.map((r) => {
              const it = run.items.find((i) => i.stageId === r.stageId);
              return (
                <div
                  key={r.stageId}
                  className={cn(
                    'rounded-2xl border p-2.5',
                    r.ok ? 'border-ok/40 bg-ok-tint' : 'border-danger/40 bg-danger-tint',
                  )}
                >
                  <div className="flex items-center gap-2.5">
                    {it && <ItemIcon item={it} />}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-ink">
                        {it?.label ?? r.packageName}
                      </div>
                      <code className="block truncate text-[11px] text-muted">
                        {r.packageName}
                      </code>
                    </div>
                    {r.ok ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-ok-ink" />
                    ) : (
                      <XCircle className="h-4 w-4 shrink-0 text-danger-ink" />
                    )}
                  </div>
                  <p
                    className={cn(
                      'mt-1.5 text-[11px] leading-snug',
                      r.ok ? 'text-ok-ink' : 'text-danger-ink',
                    )}
                  >
                    {r.ok ? t('Terpasang', 'Installed') : r.message}
                    {!r.ok && r.code && (
                      <code className="block text-[11px] text-muted">{r.code}</code>
                    )}
                  </p>
                  {r.ok && (
                    <div className="mt-2">
                      <DmButton
                        type="button"
                        size="sm"
                        variant="danger"
                        onClick={() => onUninstall(r.packageName)}
                      >
                        <Trash2 className="h-3 w-3" />
                        Uninstall
                      </DmButton>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Progres */}
        {running && run && (
          <div className="space-y-1.5">
            {run.items.map((it) => {
              const p = run.progress[it.stageId];
              const pct = p ? progressPercent(p) : 0;
              return (
                <div key={it.stageId} className="rounded-2xl border border-line bg-well p-2.5">
                  <div className="flex items-center gap-2.5">
                    <ItemIcon item={it} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-ink">{it.label}</div>
                      <div className="truncate text-[11px] text-muted">
                        {p ? p.label : t('Menunggu antrean...', 'Queued...')}
                      </div>
                    </div>
                    <span className="text-xs font-bold text-brand-ink">{pct}%</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface">
                    <div
                      className="h-full rounded-full bg-brand transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
            <p className="text-[11px] leading-snug text-muted">
              {targetName ? t(`Konfirmasi pemasangan bisa muncul di layar ${targetName}.`, `The install prompt may show up on ${targetName}’s screen.`) : CONFIRM_HINT}
            </p>
          </div>
        )}

        {/* Daftar */}
        {!running && !showResults && (
          <>
            {adbInstallAllowed === false && (
              <div className="flex gap-2 rounded-2xl border border-warn/45 bg-warn-tint p-3 text-xs leading-snug text-warn-ink">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <div>
                  <div className="font-bold">{t('HyperOS memblokir pemasangan lewat ADB', 'HyperOS blocked installing over ADB')}</div>
                  <ol className="mt-1 list-decimal space-y-0.5 pl-4 text-warn-ink">
                    <li>{t('Buka Pengaturan → Opsi Pengembang.', 'Open Settings → Developer options.')}</li>
                    <li>{t('Nyalakan "Instal via USB" (perlu akun Mi).', 'Turn on "Install via USB" (needs a Mi account).')}</li>
                    <li>{t('Balik ke Kakas lalu pencet Pasang.', 'Come back to Kakas and tap Install.')}</li>
                  </ol>
                </div>
              </div>
            )}

            {items.length === 0 && (
              <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong p-4 text-center text-xs text-muted">
                <PisauKakas className="h-16 w-16" />
                <p>
                  {t('Belum ada file. Pencet "Pilih file lagi" buat pilih APK, APKS, XAPK, atau APKM.', 'No files yet. Tap "Pick more files" to choose an APK, APKS, XAPK, or APKM.')}
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              {items.map((it) => {
                const k = kindLabel(it.kind);
                return (
                  <div key={it.stageId} className="rounded-2xl border border-line bg-well p-2.5">
                    <div className="flex items-start gap-2.5">
                      <ItemIcon item={it} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-ink">
                            {it.label}
                          </span>
                          <DmBadge tone={k.tone} className="shrink-0">
                            {k.label}
                          </DmBadge>
                        </div>
                        <code className="block truncate text-[11px] text-muted">
                          {it.packageName}
                        </code>
                        <div className="mt-0.5 text-[11px] text-ink-2">
                          {it.format.toUpperCase()} · {summarizeItem(it)}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={t(`Hapus ${it.label} dari daftar`, `Remove ${it.label} from the list`)}
                        disabled={busy}
                        onClick={() => onRemove(it.stageId)}
                        className="shrink-0 rounded-full border border-line bg-surface p-1.5 text-muted transition hover:text-danger-ink disabled:opacity-45"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {it.warnings.length > 0 && (
                      <ul className="mt-2 space-y-0.5 text-[11px] leading-snug text-warn-ink">
                        {it.warnings.map((w) => (
                          <li key={w}>• {w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="space-y-1.5">
              <Toggle
                checked={grantAll}
                onChange={setGrantAll}
                label={t('Berikan semua izin', 'Grant all permissions')}
                hint={t('Izin runtime langsung diberikan saat dipasang.', 'Runtime permissions are granted during install.')}
              />
              {hasDowngrade && (
                <Toggle
                  checked={allowDowngrade}
                  onChange={setAllowDowngrade}
                  label={t('Izinkan downgrade', 'Allow downgrade')}
                  hint={t('Biasanya cuma berhasil buat app debuggable.', 'Usually only works for debuggable apps.')}
                />
              )}
            </div>

            {!adbConnected && (
              <p className="text-xs text-warn-ink">
                {t('ADB belum terhubung. Sambungkan lewat tab Koneksi dulu.', 'ADB not connected. Connect it in the Connection tab first.')}
              </p>
            )}
            <p className="text-[11px] leading-snug text-muted">
              {targetName ? t(`Konfirmasi pemasangan bisa muncul di layar ${targetName}.`, `The install prompt may show up on ${targetName}’s screen.`) : CONFIRM_HINT}
            </p>
            {targetName && (
              <p className="text-[11px] leading-snug text-muted">{t(<>
                Info versi dan tanda tangan di atas dari HP ini, bukan dari {targetName}.
              </>, <>The version and signature info above comes from this phone, not from {targetName}.</>)}</p>
            )}
          </>
        )}
      </div>
    </DmBottomSheet>
  );
};
