import type { ProfileApplyResult } from '@shared/rpc';
import { t } from './bahasa';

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
    return t(
      'Android 17 membatasi uninstall aplikasi sistem tanpa root. Pakai tombol Bekukan biar aplikasinya tetap mati.',
      'Android 17 blocks uninstalling system apps without root. Use Freeze to keep the app off.',
    );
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
      text: t(
        'Sebagian aksi ditolak HyperOS. Cek dulu "Debugging USB (setelan Keamanan)" sudah nyala atau belum.',
        'HyperOS blocked some actions. Check that "USB debugging (Security settings)" is on.',
      ),
      hasFallback: false,
    };
  }

  if (res.failedCount > 0 && res.appliedCount === 0) {
    const raw = res.results.find((r) => !r.success && r.error)?.error;
    const translated = translateProfileError(raw);
    return {
      kind: 'err',
      text: translated || t(`Semua aksi (${res.failedCount}) gagal. Coba lagi.`, `All actions (${res.failedCount}) failed. Try again.`),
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
        text: t(
          `${profileName}: ${uninstallFallbacks} aplikasi sistem otomatis dibekukan (Android 17 membatasi uninstall tanpa root). Bisa dipulihkan kapan aja.`,
          `${profileName}: ${uninstallFallbacks} system ${uninstallFallbacks === 1 ? 'app' : 'apps'} frozen instead (Android 17 blocks uninstalling without root). You can restore ${uninstallFallbacks === 1 ? 'it' : 'them'} anytime.`,
        ),
      };
    }
    const failPart = res.failedCount > 0 ? t(`, ${res.failedCount} gagal`, `, ${res.failedCount} failed`) : '';
    return {
      kind: 'ok',
      hasFallback: true,
      text: t(
        `${profileName} selesai: ${res.appliedCount} berhasil (${uninstallFallbacks} aplikasi sistem otomatis dibekukan karena Android 17 membatasi uninstall tanpa root${failPart}).`,
        `${profileName} done: ${res.appliedCount} succeeded (${uninstallFallbacks} system ${uninstallFallbacks === 1 ? 'app' : 'apps'} frozen instead since Android 17 blocks uninstalling without root${failPart}).`,
      ),
    };
  }

  const baseText =
    defaultSuccessText ??
    t(
      `${profileName} selesai: ${res.appliedCount} berhasil (${res.failedCount} gagal).`,
      `${profileName} done: ${res.appliedCount} succeeded (${res.failedCount} failed).`,
    );

  if (disableSuspendFallbacks > 0) {
    return {
      kind: 'ok',
      hasFallback: true,
      text: t(`${baseText} (${disableSuspendFallbacks} dibekukan lewat mode suspend).`, `${baseText} (${disableSuspendFallbacks} frozen with suspend mode).`),
    };
  }

  return {
    kind: 'ok',
    hasFallback: false,
    text: baseText,
  };
}
