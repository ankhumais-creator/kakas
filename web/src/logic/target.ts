import type { RemoteTargetInfo } from '@shared/rpc';

/** Nama HP lain untuk ditampilkan: "{brand} {model}" tanpa mengulang merek bila model sudah memuatnya. */
export function targetDisplayName(t: Pick<RemoteTargetInfo, 'brand' | 'model'>): string {
  const brand = t.brand.trim();
  const model = t.model.trim();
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
      return `Terapkan "${p.profileName || 'profil'}" (${p.operations?.length ?? 0} aksi)`;
    case 'junk.clean':
      return `Hapus ${p.paths?.length ?? 0} item sampah`;
    case 'app.forceStop':
      return `Hentikan paksa ${p.packageName ?? 'aplikasi'}`;
    case 'app.trimCaches':
      return 'Bersihkan cache semua aplikasi';
    case 'display.applyTemp': {
      const parts: string[] = [];
      if (p.width && p.height) parts.push(`resolusi ${p.width}×${p.height}`);
      if (p.density) parts.push(`DPI ${p.density}`);
      const detail = parts.length > 0 ? parts.join(', ') : 'tampilan';
      return `Ubah sementara ${detail} (kembali otomatis dalam ${p.revertSec ?? 15} dtk)`;
    }
    case 'display.reset':
      return 'Reset resolusi & DPI ke ukuran pabrik';
    default:
      return method;
  }
}
