import type { RemoteTargetInfo } from '@shared/rpc';
import { t } from './bahasa';

/** Nama HP lain untuk ditampilkan: "{brand} {model}" tanpa mengulang merek bila model sudah memuatnya. */
export function targetDisplayName(info: Pick<RemoteTargetInfo, 'brand' | 'model'>): string {
  const brand = info.brand.trim();
  const model = info.model.trim();
  if (!brand) return model;
  if (!model) return brand;
  return model.toLowerCase().startsWith(brand.toLowerCase()) ? model : `${brand} ${model}`;
}

/**
 * Gabungkan event `target.stateChanged` ke info target aktif.
 * Event berisi RemoteTargetInfo lengkap (id cocok) atau cuma `{ state }` (tidak ada target).
 * Mengembalikan null bila event bukan untuk target ini (abaikan).
 */
export function mergeTargetEvent(prev: RemoteTargetInfo, params: unknown): RemoteTargetInfo | null {
  if (!params || typeof params !== 'object') return null;
  const p = params as Partial<RemoteTargetInfo>;
  if (typeof p.id === 'string') {
    return p.id === prev.id ? { ...prev, ...p } : null;
  }
  if (p.state === 'connected' || p.state === 'disconnected') return { ...prev, state: p.state };
  return null;
}

/** Ringkasan satu baris aksi yang akan mengubah HP lain, untuk sheet konfirmasi. */
export function describeRemoteAction(method: string, params: unknown): string {
  const p = (params ?? {}) as {
    profileName?: string;
    operations?: unknown[];
    paths?: unknown[];
    packageName?: string;
    width?: number;
    height?: number;
    density?: number;
    revertSec?: number;
  };
  switch (method) {
    case 'profile.apply':
      {
      const nama = p.profileName || t('profil', 'profile');
      const n = p.operations?.length ?? 0;
      return t(`Terapkan "${nama}" (${n} aksi)`, `Apply "${nama}" (${n} ${n === 1 ? 'action' : 'actions'})`);
    }
    case 'junk.clean':
      {
      const n = p.paths?.length ?? 0;
      return t(`Hapus ${n} item sampah`, `Delete ${n} junk ${n === 1 ? 'item' : 'items'}`);
    }
    case 'app.forceStop':
      return t(`Hentikan paksa ${p.packageName ?? 'aplikasi'}`, `Force stop ${p.packageName ?? 'app'}`);
    case 'app.trimCaches':
      return t('Bersihkan cache semua aplikasi', 'Clear cache for all apps');
    case 'display.applyTemp': {
      const parts: string[] = [];
      if (p.width && p.height) parts.push(t(`resolusi ${p.width}×${p.height}`, `resolution ${p.width}×${p.height}`));
      if (p.density) parts.push(`DPI ${p.density}`);
      const detail = parts.length > 0 ? parts.join(', ') : t('tampilan', 'display');
      return t(
        `Ubah sementara ${detail} (kembali otomatis dalam ${p.revertSec ?? 15} dtk)`,
        `Change ${detail} for now (reverts on its own in ${p.revertSec ?? 15} s)`,
      );
    }
    case 'display.reset':
      return t('Reset resolusi & DPI ke bawaan pabrik', 'Reset resolution and DPI to factory defaults');
    default:
      return method;
  }
}
