import type { InstallKind, InstallStagedItem, InstallerProgressEvent } from '@shared/rpc';
import { t } from './bahasa';

export type KindTone = 'lime' | 'amber' | 'red' | 'neutral';

const KIND_LABELS: Record<InstallKind, { label: string; tone: KindTone }> = {
  new: { label: t('Baru', 'New'), tone: 'lime' },
  update: { label: 'Update', tone: 'lime' },
  same: { label: t('Versi sama', 'Same version'), tone: 'neutral' },
  downgrade: { label: 'Downgrade', tone: 'amber' },
};

export function kindLabel(kind: InstallKind): { label: string; tone: KindTone } {
  return KIND_LABELS[kind] ?? { label: kind, tone: 'neutral' };
}

/** Format byte ke KB/MB/GB dengan koma desimal (gaya Indonesia). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const fmt = (n: number) => n.toFixed(1).replace('.', t(',', '.'));
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${fmt(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${fmt(bytes / (1024 * 1024))} MB`;
  return `${fmt(bytes / (1024 * 1024 * 1024))} GB`;
}

/** Ringkasan satu baris, contoh: "v1.2.3 · 45,2 MB · 3 split · 1 OBB". */
export function summarizeItem(item: InstallStagedItem): string {
  const parts: string[] = [];
  if (item.versionName) parts.push(`v${item.versionName}`);
  parts.push(formatBytes(item.sizeBytes));
  if (item.splitNames.length > 1) parts.push(`${item.splitNames.length} split`);
  if (item.obbCount > 0) parts.push(`${item.obbCount} OBB`);
  return parts.join(' · ');
}

/** Tombol Instal aktif hanya kalau ada item dan ADB tersambung. */
export function canInstall(items: InstallStagedItem[], adbConnected: boolean): boolean {
  return adbConnected && items.length > 0;
}

/** Persen 0..100 dari event progress; 0 kalau total belum diketahui. */
export function progressPercent(p: Pick<InstallerProgressEvent, 'bytesDone' | 'bytesTotal'>): number {
  if (!p.bytesTotal || p.bytesTotal <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((p.bytesDone / p.bytesTotal) * 100)));
}

type KeyValueStore = Pick<Storage, 'getItem' | 'setItem'>;
const SEEN_KEY = 'kodok.installer.seenStageIds';

/**
 * Buka sheet otomatis saat app dimuat hanya kalau ada item yang belum pernah ditampilkan
 * (mis. dari "Buka dengan Kakas"). Item gagal yang tetap tersimpan tidak membuka sheet lagi.
 */
export function shouldAutoOpenInstaller(items: InstallStagedItem[], store: KeyValueStore): boolean {
  const ids = items.map((i) => i.stageId);
  let seen: string[] = [];
  try {
    const parsed: unknown = JSON.parse(store.getItem(SEEN_KEY) ?? '[]');
    if (Array.isArray(parsed)) seen = parsed.filter((x): x is string => typeof x === 'string');
  } catch {
    seen = [];
  }
  try {
    store.setItem(SEEN_KEY, JSON.stringify(ids));
  } catch {
    // penyimpanan penuh/tidak tersedia: abaikan
  }
  return ids.some((id) => !seen.includes(id));
}
