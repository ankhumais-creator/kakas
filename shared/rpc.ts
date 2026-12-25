export type AdbConnectionState =
  | 'disconnected'
  | 'discovering'
  | 'pairing'
  | 'connected';

export type WebSourceMode = 'bundled' | 'lan';

export type TransportKind = 'native' | 'preview';

export type AppCategory =
  | 'Sosmed'
  | 'Video'
  | 'Game'
  | 'Browser'
  | 'Chat'
  | 'Belanja'
  | 'Utilitas'
  | 'Sistem';

export interface DeviceIdentity {
  brand: string;
  model: string;
  manufacturer: string;
  release: string;
  sdkInt: number;
  isMiuiOrHyperOs: boolean;
  miuiVersionName: string;
  securityAdbInput: string;
}

export interface BridgeStatusResult {
  state: AdbConnectionState;
  host?: string;
  port?: number;
  pairingPort?: number;
  device: DeviceIdentity;
  appVersion?: string;
  appVersionCode?: number;
  activeSnapshotId: string | null;
  activeProfileId?: string | null;
  activeProfileName?: string | null;
  lastError?: string;
  keyFingerprint?: string;
  debugTrace?: string[];
  miuiSecurityBlocked?: boolean;
  webSource: WebSourceMode;
  canWriteSecureSettings?: boolean;
  /** Mode HP Lain: ada bila status ini milik HP lain (device/host/port = HP lain). */
  target?: RemoteTargetInfo;
}

// === Mode HP Lain (Kodok Pro): HP ini mengendalikan HP lain lewat Wi-Fi ===

/** HP lain yang sedang/pernah tersambung. `id` = "remote:<serial>", dipakai sebagai param `target` tiap RPC. */
export interface RemoteTargetInfo {
  id: string;
  serial: string;
  brand: string;
  model: string;
  manufacturer: string;
  release: string;
  sdkInt: number;
  isMiuiOrHyperOs: boolean;
  host: string;
  port: number;
  state: 'connected' | 'disconnected';
  isSelf: boolean;
  lastError?: string;
}

export interface KnownTarget {
  serial: string;
  brand: string;
  model: string;
  lastHost: string;
  lastPort: number;
  /** ms epoch */
  lastConnectedAt: number;
}

export interface TargetListResult {
  active: RemoteTargetInfo | null;
  known: KnownTarget[];
}

export interface AdbLanService {
  name: string;
  kind: 'pairing' | 'connect';
  host: string;
  port: number;
  isSelf: boolean;
}

export interface TargetDiscoverResult {
  services: AdbLanService[];
}

export interface TargetPairParams {
  host: string;
  pairPort: number;
  code: string;
  connectPort?: number;
}

export interface TargetPairResult {
  paired: boolean;
  target: RemoteTargetInfo | null;
  /** true bila pairing sukses tapi port koneksi belum ketemu: minta user mengisi port koneksi. */
  needConnectPort: boolean;
}

export interface TargetConnectParams {
  host: string;
  port: number;
}

export interface TargetConnectResult {
  target: RemoteTargetInfo;
}

export interface AppPackageInfo {
  packageName: string;
  label: string;
  isSystem: boolean;
  isEnabled: boolean;
  isUninstalled?: boolean;
  isProtected: boolean;
  category: AppCategory;
}

export interface DeviceSettingsSnapshot {
  daltonizerEnabled: string | null;
  daltonizerMode: string | null;
  windowAnimationScale: string | null;
  transitionAnimationScale: string | null;
  animatorDurationScale: string | null;
  privateDnsMode: string | null;
  privateDnsSpecifier: string | null;
  personalizedAdEnabled: string | null;
  networkRecommendationsEnabled: string | null;
}

export interface DeviceInventoryResult {
  packages: AppPackageInfo[];
  settings: DeviceSettingsSnapshot;
  protectedPackages: string[];
}

export type SettingNamespace = 'global' | 'secure' | 'system';

