import {
  type AppCategory,
  type AppPackageInfo,
  type DiagnosticsMetricsResult,
  type ProfileOperation,
  STATIC_PROTECTED_PACKAGES,
} from '@shared/rpc';
import { t } from './bahasa';

export type DumbphonePresetId = 'strict' | 'deep_work' | 'night_detox';

export interface DumbphonePreset {
  id: DumbphonePresetId;
  name: string;
  tagline: string;
  grayscale: boolean;
  disableAnimations: boolean;
  restrictBackground: boolean;
  defaultAllowedCategories: AppCategory[];
  alwaysKeepPackages: string[];
}

export const DUMBPHONE_PRESETS: Record<DumbphonePresetId, DumbphonePreset> = {
  strict: {
    id: 'strict',
    name: 'Strict Dumbphone',
    tagline: t('Cuma telepon, chat penting, kamera, peta, & bank. Layar hitam-putih aktif.', 'Just calls, main chat apps, camera, maps, and banking. Black-and-white screen.'),
    grayscale: true,
    disableAnimations: true,
    restrictBackground: true,
    defaultAllowedCategories: ['Utilitas', 'Sistem'],
    alwaysKeepPackages: [
      'com.whatsapp',
      'com.whatsapp.w4b',
      'org.telegram.messenger',
      'com.google.android.apps.maps',
      'com.android.camera',
      'com.miui.camera',
      'com.google.android.dialer',
      'com.android.dialer',
      'com.google.android.apps.messaging',
      'com.android.mms',
      'com.android.deskclock',
      'com.google.android.deskclock',
      'com.miui.calculator',
      'com.google.android.calculator',
    ],
  },
  deep_work: {
    id: 'deep_work',
    name: t('Deep Work / Belajar', 'Deep Work / Study'),
    tagline: t('Bekukan sosmed, video pendek, game, & belanja. Sisakan chat & alat penting.', 'Freezes social media, short video, games, and shopping. Keeps chat and key tools.'),
    grayscale: false,
    disableAnimations: true,
    restrictBackground: true,
    defaultAllowedCategories: ['Chat', 'Utilitas', 'Sistem', 'Browser'],
    alwaysKeepPackages: [],
  },
  night_detox: {
    id: 'night_detox',
    name: 'Night Detox',
    tagline: t('Layar hitam-putih, bekukan sosmed, game, & video buat istirahat tanpa gangguan.', 'Black-and-white screen. Social media, games, and video frozen so you can rest.'),
    grayscale: true,
    disableAnimations: true,
    restrictBackground: true,
    defaultAllowedCategories: ['Chat', 'Utilitas', 'Sistem'],
    alwaysKeepPackages: [],
  },
};

export interface DumbphonePlanOptions {
  presetId: DumbphonePresetId;
  whitelistPackages: Set<string>;
  grayscale: boolean;
  disableAnimations: boolean;
  restrictBackground: boolean;
  includeSystemDistractions: boolean;
}

export interface DumbphonePlanPreview {
  operations: ProfileOperation[];
  packagesToFreeze: AppPackageInfo[];
  settingChangesCount: number;
  bucketChangesCount: number;
}

const KNOWN_SYSTEM_DISTRACTION_PACKAGES = new Set([
  'com.google.android.youtube',
  'com.miui.videoplayer',
  'com.android.chrome',
  'com.mi.globalbrowser',
  'com.android.browser',
  'com.miui.player',
  'com.xiaomi.glgm',
  'com.xiaomi.mipicks',
  'com.android.vending',
]);

const ESSENTIAL_PACKAGE_PREFIXES = [
  'com.bca',
  'com.bankmandiri',
  'id.co.bri.brimo',
  'src.com.bni',
  'id.co.bankbsi',
  'id.dana',
  'ovo.id',
  'com.gojek',
  'com.grabtaxi',
  'com.google.android.apps.authenticator2',
  'com.authy.authy',
];

