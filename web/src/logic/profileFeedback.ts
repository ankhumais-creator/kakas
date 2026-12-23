import type { ProfileApplyResult } from '@shared/rpc';

export const ANDROID17_ROOT_ONLY_UNINSTALL_MARKER =
  'only root can delete system app for a particular user';

export function isAndroid17OrNewer(
  device?: { sdkInt?: number; release?: string } | null,
): boolean {
  if (!device) return false;
  if (typeof device.sdkInt === 'number' && device.sdkInt >= 37) return true;
  const parsedMajor = Number.parseInt(String(device.release ?? '').trim(), 10);
  return Number.isFinite(parsedMajor) && parsedMajor >= 17;
}

export function translateProfileError(rawError?: string | null): string | null {
  const trimmed = rawError?.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase().includes(ANDROID17_ROOT_ONLY_UNINSTALL_MARKER)) {
    return 'Android 17 membatasi uninstall aplikasi sistem tanpa root. Gunakan tombol Bekukan agar aplikasi tetap nonaktif.';
  }
  return trimmed;
}

export interface ProfileFeedback {
  kind: 'ok' | 'err';
  text: string;
  hasFallback: boolean;
}

export function formatProfileApplyFeedback(
  profileName: string,
  res: ProfileApplyResult,
  defaultSuccessText?: string,
): ProfileFeedback {
  if (res.miuiSecurityBlocked) {
    return {
      kind: 'err',
      text: 'Sebagian aksi ditolak HyperOS. Pastikan "USB debugging (Security settings)" menyala.',
      hasFallback: false,
    };
  }

  if (res.failedCount > 0 && res.appliedCount === 0) {
    const raw = res.results.find((r) => !r.success && r.error)?.error;
    const translated = translateProfileError(raw);
    return {
      kind: 'err',
      text: translated || `Semua operasi (${res.failedCount}) gagal dijalankan.`,
      hasFallback: false,
    };
  }

  const uninstallFallbacks = res.results.filter(
    (r) => r.success && r.type === 'uninstall_package' && r.fallbackAction != null,
  ).length;
  const disableSuspendFallbacks = res.results.filter(
    (r) => r.success && r.type === 'disable_package' && r.fallbackAction === 'suspended',
  ).length;

  if (uninstallFallbacks > 0) {
    if (res.appliedCount === uninstallFallbacks && res.failedCount === 0) {
      return {
        kind: 'ok',
        hasFallback: true,
        text: `${profileName}: ${uninstallFallbacks} aplikasi sistem otomatis dibekukan (Android 17 membatasi uninstall tanpa root). Tetap bisa dipulihkan kapan saja.`,
      };
    }
    const failPart = res.failedCount > 0 ? `, ${res.failedCount} gagal` : '';
    return {
      kind: 'ok',
      hasFallback: true,
      text: `${profileName} selesai: ${res.appliedCount} berhasil (${uninstallFallbacks} aplikasi sistem otomatis dibekukan karena batas Android 17 tanpa root${failPart}).`,
    };
  }

  const baseText =
    defaultSuccessText ??
    `${profileName} selesai: ${res.appliedCount} berhasil (${res.failedCount} gagal).`;

  if (disableSuspendFallbacks > 0) {
    return {
      kind: 'ok',
      hasFallback: true,
      text: `${baseText} (${disableSuspendFallbacks} dibekukan via mode suspend).`,
    };
  }

  return {
    kind: 'ok',
    hasFallback: false,
    text: baseText,
  };
}