export type StandbyBucket =
  | 'active'
  | 'working_set'
  | 'frequent'
  | 'rare'
  | 'restricted';

export type AppOpsMode = 'allow' | 'ignore' | 'deny' | 'default';

export type ArtCompileMode = 'speed-profile' | 'speed' | 'quicken';

export type GameModeValue = 'standard' | 'performance' | 'battery' | 'reset';

export type GameDownscaleValue =
  | '0.5'
  | '0.6'
  | '0.7'
  | '0.75'
  | '0.8'
  | '0.85'
  | '0.9'
  | 'disable';

export type StayOnMode = 'true' | 'false' | 'usb' | 'ac' | 'wireless';

export type ProfileOperation =
  | { type: 'disable_package'; packageName: string }
  | { type: 'enable_package'; packageName: string }
  | { type: 'uninstall_package'; packageName: string }
  | { type: 'install_existing_package'; packageName: string }
  | {
      type: 'set_setting';
      namespace: SettingNamespace;
      key: string;
      value: string;
    }
  | {
      type: 'set_standby_bucket';
      packageName: string;
      bucket: StandbyBucket;
    }
  | {
      type: 'set_appops';
      packageName: string;
      op: string;
      mode: AppOpsMode;
    }
  | {
      type: 'compile_package';
      packageName: string;
      mode: ArtCompileMode;
    }
  | {
      type: 'set_game_mode';
      packageName: string;
      mode: GameModeValue;
      downscale?: GameDownscaleValue;
    }
  | {
      type: 'set_stay_on';
      mode: StayOnMode;
    }
  | {
      type: 'force_stop';
      packageName: string;
    }
  | { type: 'set_network_blocked'; packageName: string; blocked: boolean }
  | { type: 'set_doze_whitelist'; packageName: string; exempt: boolean };

export interface ProfileApplyParams {
  profileId: string;
  profileName: string;
  operations: ProfileOperation[];
}

export type OpFallbackAction = 'disabled' | 'suspended';

export interface OperationResult {
  index: number;
  type: ProfileOperation['type'];
  target: string;
  success: boolean;
  error?: string;
  miuiSecurityBlocked?: boolean;
  fallbackAction?: OpFallbackAction;
  note?: string;
}

export interface ProfileApplyResult {
  snapshotId: string;
  appliedCount: number;
  failedCount: number;
  miuiSecurityBlocked: boolean;
  results: OperationResult[];
}

export interface ProfileRollbackParams {
  snapshotId?: string;
}

export interface ProfileRollbackResult {
  snapshotId: string;
  restoredCount: number;
  failedCount: number;
  results: OperationResult[];
}

export interface SnapshotSummary {
  snapshotId: string;
  profileId: string;
  profileName: string;
  createdAt: number;
  packageCount: number;
  settingCount: number;
  appOpCount?: number;
  isActive: boolean;
}

export interface SnapshotListResult {
  snapshots: SnapshotSummary[];
  activeSnapshotId: string | null;
}

export interface DiagnosticsMetricsResult {
  timestamp: number;
  memory: {
    totalMb: number;
    availableMb: number;
    usedMb: number;
  };
  battery: {
    level: number;
    status: string;
    tempC: number;
    voltageMv: number;
  };
  thermal: {
    status: string;
    maxTempC: number | null;
  };
  storage: {
    totalBytes: number;
    freeBytes: number;
  } | null;
  packages: {
    total: number;
    userTotal: number;
    disabledCount: number;
  };
  settings: DeviceSettingsSnapshot;
}

export interface DiagLiveResult {
  timestamp: number;
  /** Penghitung /proc/stat sejak HP nyala; persen CPU = selisih dua sampel. */
  cpuTotal: number | null;
  cpuIdle: number | null;
  memory: DiagnosticsMetricsResult['memory'];
  battery: DiagnosticsMetricsResult['battery'];
  thermal: DiagnosticsMetricsResult['thermal'];
}