export function isEssentialDailyApp(app: AppPackageInfo): boolean {
  if (app.isProtected) return true;
  const hay = `${app.packageName} ${app.label}`.toLowerCase();
  return (
    ESSENTIAL_PACKAGE_PREFIXES.some((prefix) => app.packageName.toLowerCase().startsWith(prefix)) ||
    /\b(bca|mandiri|brimo|bni|bsi|jago|seabank|authenticator|gopay|dana|ovo)\b/i.test(hay)
  );
}

export function computeInitialWhitelist(
  packages: AppPackageInfo[],
  presetId: DumbphonePresetId,
): Set<string> {
  const preset = DUMBPHONE_PRESETS[presetId];
  const keepSet = new Set<string>(STATIC_PROTECTED_PACKAGES);
  for (const pkg of preset.alwaysKeepPackages) {
    keepSet.add(pkg);
  }

  for (const app of packages) {
    if (app.isProtected || isEssentialDailyApp(app)) {
      keepSet.add(app.packageName);
      continue;
    }
    if (preset.defaultAllowedCategories.includes(app.category)) {
      if (!app.isSystem || !KNOWN_SYSTEM_DISTRACTION_PACKAGES.has(app.packageName)) {
        keepSet.add(app.packageName);
      }
    }
  }
  return keepSet;
}

export function buildDumbphoneOperations(
  packages: AppPackageInfo[],
  options: DumbphonePlanOptions,
): DumbphonePlanPreview {
  const protectedSet = new Set<string>(STATIC_PROTECTED_PACKAGES);
  const operations: ProfileOperation[] = [];
  const packagesToFreeze: AppPackageInfo[] = [];

  for (const app of packages) {
    if (!app.isEnabled) continue;
    if (app.isProtected || protectedSet.has(app.packageName)) continue;

    if (app.isSystem) {
      const isKnownDistraction = KNOWN_SYSTEM_DISTRACTION_PACKAGES.has(app.packageName);
      if (!options.includeSystemDistractions || !isKnownDistraction) {
        continue;
      }
    }

    if (!options.whitelistPackages.has(app.packageName)) {
      packagesToFreeze.push(app);
      operations.push({
        type: 'disable_package',
        packageName: app.packageName,
      });
    } else if (options.restrictBackground && !app.isSystem) {
      operations.push({
        type: 'set_standby_bucket',
        packageName: app.packageName,
        bucket: 'restricted',
      });
    }
  }

  let settingChangesCount = 0;
  if (options.grayscale) {
    operations.push(
      {
        type: 'set_setting',
        namespace: 'secure',
        key: 'accessibility_display_daltonizer_enabled',
        value: '1',
      },
      {
        type: 'set_setting',
        namespace: 'secure',
        key: 'accessibility_display_daltonizer',
        value: '0',
      },
    );
    settingChangesCount += 2;
  }

  if (options.disableAnimations) {
    operations.push(
      {
        type: 'set_setting',
        namespace: 'global',
        key: 'window_animation_scale',
        value: '0',
      },
      {
        type: 'set_setting',
        namespace: 'global',
        key: 'transition_animation_scale',
        value: '0',
      },
      {
        type: 'set_setting',
        namespace: 'global',
        key: 'animator_duration_scale',
        value: '0',
      },
    );
    settingChangesCount += 3;
  }

  const bucketChangesCount = operations.filter(
    (op) => op.type === 'set_standby_bucket',
  ).length;

  return {
    operations,
    packagesToFreeze,
    settingChangesCount,
    bucketChangesCount,
  };
}

export interface DiagnosticsDelta {
  usedRamDeltaMb: number;
  availableRamDeltaMb: number;
  disabledPackagesDelta: number;
  batteryTempDeltaC: number;
}

export function computeDiagnosticsDelta(
  before: DiagnosticsMetricsResult,
  after: DiagnosticsMetricsResult,
): DiagnosticsDelta {
  return {
    usedRamDeltaMb: after.memory.usedMb - before.memory.usedMb,
    availableRamDeltaMb: after.memory.availableMb - before.memory.availableMb,
    disabledPackagesDelta: after.packages.disabledCount - before.packages.disabledCount,
    batteryTempDeltaC: Number((after.battery.tempC - before.battery.tempC).toFixed(1)),
  };
}
