import {
  type AppPackageInfo,
  type BridgeStatusResult,
  type DeviceInventoryResult,
  type KodokPresetBundle,
  type ProfileOperation,
  STATIC_PROTECTED_PACKAGES,
} from '@shared/rpc';
import { buildDumbphoneOperations } from './dumbphone';
import { buildAnimationScaleOperations, buildDebloatOperations, buildPrivateDnsOperations } from './optimizer';
import { t } from './bahasa';

const PKG_REGEX = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z0-9_]+)+$/;

export function createPresetBundle(params: {
  name: string;
  status: BridgeStatusResult | null;
  inventory: DeviceInventoryResult | null;
  debloatPackages?: string[];
  dumbphoneConfig?: KodokPresetBundle['dumbphone'];
}): KodokPresetBundle {
  const settings = params.inventory?.settings;
  return {
    version: 1,
    exportedAt: Date.now(),
    name: params.name.trim() || 'Kakas Preset',
    sourceDevice: {
      brand: params.status?.device.brand ?? 'Unknown',
      model: params.status?.device.model ?? 'Unknown',
      sdkInt: params.status?.device.sdkInt ?? 0,
    },
    ...(params.dumbphoneConfig ? { dumbphone: params.dumbphoneConfig } : {}),
    ...(params.debloatPackages && params.debloatPackages.length > 0
      ? { debloatPackages: params.debloatPackages }
      : {}),
    ...(settings?.privateDnsMode
      ? {
          privateDns: {
            mode: settings.privateDnsMode,
            specifier: settings.privateDnsSpecifier,
          },
        }
      : {}),
    ...(settings?.windowAnimationScale
      ? { animationScale: settings.windowAnimationScale }
      : {}),
  };
}

export function parsePresetBundle(rawJson: string): KodokPresetBundle {
  let obj: unknown;
  try {
    obj = JSON.parse(rawJson);
  } catch {
    throw new Error(t('Format JSON-nya salah.', 'The JSON format is wrong.'));
  }
  if (!obj || typeof obj !== 'object') {
    throw new Error(t('Isi preset harus objek JSON.', 'A preset must be a JSON object.'));
  }
  const rec = obj as Record<string, unknown>;
  if (rec.version !== 1 || typeof rec.name !== 'string') {
    throw new Error(t('Versi preset nggak didukung atau namanya kosong.', 'Unsupported preset version or missing name.'));
  }

  if (Array.isArray(rec.debloatPackages)) {
    for (const pkg of rec.debloatPackages) {
      if (typeof pkg !== 'string' || !PKG_REGEX.test(pkg)) {
        throw new Error(t(`Ada nama paket yang salah di preset: ${String(pkg)}`, `The preset has a bad package name: ${String(pkg)}`));
      }
    }
  }

  if (rec.dumbphone && typeof rec.dumbphone === 'object') {
    const dp = rec.dumbphone as Record<string, unknown>;
    if (!Array.isArray(dp.whitelistPackages)) {
      throw new Error(t('whitelistPackages harus array.', 'whitelistPackages must be an array.'));
    }
    for (const pkg of dp.whitelistPackages) {
      if (typeof pkg !== 'string' || !PKG_REGEX.test(pkg)) {
        throw new Error(t(`Nama paket whitelist salah: ${String(pkg)}`, `Bad whitelist package name: ${String(pkg)}`));
      }
    }
  }

  return rec as unknown as KodokPresetBundle;
}

export function buildOperationsFromPreset(
  bundle: KodokPresetBundle,
  installedPackages: AppPackageInfo[],
): ProfileOperation[] {
  const ops: ProfileOperation[] = [];
  const installedSet = new Set(installedPackages.map((p) => p.packageName));
  const protectedSet = new Set<string>(STATIC_PROTECTED_PACKAGES);

  if (bundle.debloatPackages && bundle.debloatPackages.length > 0) {
    const validTargets = bundle.debloatPackages.filter(
      (pkg) => installedSet.has(pkg) && !protectedSet.has(pkg),
    );
    ops.push(...buildDebloatOperations(validTargets, 'freeze'));
  }

  if (bundle.dumbphone) {
    const plan = buildDumbphoneOperations(installedPackages, {
      presetId: bundle.dumbphone.presetId,
      whitelistPackages: new Set(bundle.dumbphone.whitelistPackages),
      grayscale: bundle.dumbphone.grayscale,
      disableAnimations: bundle.dumbphone.disableAnimations,
      restrictBackground: bundle.dumbphone.restrictBackground,
      includeSystemDistractions: bundle.dumbphone.includeSystemDistractions,
    });
    ops.push(...plan.operations);
  }

  if (bundle.privateDns) {
    if (bundle.privateDns.mode === 'off') {
      ops.push(...buildPrivateDnsOperations('off'));
    } else if (bundle.privateDns.mode === 'hostname' && bundle.privateDns.specifier) {
      ops.push(...buildPrivateDnsOperations('custom', bundle.privateDns.specifier));
    }
  }

  if (
    bundle.animationScale === '0' ||
    bundle.animationScale === '0.25' ||
    bundle.animationScale === '0.5' ||
    bundle.animationScale === '1.0'
  ) {
    ops.push(...buildAnimationScaleOperations(bundle.animationScale));
  }

  return ops;
}