export interface DiagBatteryEntry {
  uid: string;
  packageName: string | null;
  label: string;
  mah: number | null;
  /** bg + fgs + cached; null kalau HP nggak memisahkannya. */
  backgroundMah: number | null;
  wakelockMs: number;
  wakelockTag: string | null;
  wakelockCount: number;
}

export interface DiagBatteryResult {
  health: {
    designMah: number | null;
    fullMah: number | null;
    healthPercent: number | null;
    healthSource: 'learned' | 'counter' | null;
    cycleCount: number | null;
  };
  onBatteryMs: number | null;
  screenOnMs: number | null;
  dischargedMah: number | null;
  drainMah: number | null;
  entries: DiagBatteryEntry[];
}

export interface DiagMemoryResult {
  entries: { packageName: string | null; label: string; mb: number }[];
}

export interface DiagUsageEntry {
  packageName: string;
  label: string;
  ms: number;
}

export interface DiagUsageResult {
  today: DiagUsageEntry[];
  week: DiagUsageEntry[];
  weekStart: number | null;
}

export interface DiagNetworkEntry {
  uid: number;
  packageName: string | null;
  label: string;
  wifiBytes: number;
  mobileBytes: number;
}

export interface DiagNetworkPeriod {
  wifiBytes: number;
  mobileBytes: number;
  entries: DiagNetworkEntry[];
}

export interface DiagNetworkResult {
  today: DiagNetworkPeriod;
  week: DiagNetworkPeriod;
}

export interface GfxInfoResult {
  packageName: string;
  totalFrames: number;
  jankyFrames: number;
  jankyPercent: number;
  p50Ms: number | null;
  p90Ms: number | null;
  p95Ms: number | null;
  p99Ms: number | null;
  rawSnippet: string;
}

export interface DisplayMetrics {
  physicalWidth: number;
  physicalHeight: number;
  overrideWidth: number | null;
  overrideHeight: number | null;
  physicalDensity: number;
  overrideDensity: number | null;
}

export interface WmApplyResult {
  applied: boolean;
  display: DisplayMetrics;
  revertInSec: number;
}

export interface ApkExtractResult {
  packageName: string;
  outputDir: string;
  files: string[];
  /** true bila APK disimpan di HP lain (Mode HP Lain), bukan di HP ini. */
  onRemote?: boolean;
}

export interface ForceStopResult {
  packageName: string;
  stopped: boolean;
  miuiSecurityBlocked?: boolean;
  output?: string;
}

export interface AppInspectResult {
  packageName: string;
  label: string;
  versionName: string;
  versionCode: number;
  isSystem: boolean;
  isEnabled: boolean;
  isUninstalled: boolean;
  isProtected: boolean;
  apkSizeBytes: number;
  sourceDir: string;
  installerPackage: string | null;
  firstInstallTime: number;
  lastUpdateTime: number;
}

export type FeatureScope = 'universal' | 'xiaomi_hyperos';

export type JunkCategory = 'temp' | 'thumbnails' | 'orphans' | 'remnants' | 'oem_logs' | 'app_ext_cache';

export interface AppCacheEntry {
  packageName: string;
  label: string;
  cacheBytes: number;
}

export interface JunkItem {
  id: string;
  path: string;
  label: string;
  category: JunkCategory;
  scope: FeatureScope;
  sizeKb: number;
  description: string;
}

export interface JunkScanResult {
  totalAppCacheBytes: number;
  topAppCaches: AppCacheEntry[];
  items: JunkItem[];
  totalJunkKb: number;
  scannedAt: number;
  cacheSource?: 'live' | 'diskstats';
}

export interface TrimCachesResult {
  trimmed: boolean;
  output: string;
  freedBytes?: number;
  remainingBytes?: number;
  cacheSource?: 'live' | 'diskstats';
}

export interface JunkCleanResult {
  deletedPaths: string[];
  failedPaths: string[];
  freedKb: number;
}

export interface PrivacyAuditEntry {
  packageName: string;
  label: string;
  isSystem: boolean;
  ops: string[];
}

export interface PrivacyAuditResult {
  entries: PrivacyAuditEntry[];
}

export interface KodokPresetBundle {
  version: 1;
  exportedAt: number;
  name: string;
  sourceDevice: {
    brand: string;
    model: string;
    sdkInt: number;
  };
  dumbphone?: {
    presetId: 'strict' | 'deep_work' | 'night_detox';
    whitelistPackages: string[];
    grayscale: boolean;
    disableAnimations: boolean;
    restrictBackground: boolean;
    includeSystemDistractions: boolean;
  };
  debloatPackages?: string[];
  privateDns?: {
    mode: string;
    specifier: string | null;
  };
  animationScale?: string;
}

export type AutopilotTrigger =
  | { type: 'time'; hour: number; minute: number; days: number[] } // days: 1=Senin ... 7=Minggu (ISO). [] = setiap hari
  | { type: 'battery_below'; percent: number } // 5..95, fires once when level drops below
  | { type: 'charging'; state: 'start' | 'stop' }; // charger plugged / unplugged

export type AutopilotAction =
  | { type: 'apply_profile'; profileId: string }
  | { type: 'rollback_profile'; profileId: string } // undo the last apply of that profile
  | { type: 'run_script'; scriptId: string };

/** Skrip tersimpan di tab Terminal (nama 1-40, isi 1-8000 karakter, maks 100). */
export interface AutopilotScript {
  id: string;
  name: string;
  body: string;
  createdAt: number;
}

export interface AutopilotProfile {
  id: string;
  name: string;
  operations: ProfileOperation[];
  createdAt: number;
}

export interface AutopilotRule {
  id: string;
  name: string;
  enabled: boolean;
  trigger: AutopilotTrigger;
  action: AutopilotAction;
  lastFiredAt: number | null;
  lastResult: string | null;
  nextFireAt: number | null; // only for time triggers when enabled; else null
}

export interface AutopilotTileSlot {
  slot: 1 | 2 | 3;
  profileId: string | null;
  /** Terisi kalau tile memegang skrip; profileId jadi null. */
  scriptId: string | null;
  active: boolean;
}

export interface AutopilotConfig {
  autoWirelessDebugging: boolean;
  startOnBoot: boolean;
}

export interface AutopilotState {
  profiles: AutopilotProfile[];
  rules: AutopilotRule[];
  scripts: AutopilotScript[];
  tiles: AutopilotTileSlot[];
  config: AutopilotConfig;
  serviceRunning: boolean;
  canWriteSecureSettings: boolean;
  exactAlarmAllowed: boolean;
}

export type FirewallBackendKind = 'chain3' | 'netpolicy' | 'unsupported' | 'unknown';
export interface FirewallStatusResult {
  backend: FirewallBackendKind;
  label: string;
  blockedPackages: string[];
}

export interface DozeStatusResult {
  userWhitelist: string[];
  systemWhitelist: string[];
}

export interface DozeAppStateResult {
  packageName: string;
  exempt: boolean;
  runAnyInBackground: string | null;
  bucket: string | null;
}

export interface ManualPairParams {
  host: string;
  port: number;
  code: string;
}

export interface ManualConnectParams {
  host: string;
  port: number;
}

export interface RpcRequest<P = unknown> {
  jsonrpc: '2.0';
  id: string;
  method: string;
  params?: P;
}

export interface RpcErrorPayload {
  code: number;
  message: string;
  data?: unknown;
}

export interface RpcResponse<R = unknown> {
  jsonrpc: '2.0';
  id: string;
  result?: R;
  error?: RpcErrorPayload;
}

export type InstallFormat = 'apk' | 'apks' | 'xapk' | 'apkm';
export type InstallKind = 'new' | 'update' | 'same' | 'downgrade';
export interface InstallStagedItem {
  stageId: string;
  fileName: string; // original display name (first file if several APKs were merged)
  format: InstallFormat;
  packageName: string;
  label: string;
  versionName: string;
  versionCode: number;
  installedVersionCode: number | null;
  kind: InstallKind;
  targetSdk: number;
  minSdk: number;
  sizeBytes: number; // bytes that will be streamed (selected splits + OBB)
  splitNames: string[]; // selected APK entries in install order, base first
  obbCount: number;
  iconDataUrl: string | null; // "data:image/png;base64,..." ~96px, or null
  signatureMismatch: boolean; // installed app exists and signing certs differ -> install fails unless uninstalled first
  needsLowSdkBypass: boolean; // SDK_INT >= 34 && targetSdk < 23 -> --bypass-low-target-sdk-block is added automatically
  warnings: string[]; // Indonesian, ready to show
}
export interface InstallerListResult {
  items: InstallStagedItem[];
  adbInstallAllowed: boolean | null; // Xiaomi/Redmi/POCO: persist.security.adbinstall === '1'; null = not Xiaomi or unknown
  busy: boolean; // an install job is running
  errors?: string[];
}
export interface InstallItemResult {
  stageId: string;
  packageName: string;
  ok: boolean;
  code: string | null;
  message: string;
}
export interface InstallerStagedEvent {
  items: InstallStagedItem[];
  errors: string[];
}
export interface InstallerProgressEvent {
  jobId: string;
  stageId: string;
  step: 'create' | 'write' | 'commit' | 'obb';
  label: string;
  bytesDone: number;
  bytesTotal: number;
}
export interface InstallerDoneEvent {
  jobId: string;
  results: InstallItemResult[];
}

// === Terminal ADB (shell interaktif, paling banyak satu sesi) ===

export interface TerminalOpenResult {
  sessionId: string;
}

export interface TerminalOutputEvent {
  sessionId: string;
  data: string;
}

export interface TerminalExitEvent {
  sessionId: string;
}

/** Calon lengkapan Tab: urut, unik, maks 50; folder berakhiran `/`. */
export interface TerminalCompleteResult {
  candidates: string[];
}

/** Lokasi berkas di HP ini, mis. `Download/kakas-terminal-....txt`. */
export interface TerminalSaveResult {
  path: string;
}

// === Akses aplikasi (selalu HP ini) ===

export interface AksesApp {
  packageName: string;
  label: string;
  uid: number;
  allowed: boolean;
}

export interface AksesStatusResult {
  enabled: boolean;
  /** Layanannya benar-benar hidup. */
  running: boolean;
  /** Debugging USB nyala, jadi layanan tetap hidup saat Debugging nirkabel mati. */
  usbDebugging: boolean;
  apps: AksesApp[];
}

export interface RpcEvent<P = unknown> {
  jsonrpc: '2.0';
  event:
    | 'adb.stateChanged'
    | 'pairing.portDetected'
    | 'command.progress'
    | 'snapshot.changed'
    | 'installer.staged'
    | 'installer.progress'
    | 'installer.done'
    | 'target.stateChanged'
    | 'terminal.output'
    | 'terminal.exit'
    | 'akses.changed';
  params: P;
}

export const STATIC_PROTECTED_PACKAGES: readonly string[] = [
  'id.kodok.bridge',
  'id.kodok.lite',
  'android',
  'com.android.systemui',
  'com.android.settings',
  'com.android.phone',
  'com.android.providers.settings',
  'com.android.providers.telephony',
  'com.android.server.telecom',
  'com.android.bluetooth',
  'com.android.wifi.resources',
  'com.android.shell',
  'com.android.networkstack',
  'com.android.permissioncontroller',
  'com.google.android.permissioncontroller',
  'com.miui.securitycenter',
  'com.xiaomi.finddevice',
  'com.miui.securitycore',
  'com.lbe.security.miui',
  'com.miui.global.packageinstaller',
  'com.miui.rom',
  'com.miui.core',
  'com.miui.system',
  'com.miui.notification',
  'com.xiaomi.misettings',
  'miui.systemui.plugin',
  'com.miui.miwallpaper',
  'com.miui.home',
  'com.mi.android.globallauncher',
  'com.xiaomi.account',
];
