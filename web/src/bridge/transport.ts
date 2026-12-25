import type {
  AksesStatusResult,
  ApkExtractResult,
  AppInspectResult,
  AppPackageInfo,
  AutopilotAction,
  AutopilotConfig,
  AutopilotProfile,
  AutopilotRule,
  AutopilotScript,
  AutopilotState,
  AutopilotTrigger,
  BridgeStatusResult,
  DeviceInventoryResult,
  DiagBatteryResult,
  DiagLiveResult,
  DiagMemoryResult,
  DiagNetworkPeriod,
  DiagNetworkResult,
  DiagUsageResult,
  DiagnosticsMetricsResult,
  DisplayMetrics,
  DozeAppStateResult,
  DozeStatusResult,
  FirewallStatusResult,
  ForceStopResult,
  GfxInfoResult,
  InstallItemResult,
  InstallStagedItem,
  InstallerListResult,
  InstallerProgressEvent,
  JunkCleanResult,
  JunkScanResult,
  KnownTarget,
  ManualConnectParams,
  ManualPairParams,
  PrivacyAuditResult,
  ProfileApplyParams,
  ProfileApplyResult,
  ProfileOperation,
  ProfileRollbackParams,
  ProfileRollbackResult,
  RemoteTargetInfo,
  TransportKind,
  RpcEvent,
  RpcRequest,
  RpcResponse,
  SnapshotListResult,
  TargetConnectParams,
  TargetConnectResult,
  TargetDiscoverResult,
  TargetListResult,
  TargetPairParams,
  TargetPairResult,
  TerminalCompleteResult,
  TerminalOpenResult,
  TerminalSaveResult,
  TrimCachesResult,
  WmApplyResult,
} from '@shared/rpc';
import { computeNextFireAt } from '../logic/autopilot';
import { type Bahasa, type PilihanBahasa, bahasa, t } from '../logic/bahasa';
import { POLA_ISIAN } from '../logic/isian';

export class RpcCallError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(message: string, code = -32000, data?: unknown) {
    super(message);
    this.name = 'RpcCallError';
    this.code = code;
    this.data = data;
  }
}

export function isSilentRpcError(err: unknown): boolean {
  if (err instanceof RpcCallError && err.code === RPC_ERR_CANCELLED) return true;
  if (err && typeof err === 'object' && 'code' in err) {
    return (err as { code?: unknown }).code === RPC_ERR_CANCELLED;
  }
  return false;
}

interface NativeWebMessageBridge {
  postMessage(message: string): void;
  onmessage: ((event: MessageEvent<string>) => void) | null;
}

declare global {
  interface Window {
    KodokBridge?: NativeWebMessageBridge;
  }
}

export type BridgeEventListener = (event: RpcEvent) => void;

export interface KodokTransport {
  readonly isNative: boolean;
  readonly kind: TransportKind;
  call<R = unknown, P = unknown>(method: string, params?: P, timeoutMs?: number): Promise<R>;
  subscribe(listener: BridgeEventListener): () => void;
  disconnect?(): void;
}

class NativeBridgeTransport implements KodokTransport {
  readonly isNative = true;
  readonly kind: TransportKind = 'native';
  private pending = new Map<
    string,
    { resolve: (val: unknown) => void; reject: (err: Error) => void; timer: number }
  >();
  private listeners = new Set<BridgeEventListener>();
  private reqCounter = 0;

  constructor(private readonly bridge: NativeWebMessageBridge) {
    this.bridge.onmessage = (event: MessageEvent<string>) => {
      this.handleIncoming(event.data);
    };
  }

  private handleIncoming(raw: string) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    if (typeof parsed.event === 'string') {
      const evt = parsed as unknown as RpcEvent;
      for (const listener of this.listeners) {
        try {
          listener(evt);
        } catch {
          // Isolate listener errors
        }
      }
      return;
    }

    if (typeof parsed.id === 'string') {
      const res = parsed as unknown as RpcResponse;
      const entry = this.pending.get(res.id);
      if (!entry) return;
      this.pending.delete(res.id);
      window.clearTimeout(entry.timer);
      if (res.error) {
        entry.reject(
          new RpcCallError(
            res.error.message || 'Bridge RPC error',
            res.error.code ?? -32000,
            res.error.data,
          ),
        );
      } else {
        entry.resolve(res.result);
      }
    }
  }

  call<R = unknown, P = unknown>(
    method: string,
    params?: P,
    timeoutMs = 30000,
  ): Promise<R> {
    const id = `kodok-${++this.reqCounter}-${Date.now()}`;
    const payload: RpcRequest<P> = {
      jsonrpc: '2.0',
      id,
      method,
      params,
    };

    return new Promise<R>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(t(`Timeout memanggil ${method} (${timeoutMs}ms)`, `Timed out calling ${method} (${timeoutMs}ms)`)));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: resolve as (val: unknown) => void,
        reject,
        timer,
      });

      try {
        this.bridge.postMessage(JSON.stringify(payload));
      } catch (err) {
        window.clearTimeout(timer);
        this.pending.delete(id);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  subscribe(listener: BridgeEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

class PreviewMockTransport implements KodokTransport {
  readonly isNative = false;
  readonly kind: TransportKind = 'preview';
  private listeners = new Set<BridgeEventListener>();

  private activeSnapshotId: string | null = null;
  private activeProfileId: string | null = null;
  private activeProfileName: string | null = null;
  private disabledSet = new Set<string>();
  private uninstalledSet = new Set<string>();
  private grayscale = false;
  private animScale = '1.0';
  private overrideDensity: number | null = null;
  private privateDnsMode = 'off';
  private privateDnsSpecifier: string | null = null;
  private personalizedAdEnabled: string | null = '1';
  private networkRecommendationsEnabled: string | null = '1';
  // Kontrol (Autopilot / firewall / Doze): state in-memory untuk ?preview=1.
  private canWriteSecure = false;
  private apConfig: AutopilotConfig = { autoWirelessDebugging: false, startOnBoot: true };
  private apProfiles: AutopilotProfile[] = [
    {
      id: 'mock-prof-mono',
      name: 'Monokrom',
      createdAt: Date.now() - 86_400_000,
      operations: [
        { type: 'set_setting', namespace: 'secure', key: 'accessibility_display_daltonizer_enabled', value: '1' },
        { type: 'set_setting', namespace: 'secure', key: 'accessibility_display_daltonizer', value: '0' },
      ],
    },
    {
      id: 'mock-prof-dns',
      name: 'DNS Anti-Iklan',
      createdAt: Date.now() - 86_400_000,
      operations: [
        { type: 'set_setting', namespace: 'global', key: 'private_dns_mode', value: 'hostname' },
        { type: 'set_setting', namespace: 'global', key: 'private_dns_specifier', value: 'dns.adguard-dns.com' },
      ],
    },
  ];
  private apRules: AutopilotRule[] = [
    {
      id: 'mock-rule-night',
      name: t('Monokrom malam', 'Night monochrome'),
      enabled: true,
      trigger: { type: 'time', hour: 22, minute: 0, days: [] },
      action: { type: 'apply_profile', profileId: 'mock-prof-mono' },
      lastFiredAt: null,
      lastResult: null,
      nextFireAt: null,
    },
    {
      id: 'mock-rule-battery',
      name: t('Hemat saat baterai tipis', 'Save when battery is low'),
      enabled: false,
      trigger: { type: 'battery_below', percent: 20 },
      action: { type: 'apply_profile', profileId: 'mock-prof-dns' },
      lastFiredAt: null,
      lastResult: null,
      nextFireAt: null,
    },
  ];
  private apScripts: AutopilotScript[] = [
    {
      id: 'mock-script-anim',
      name: t('Animasi cepat', 'Fast animations'),
      body: 'settings put global window_animation_scale 0.5\nsettings put global transition_animation_scale 0.5',
      createdAt: Date.now() - 86_400_000,
    },
  ];
  private apTiles: Array<{ slot: 1 | 2 | 3; profileId: string | null; scriptId: string | null }> = [
    { slot: 1, profileId: 'mock-prof-mono', scriptId: null },
    { slot: 2, profileId: null, scriptId: null },
    { slot: 3, profileId: null, scriptId: null },
  ];
  private apApplied = new Set<string>();
  private fwBlocked = new Set<string>();
  private dozeUser = new Set<string>(['com.whatsapp']);
  private appRunAny = new Map<string, string>();
  private appBucket = new Map<string, string>();

  // Mode HP Lain: state in-memory untuk ?preview=1 (HP lain palsu "Redmi Note 8").
  private mockActiveTarget: RemoteTargetInfo | null = null;
  private mockKnownTargets: KnownTarget[] = [];

  private mockTarget(host: string, port: number): RemoteTargetInfo {
    return {
      id: 'remote:MOCKREDMI8',
      serial: 'MOCKREDMI8',
      brand: 'Xiaomi',
      model: 'Redmi Note 8',
      manufacturer: 'Xiaomi',
      release: '11',
      sdkInt: 30,
      isMiuiOrHyperOs: true,
      host,
      port,
      state: 'connected',
      isSelf: false,
    };
  }

  private mockConnectTarget(host: string, port: number): RemoteTargetInfo {
    const t = this.mockTarget(host, port);
    this.mockActiveTarget = t;
    this.mockKnownTargets = [
      { serial: t.serial, brand: t.brand, model: t.model, lastHost: host, lastPort: port, lastConnectedAt: Date.now() },
      ...this.mockKnownTargets.filter((k) => k.serial !== t.serial),
    ];
    return t;
  }

  private mockTargetList(): TargetListResult {
    return { active: this.mockActiveTarget, known: [...this.mockKnownTargets] };
  }

  private akses: AksesStatusResult = {
    enabled: false,
    running: false,
    usbDebugging: true,
    apps: [
      { packageName: 'io.github.samolego.canta', label: 'Canta', uid: 10301, allowed: false },
      { packageName: 'com.aistra.hail', label: 'Hail', uid: 10302, allowed: false },
    ],
  };

  // Terminal: shell palsu untuk ?preview=1.
  private terminalCounter = 0;

  private mockTerminalOutput(sessionId: string, data: string) {
    queueMicrotask(() => this.emitMock('terminal.output', { sessionId, data }));
  }

  // Installer APK: state in-memory untuk ?preview=1.
  private installStaged: InstallStagedItem[] = [];
  private installBusy = false;
  private installJobCounter = 0;

  private emitMock(event: RpcEvent['event'], params: unknown) {
    const evt: RpcEvent = { jsonrpc: '2.0', event, params };
    for (const listener of this.listeners) {
      try {
        listener(evt);
      } catch {
        // Isolate listener errors
      }
    }
  }

  private installerList(): InstallerListResult {
    return { items: [...this.installStaged], adbInstallAllowed: false, busy: this.installBusy };
  }

  private mockStageItems(): InstallStagedItem[] {
    const n = ++this.installJobCounter;
    return [
      {
        stageId: `mock-stage-${n}-a`,
        fileName: 'Kakas-Demo-App.apk',
        format: 'apk',
        packageName: 'com.example.demo',
        label: 'Demo App',
        versionName: '1.2.3',
        versionCode: 123,
        installedVersionCode: null,
        kind: 'new',
        targetSdk: 34,
        minSdk: 26,
        sizeBytes: 47_395_635,
        splitNames: ['base.apk'],
        obbCount: 0,
        iconDataUrl: null,
        signatureMismatch: false,
        needsLowSdkBypass: false,
        warnings: [],
      },
      {
        stageId: `mock-stage-${n}-b`,
        fileName: 'Game-Besar.xapk',
        format: 'xapk',
        packageName: 'com.example.biggame',
        label: t('Game Besar', 'Big Game'),
        versionName: '2.0.1',
        versionCode: 2001,
        installedVersionCode: 1900,
        kind: 'update',
        targetSdk: 21,
        minSdk: 21,
        sizeBytes: 612_368_384,
        splitNames: ['base.apk', 'split_config.arm64_v8a.apk'],
        obbCount: 1,
        iconDataUrl: null,
        signatureMismatch: true,
        needsLowSdkBypass: true,
        warnings: [
          t('Signature beda dari aplikasi terpasang. Bakal gagal dipasang kalau aplikasi lama belum di-uninstall dulu (data hilang).', 'The signature doesn’t match the installed app. Installing will fail unless you uninstall the old one first (you’ll lose its data).'),
          'Target SDK lama (< 23): Kakas menambahkan bypass blokir Android 14+.',
          t('File OBB (1) akan disalin ke Android/obb/com.example.biggame/.', 'The OBB file (1) will be copied to Android/obb/com.example.biggame/.'),
        ],
      },
    ];
  }

  private runMockInstall(jobId: string, items: InstallStagedItem[]) {
    this.installBusy = true;
    const steps = 4;
    const tickMs = 500;
    let tick = 0;
    const timer = window.setInterval(() => {
      tick += 1;
      items.forEach((it, idx) => {
        const per = steps / items.length;
        const done = Math.max(0, Math.min(1, (tick - idx * per) / per));
        const p: InstallerProgressEvent = {
          jobId,
          stageId: it.stageId,
          step: done >= 1 ? 'commit' : 'write',
          label: done >= 1 ? 'Commit' : t(`Menyalin ${it.splitNames[0] ?? it.fileName}`, `Writing ${it.splitNames[0] ?? it.fileName}`),
          bytesDone: Math.round(it.sizeBytes * done),
          bytesTotal: it.sizeBytes,
        };
        if (done > 0 && done <= 1) this.emitMock('installer.progress', p);
      });
      if (tick >= steps) {
        window.clearInterval(timer);
        this.installBusy = false;
        const results: InstallItemResult[] = items.map((it) =>
          it.packageName === 'com.example.biggame'
            ? {
                stageId: it.stageId,
                packageName: it.packageName,
                ok: false,
                code: 'INSTALL_FAILED_UPDATE_INCOMPATIBLE',
                message:
                  t('Signature beda dari aplikasi terpasang. Uninstall aplikasi lama dulu (data app hilang), lalu pasang lagi.', 'The signature doesn’t match the installed app. Uninstall the old app first (app data is lost), then install again.'),
              }
            : { stageId: it.stageId, packageName: it.packageName, ok: true, code: null, message: t('Terpasang', 'Installed') },
        );
        const okIds = new Set(results.filter((r) => r.ok).map((r) => r.stageId));
        this.installStaged = this.installStaged.filter((s) => !okIds.has(s.stageId));
        this.emitMock('installer.done', { jobId, results });
      }
    }, tickMs);
  }

  private autopilotState(): AutopilotState {
    for (const r of this.apRules) {
      r.nextFireAt = r.enabled && r.trigger.type === 'time' ? computeNextFireAt(r.trigger) : null;
    }
    return {
      profiles: this.apProfiles.map((p) => ({ ...p })),
      rules: this.apRules.map((r) => ({ ...r })),
      scripts: this.apScripts.map((s) => ({ ...s })),
      tiles: this.apTiles.map((t) => ({
        ...t,
        active: t.profileId !== null && this.apApplied.has(t.profileId),
      })),
      config: { ...this.apConfig },
      serviceRunning: this.apRules.some((r) => r.enabled) || this.fwBlocked.size > 0,
      canWriteSecureSettings: this.canWriteSecure,
      exactAlarmAllowed: true,
    };
  }

  private mockApplyOps(ops: ProfileOperation[]) {
    for (const op of ops) {
      if (op.type === 'disable_package') this.disabledSet.add(op.packageName);
      if (op.type === 'enable_package') this.disabledSet.delete(op.packageName);
      if (op.type === 'uninstall_package') this.uninstalledSet.add(op.packageName);
      if (op.type === 'install_existing_package') this.uninstalledSet.delete(op.packageName);
      if (op.type === 'set_setting' && op.key === 'accessibility_display_daltonizer_enabled') this.grayscale = op.value === '1';
      if (op.type === 'set_setting' && op.key === 'window_animation_scale') this.animScale = op.value;
      if (op.type === 'set_setting' && op.key === 'private_dns_mode') {
        this.privateDnsMode = op.value;
        if (op.value === 'off') this.privateDnsSpecifier = null;
      }
      if (op.type === 'set_setting' && op.key === 'private_dns_specifier') this.privateDnsSpecifier = op.value;
      if (op.type === 'set_setting' && op.key === 'personalized_ad_enabled') this.personalizedAdEnabled = op.value;
      if (op.type === 'set_setting' && op.key === 'network_recommendations_enabled') this.networkRecommendationsEnabled = op.value;
      if (op.type === 'set_network_blocked') {
        if (op.blocked) this.fwBlocked.add(op.packageName);
        else this.fwBlocked.delete(op.packageName);
      }
      if (op.type === 'set_doze_whitelist') {
        if (op.exempt) this.dozeUser.add(op.packageName);
        else this.dozeUser.delete(op.packageName);
      }
      if (op.type === 'set_appops' && op.op === 'RUN_ANY_IN_BACKGROUND') this.appRunAny.set(op.packageName, op.mode);
      if (op.type === 'set_standby_bucket') this.appBucket.set(op.packageName, op.bucket);
    }
  }

  private readonly sampleApps: AppPackageInfo[] = [
    { packageName: 'id.kodok.bridge', label: 'Kakas', isSystem: false, isEnabled: true, isProtected: true, category: 'Utilitas' },
    { packageName: 'com.mi.android.globallauncher', label: 'POCO Launcher', isSystem: true, isEnabled: true, isProtected: true, category: 'Sistem' },
    { packageName: 'com.miui.msa.global', label: 'MSA (MIUI System Ads)', isSystem: true, isEnabled: true, isProtected: false, category: 'Sistem' },
    { packageName: 'com.miui.analytics', label: 'MIUI Analytics', isSystem: true, isEnabled: true, isProtected: false, category: 'Sistem' },
    { packageName: 'com.miui.weather2', label: t('Cuaca HyperOS', 'HyperOS Weather'), isSystem: true, isEnabled: true, isProtected: false, category: 'Sistem' },
    { packageName: 'com.whatsapp', label: 'WhatsApp', isSystem: false, isEnabled: true, isProtected: false, category: 'Chat' },
    { packageName: 'org.telegram.messenger', label: 'Telegram', isSystem: false, isEnabled: true, isProtected: false, category: 'Chat' },
    { packageName: 'com.instagram.android', label: 'Instagram', isSystem: false, isEnabled: true, isProtected: false, category: 'Sosmed' },
    { packageName: 'com.zhiliaoapp.musically', label: 'TikTok', isSystem: false, isEnabled: true, isProtected: false, category: 'Sosmed' },
    { packageName: 'com.google.android.youtube', label: 'YouTube', isSystem: true, isEnabled: true, isProtected: false, category: 'Video' },
    { packageName: 'com.mobile.legends', label: 'Mobile Legends', isSystem: false, isEnabled: true, isProtected: false, category: 'Game' },
    { packageName: 'com.shopee.id', label: 'Shopee', isSystem: false, isEnabled: true, isProtected: false, category: 'Belanja' },
    { packageName: 'com.android.chrome', label: 'Chrome', isSystem: true, isEnabled: true, isProtected: false, category: 'Browser' },
  ];

  // Penghitung CPU palsu buat diag.live.
  private mockCpuTotal = 100000;
  private mockCpuIdle = 70000;

  async call<R = unknown, P = unknown>(method: string, params?: P): Promise<R> {
    switch (method) {
      case 'bridge.status': {
        const res: BridgeStatusResult = {
          state: 'disconnected',
          device: {
            brand: 'Preview Browser',
            model: t('Mode Preview UI', 'UI Preview Mode'),
            manufacturer: 'Browser',
            release: '-',
            sdkInt: 0,
            isMiuiOrHyperOs: false,
            miuiVersionName: '',
            securityAdbInput: '',
          },
          appVersion: '0.0.0-preview',
          canWriteSecureSettings: this.canWriteSecure,
          activeSnapshotId: this.activeSnapshotId,
          activeProfileId: this.activeProfileId,
          activeProfileName: this.activeProfileName,
          webSource: 'bundled',
          lastError: t('Buka lewat aplikasi Kakas di HP Android biar perintah ADB-nya beneran jalan.', 'Open this in the Kakas app on an Android phone so the ADB commands actually run.'),
        };
        const wanted = (params as { target?: string } | undefined)?.target;
        if (wanted && this.mockActiveTarget && wanted === this.mockActiveTarget.id) {
          const t = this.mockActiveTarget;
          res.state = t.state;
          res.host = t.host;
          res.port = t.port;
          res.device = {
            brand: t.brand,
            model: t.model,
            manufacturer: t.manufacturer,
            release: t.release,
            sdkInt: t.sdkInt,
            isMiuiOrHyperOs: t.isMiuiOrHyperOs,
            miuiVersionName: 'V12',
            securityAdbInput: '1',
          };
          res.canWriteSecureSettings = false;
          res.lastError = undefined;
          res.target = t;
        }
        return res as R;
      }
      case 'device.inventory': {
        const res: DeviceInventoryResult = {
          packages: this.sampleApps.map((a) => ({
            ...a,
            isEnabled: !this.disabledSet.has(a.packageName) && !this.uninstalledSet.has(a.packageName),
            isUninstalled: this.uninstalledSet.has(a.packageName),
          })),
          settings: {
            daltonizerEnabled: this.grayscale ? '1' : '0',
            daltonizerMode: this.grayscale ? '0' : null,
            windowAnimationScale: this.animScale,
            transitionAnimationScale: this.animScale,
            animatorDurationScale: this.animScale,
            privateDnsMode: this.privateDnsMode,
            privateDnsSpecifier: this.privateDnsSpecifier,
            personalizedAdEnabled: this.personalizedAdEnabled,
            networkRecommendationsEnabled: this.networkRecommendationsEnabled,
          },
          protectedPackages: ['id.kodok.bridge', 'com.mi.android.globallauncher'],
        };
        return res as R;
      }
      case 'diag.metrics': {
        const res: DiagnosticsMetricsResult = {
          timestamp: Date.now(),
          memory: { totalMb: 8192, availableMb: 3420 + this.disabledSet.size * 45, usedMb: 4772 - this.disabledSet.size * 45 },
          battery: { level: 82, status: 'Discharging', tempC: 33.4, voltageMv: 4010 },
          thermal: { status: 'NONE', maxTempC: 35.1 },
          storage: { totalBytes: 465 * 1024 ** 3, freeBytes: 369 * 1024 ** 3 },
          packages: { total: 245, userTotal: 54, disabledCount: this.disabledSet.size },
          settings: {
            daltonizerEnabled: this.grayscale ? '1' : '0',
            daltonizerMode: this.grayscale ? '0' : null,
            windowAnimationScale: this.animScale,
            transitionAnimationScale: this.animScale,
            animatorDurationScale: this.animScale,
            privateDnsMode: this.privateDnsMode,
            privateDnsSpecifier: this.privateDnsSpecifier,
            personalizedAdEnabled: this.personalizedAdEnabled,
            networkRecommendationsEnabled: this.networkRecommendationsEnabled,
          },
        };
        return res as R;
      }
      case 'diag.gfxinfo': {
        const p = params as { packageName?: string };
        const res: GfxInfoResult = {
          packageName: p?.packageName || 'com.whatsapp',
          totalFrames: 1120,
          jankyFrames: 28,
          jankyPercent: 2.5,
          p50Ms: 5,
          p90Ms: 9,
          p95Ms: 13,
          p99Ms: 21,
          rawSnippet: 'Total frames rendered: 1120\nJanky frames: 28 (2.50%)',
        };
        return res as R;
      }
      case 'diag.live': {
        this.mockCpuTotal += 2400;
        this.mockCpuIdle += Math.round(2400 * (0.5 + Math.random() * 0.4));
        const used = 4600 + Math.round(Math.random() * 500);
        const res: DiagLiveResult = {
          timestamp: Date.now(),
          cpuTotal: this.mockCpuTotal,
          cpuIdle: this.mockCpuIdle,
          memory: { totalMb: 8192, availableMb: 8192 - used, usedMb: used },
          battery: { level: 82, status: 'Discharging', tempC: 33.4, voltageMv: 3990 + Math.round(Math.random() * 40) },
          thermal: { status: 'NONE', maxTempC: 35 + Math.round(Math.random() * 40) / 10 },
        };
        return res as R;
      }
      case 'diag.battery': {
        const res: DiagBatteryResult = {
          health: { designMah: 5000, fullMah: 3664, healthPercent: 73, healthSource: 'learned', cycleCount: 1295 },
          onBatteryMs: 6_688_000,
          screenOnMs: 3_875_000,
          dischargedMah: 407,
          drainMah: 397,
          entries: [
            { uid: 'u0a620', packageName: 'com.instagram.android', label: 'Instagram', mah: 134, backgroundMah: 6, wakelockMs: 730_000, wakelockTag: 'AudioMix', wakelockCount: 14 },
            { uid: '1000', packageName: null, label: t('Sistem Android', 'Android System'), mah: 82.8, backgroundMah: null, wakelockMs: 13_710, wakelockTag: 'DozeHost', wakelockCount: 39 },
            { uid: 'u0a147', packageName: 'com.whatsapp', label: 'WhatsApp', mah: 3.7, backgroundMah: 3.7, wakelockMs: 0, wakelockTag: null, wakelockCount: 0 },
          ],
        };
        return res as R;
      }
      case 'diag.memory': {
        const res: DiagMemoryResult = {
          entries: [
            { packageName: null, label: t('Sistem Android', 'Android System'), mb: 626 },
            { packageName: 'com.whatsapp', label: 'WhatsApp', mb: 412 },
            { packageName: 'com.android.chrome', label: 'Chrome', mb: 262 },
          ],
        };
        return res as R;
      }
      case 'diag.usage': {
        const res: DiagUsageResult = {
          today: [
            { packageName: 'com.whatsapp', label: 'WhatsApp', ms: 5_321_000 },
            { packageName: 'com.instagram.android', label: 'Instagram', ms: 2_338_000 },
          ],
          week: [
            { packageName: 'com.whatsapp', label: 'WhatsApp', ms: 31_200_000 },
            { packageName: 'com.google.android.youtube', label: 'YouTube', ms: 18_900_000 },
          ],
          weekStart: Date.now() - 3 * 86_400_000,
        };
        return res as R;
      }
      case 'diag.network': {
        const period = (kali: number): DiagNetworkPeriod => ({
          wifiBytes: 820_000_000 * kali,
          mobileBytes: 96_000_000 * kali,
          entries: [
            { uid: 10147, packageName: 'com.google.android.youtube', label: 'YouTube', wifiBytes: 610_000_000 * kali, mobileBytes: 12_000_000 * kali },
            { uid: 10119, packageName: 'com.whatsapp', label: 'WhatsApp', wifiBytes: 48_000_000 * kali, mobileBytes: 71_000_000 * kali },
            { uid: -5, packageName: null, label: 'Hotspot & tethering', wifiBytes: 0, mobileBytes: 9_000_000 * kali },
          ],
        });
        const res: DiagNetworkResult = { today: period(1), week: period(6) };
        return res as R;
      }
      case 'display.get': {
        const res: DisplayMetrics = {
          physicalWidth: 1220,
          physicalHeight: 2712,
          overrideWidth: null,
          overrideHeight: null,
          physicalDensity: 480,
          overrideDensity: this.overrideDensity,
        };
        return res as R;
      }
      case 'display.applyTemp': {
        const p = params as { density?: number; revertSec?: number };
        this.overrideDensity = p.density ?? null;
        return {
          applied: true,
          display: { physicalWidth: 1220, physicalHeight: 2712, overrideWidth: null, overrideHeight: null, physicalDensity: 480, overrideDensity: this.overrideDensity },
          revertInSec: p.revertSec ?? 15,
        } as R;
      }
      case 'display.confirm':
        return { confirmed: true } as R;
      case 'display.reset':
        this.overrideDensity = null;
        return { physicalWidth: 1220, physicalHeight: 2712, overrideWidth: null, overrideHeight: null, physicalDensity: 480, overrideDensity: null } as R;
      case 'app.extractApk': {
        const { packageName } = params as { packageName: string };
        return { packageName, outputDir: `/sdcard/Download/Kakas/${packageName}`, files: ['base.apk'] } as R;
      }
      case 'app.forceStop': {
        const { packageName } = params as { packageName: string };
        return { packageName, stopped: true, miuiSecurityBlocked: false, output: '' } as R;
      }
      case 'app.setBahasa': {
        const { pilihan } = params as { pilihan: PilihanBahasa };
        return { bahasa: pilihan === 'auto' ? bahasa : pilihan } as R;
      }

      case 'app.openDetails': {
        const { packageName } = params as { packageName: string };
        return { opened: true, packageName } as R;
      }
      case 'app.inspect': {
        const { packageName } = params as { packageName: string };
        const found = this.sampleApps.find((a) => a.packageName === packageName);
        const res: AppInspectResult = {
          packageName,
          label: found?.label ?? packageName,
          versionName: '2026.1.0-preview',
          versionCode: 10200,
          isSystem: found?.isSystem ?? false,
          isEnabled: !this.disabledSet.has(packageName) && !this.uninstalledSet.has(packageName),
          isUninstalled: this.uninstalledSet.has(packageName),
          isProtected: found?.isProtected ?? false,
          apkSizeBytes: 14_250_000,
          sourceDir: found?.isSystem ? `/system/priv-app/${packageName}/base.apk` : `/data/app/${packageName}/base.apk`,
          installerPackage: found?.isSystem ? null : 'com.android.vending',
          firstInstallTime: Date.now() - 86_400_000 * 30,
          lastUpdateTime: Date.now() - 86_400_000 * 3,
        };
        return res as R;
      }
      case 'app.trimCaches':
        return { trimmed: true, output: '' } as R;
      case 'junk.scan': {
        const res: JunkScanResult = {
          totalAppCacheBytes: 1_950_000_000,
          topAppCaches: [
            { packageName: 'com.instagram.android', label: 'Instagram', cacheBytes: 760_000_000 },
            { packageName: 'org.telegram.messenger', label: 'Telegram', cacheBytes: 490_000_000 },
          ],
          items: [
            {
              id: 'tmp:/data/local/tmp/test.apk',
              path: '/data/local/tmp/test.apk',
              label: 'ADB Temp: test.apk',
              category: 'temp',
              scope: 'universal',
              sizeKb: 206848,
              description: t('File/folder sementara ADB di /data/local/tmp.', 'Temporary ADB file/folder in /data/local/tmp.'),
            },
            {
              id: 'known:/sdcard/MIUI/debug_log',
              path: '/sdcard/MIUI/debug_log',
              label: t('Log Debug MIUI / HyperOS', 'MIUI / HyperOS debug log'),
              category: 'oem_logs',
              scope: 'xiaomi_hyperos',
              sizeKb: 4096,
              description: t('Log diagnostik sistem bawaan Xiaomi/POCO.', 'Built-in Xiaomi/POCO system diagnostic log.'),
            },
          ],
          totalJunkKb: 210944,
          scannedAt: Date.now(),
        };
        return res as R;
      }
      case 'junk.clean': {
        const p = params as { paths?: string[] };
        const res: JunkCleanResult = {
          deletedPaths: p.paths ?? [],
          failedPaths: [],
          freedKb: 206848,
        };
        return res as R;
      }
      case 'privacy.audit': {
        const res: PrivacyAuditResult = {
          entries: [
            {
              packageName: 'com.instagram.android',
              label: 'Instagram',
              isSystem: false,
              ops: ['CAMERA', 'RECORD_AUDIO', 'FINE_LOCATION'],
            },
          ],
        };
        return res as R;
      }
      case 'snapshot.list': {
        const res: SnapshotListResult = {
          activeSnapshotId: this.activeSnapshotId,
          snapshots: this.activeSnapshotId
            ? [
                {
                  snapshotId: this.activeSnapshotId,
                  profileId: this.activeProfileId ?? 'strict',
                  profileName: this.activeProfileName ?? 'Strict Dumbphone (Preview)',
                  createdAt: Date.now(),
                  packageCount: this.disabledSet.size,
                  settingCount: 5,
                  isActive: true,
                },
              ]
            : [],
        };
        return res as R;
      }
      case 'profile.apply': {
        const p = params as ProfileApplyParams;
        this.mockApplyOps(p.operations);
        this.activeSnapshotId = `preview-${Date.now()}`;
        this.activeProfileId = p.profileId;
        this.activeProfileName = p.profileName;
        return {
          snapshotId: this.activeSnapshotId,
          appliedCount: p.operations.length,
          failedCount: 0,
          miuiSecurityBlocked: false,
          results: [],
        } as R;
      }
      case 'profile.rollback': {
        const count = this.disabledSet.size + this.uninstalledSet.size + 5;
        this.disabledSet.clear();
        this.uninstalledSet.clear();
        this.grayscale = false;
        this.animScale = '1.0';
        this.fwBlocked.clear();
        this.apApplied.clear();
        const sid = this.activeSnapshotId ?? 'preview';
        this.activeSnapshotId = null;
        this.activeProfileId = null;
        this.activeProfileName = null;
        return { snapshotId: sid, restoredCount: count, failedCount: 0, results: [] } as R;
      }
      case 'autopilot.get':
        return this.autopilotState() as R;
      case 'autopilot.saveProfile': {
        const { profile } = params as { profile: { id?: string; name: string; operations: ProfileOperation[] } };
        const name = profile.name.trim();
        if (name.length < 1 || name.length > 40) throw new Error(t('Nama profil harus 1-40 karakter.', 'The profile name must be 1-40 characters.'));
        const existing = profile.id ? this.apProfiles.find((x) => x.id === profile.id) : undefined;
        if (existing) {
          existing.name = name;
          existing.operations = profile.operations;
        } else {
          this.apProfiles.push({
            id: `mock-prof-${Date.now()}-${this.apProfiles.length}`,
            name,
            operations: profile.operations,
            createdAt: Date.now(),
          });
        }
        return this.autopilotState() as R;
      }
      case 'autopilot.deleteProfile': {
        const { id } = params as { id: string };
        this.apProfiles = this.apProfiles.filter((x) => x.id !== id);
        for (const r of this.apRules) if ('profileId' in r.action && r.action.profileId === id) r.enabled = false;
        for (const t of this.apTiles) if (t.profileId === id) t.profileId = null;
        this.apApplied.delete(id);
        return this.autopilotState() as R;
      }
      case 'autopilot.saveRule': {
        const { rule } = params as {
          rule: { id?: string; name: string; enabled: boolean; trigger: AutopilotTrigger; action: AutopilotAction };
        };
        const name = rule.name.trim();
        if (name.length < 1 || name.length > 40) throw new Error(t('Nama aturan harus 1-40 karakter.', 'The rule name must be 1-40 characters.'));
        const { action } = rule;
        if (action.type === 'run_script') {
          const script = this.apScripts.find((x) => x.id === action.scriptId);
          if (!script) throw new Error(t('Skrip buat aksi ini nggak ketemu.', 'The script for this action wasn’t found.'));
          if (rule.enabled && POLA_ISIAN.test(script.body)) {
            throw new Error(t('Di skrip ini masih ada bagian yang kosong. Isi dulu sebelum dijadwalkan.', 'This script still has blanks to fill in. Fill them in before scheduling it.'));
          }
        } else if (!this.apProfiles.some((x) => x.id === action.profileId)) {
          throw new Error(t('Profil buat aksi ini nggak ketemu.', 'The profile for this action wasn’t found.'));
        }
        const existing = rule.id ? this.apRules.find((x) => x.id === rule.id) : undefined;
        if (existing) {
          existing.name = name;
          existing.enabled = rule.enabled;
          existing.trigger = rule.trigger;
          existing.action = rule.action;
        } else {
          this.apRules.push({
            id: `mock-rule-${Date.now()}-${this.apRules.length}`,
            name,
            enabled: rule.enabled,
            trigger: rule.trigger,
            action: rule.action,
            lastFiredAt: null,
            lastResult: null,
            nextFireAt: null,
          });
        }
        return this.autopilotState() as R;
      }
      case 'autopilot.deleteRule': {
        const { id } = params as { id: string };
        this.apRules = this.apRules.filter((x) => x.id !== id);
        return this.autopilotState() as R;
      }
      case 'autopilot.saveScript': {
        const { script } = params as { script: { id?: string; name: string; body: string } };
        const name = script.name.trim();
        if (name.length < 1 || name.length > 40) throw new Error(t('Nama harus 1-40 karakter', 'The name must be 1-40 characters'));
        if (!script.body.trim() || script.body.length > 8000) throw new Error(t('Isi skrip harus 1-8000 karakter', 'The script content must be 1-8000 characters'));
        const existing = this.apScripts.find((x) => x.id === script.id);
        if (existing) {
          existing.name = name;
          existing.body = script.body;
        } else {
          if (this.apScripts.length >= 100) throw new Error(t('Maksimal 100 skrip', '100 scripts max'));
          const id = `mock-script-${Date.now()}-${this.apScripts.length}`;
          this.apScripts.push({ id, name, body: script.body, createdAt: Date.now() });
        }
        return this.autopilotState() as R;
      }
      case 'autopilot.deleteScript': {
        const { id } = params as { id: string };
        this.apScripts = this.apScripts.filter((x) => x.id !== id);
        for (const r of this.apRules) if (r.action.type === 'run_script' && r.action.scriptId === id) r.enabled = false;
        for (const t of this.apTiles) if (t.scriptId === id) t.scriptId = null;
        return this.autopilotState() as R;
      }
      case 'autopilot.setTile': {
        const { slot, profileId, scriptId = null } = params as {
          slot: 1 | 2 | 3;
          profileId: string | null;
          scriptId?: string | null;
        };
        const tile = this.apTiles.find((t) => t.slot === slot);
        if (!tile) throw new Error(t('Slot tile nggak valid.', 'That tile slot isn’t valid.'));
        if (profileId !== null && scriptId !== null) throw new Error(t('Pilih profil atau skrip, jangan dua-duanya.', 'Pick a profile or a script, not both.'));
        if (profileId !== null && !this.apProfiles.some((x) => x.id === profileId)) {
          throw new Error(t('Profil nggak ketemu.', 'Profile not found.'));
        }
        if (scriptId !== null && !this.apScripts.some((x) => x.id === scriptId)) {
          throw new Error(t('Skrip nggak ketemu.', 'Script not found.'));
        }
        tile.profileId = profileId;
        tile.scriptId = scriptId;
        return this.autopilotState() as R;
      }
      case 'autopilot.setConfig': {
        const p = params as Partial<AutopilotConfig>;
        if (p.autoWirelessDebugging !== undefined) this.apConfig.autoWirelessDebugging = p.autoWirelessDebugging;
        if (p.startOnBoot !== undefined) this.apConfig.startOnBoot = p.startOnBoot;
        return this.autopilotState() as R;
      }
      case 'autopilot.runNow': {
        const { ruleId } = params as { ruleId: string };
        const rule = this.apRules.find((x) => x.id === ruleId);
        if (!rule) throw new Error(t('Aturan nggak ketemu.', 'Rule not found.'));
        const { action } = rule;
        const prof = this.apProfiles.find((x) => 'profileId' in action && x.id === action.profileId);
        let message: string;
        let ok = true;
        if (action.type === 'run_script') {
          const script = this.apScripts.find((x) => x.id === action.scriptId);
          ok = script !== undefined;
          message = script ? t(`${script.name} selesai`, `${script.name} finished`) : t('Skrip sudah dihapus', 'The script was deleted');
        } else if (!prof) {
          ok = false;
          message = t('Profil nggak ketemu', 'Profile not found');
        } else if (rule.action.type === 'apply_profile') {
          if (this.apApplied.has(prof.id)) {
            message = t(`${prof.name} sudah aktif`, `${prof.name} is already on`);
          } else {
            this.mockApplyOps(prof.operations);
            this.apApplied.add(prof.id);
            message = t(`${prof.name} diterapkan (${prof.operations.length} ok, 0 gagal)`, `${prof.name} applied (${prof.operations.length} ok, 0 failed)`);
          }
        } else if (this.apApplied.delete(prof.id)) {
          message = t(`${prof.name} dibatalkan`, `${prof.name} undone`);
        } else {
          ok = false;
          message = t('Nggak ada perubahan dari profil ini buat dibatalkan', 'No changes from this profile to undo');
        }
        rule.lastFiredAt = Date.now();
        rule.lastResult = message;
        return { ok, message } as R;
      }
      case 'system.grantSecureSettings': {
        this.canWriteSecure = true;
        return { granted: true, message: t('Izin WRITE_SECURE_SETTINGS diberikan (preview).', 'WRITE_SECURE_SETTINGS permission granted (preview).') } as R;
      }
      case 'firewall.status': {
        const res: FirewallStatusResult = {
          backend: 'chain3',
          label:
            t('Blokir total internet app (Wi-Fi & data). Aturan hilang saat HP restart. Kakas pasang lagi saat nyambung.', 'Blocks all internet for an app (Wi-Fi and data). The rule is lost when the phone restarts. Kakas applies it again once ADB reconnects.'),
          blockedPackages: [...this.fwBlocked],
        };
        return res as R;
      }
      case 'doze.status': {
        const res: DozeStatusResult = {
          userWhitelist: [...this.dozeUser],
          systemWhitelist: ['com.android.providers.downloads', 'com.google.android.gms'],
        };
        return res as R;
      }
      case 'doze.appState': {
        const { packageName } = params as { packageName: string };
        const res: DozeAppStateResult = {
          packageName,
          exempt: this.dozeUser.has(packageName),
          runAnyInBackground: this.appRunAny.get(packageName) ?? 'allow',
          bucket: this.appBucket.get(packageName) ?? 'active',
        };
        return res as R;
      }
      case 'installer.pickFiles': {
        window.setTimeout(() => {
          this.installStaged = [...this.installStaged, ...this.mockStageItems()];
          this.emitMock('installer.staged', { items: [...this.installStaged], errors: [] });
        }, 600);
        return { started: true } as R;
      }
      case 'installer.list':
        return this.installerList() as R;
      case 'installer.remove': {
        const { stageId } = params as { stageId: string };
        this.installStaged = this.installStaged.filter((i) => i.stageId !== stageId);
        return this.installerList() as R;
      }
      case 'installer.install': {
        const { stageIds } = params as { stageIds: string[] };
        if (this.installBusy) throw new Error(t('Sedang memasang aplikasi lain', 'Another app is being installed'));
        const items = this.installStaged.filter((i) => stageIds.includes(i.stageId));
        if (items.length === 0) throw new Error(t('Nggak ada file yang dipilih.', 'No files selected.'));
        const jobId = `mock-job-${++this.installJobCounter}`;
        this.runMockInstall(jobId, items);
        return { jobId } as R;
      }
      case 'target.list':
        return this.mockTargetList() as R;
      case 'target.discover': {
        const res: TargetDiscoverResult = {
          services: [
            { name: 'adb-MOCKREDMI8-pair', kind: 'pairing', host: '192.168.1.20', port: 37123, isSelf: false },
          ],
        };
        return res as R;
      }
      case 'target.pair': {
        const p = params as TargetPairParams;
        if (!/^\d{6}$/.test(p.code ?? '')) throw new Error(t('Kode pairing harus 6 digit.', 'The pairing code must be 6 digits.'));
        const res: TargetPairResult = {
          paired: true,
          target: this.mockConnectTarget(p.host, p.connectPort ?? 40123),
          needConnectPort: false,
        };
        return res as R;
      }
      case 'target.connect': {
        const p = params as TargetConnectParams;
        const res: TargetConnectResult = { target: this.mockConnectTarget(p.host, p.port) };
        return res as R;
      }
      case 'target.reconnect': {
        const { serial } = params as { serial: string };
        const known = this.mockKnownTargets.find((k) => k.serial === serial);
        if (!known) throw new Error(t('HP itu belum pernah di-pairing.', 'That phone was never paired.'));
        const res: TargetConnectResult = { target: this.mockConnectTarget(known.lastHost, known.lastPort) };
        return res as R;
      }
      case 'target.disconnect':
        this.mockActiveTarget = null;
        return { disconnected: true } as R;
      case 'target.forget': {
        const { serial } = params as { serial: string };
        this.mockKnownTargets = this.mockKnownTargets.filter((k) => k.serial !== serial);
        if (this.mockActiveTarget?.serial === serial) this.mockActiveTarget = null;
        return this.mockTargetList() as R;
      }
      case 'akses.status':
        return structuredClone(this.akses) as R;
      case 'akses.setEnabled': {
        const { enabled } = params as { enabled: boolean };
        this.akses.enabled = this.akses.running = enabled;
        return structuredClone(this.akses) as R;
      }
      case 'akses.setAllowed': {
        const { uid, allowed } = params as { uid: number; allowed: boolean };
        for (const a of this.akses.apps) if (a.uid === uid) a.allowed = allowed;
        return structuredClone(this.akses) as R;
      }
      case 'akses.revokeAll':
        for (const a of this.akses.apps) a.allowed = false;
        return structuredClone(this.akses) as R;
      case 'akses.enableUsbDebugging':
        this.akses.usbDebugging = true;
        return structuredClone(this.akses) as R;
      case 'terminal.open': {
        const sessionId = `preview-term-${++this.terminalCounter}`;
        this.mockTerminalOutput(sessionId, '@@KKS:0:/@@');
        return { sessionId } as R;
      }
      case 'terminal.write': {
        const { sessionId, data } = params as { sessionId: string; data: string };
        for (const baris of data.replace(/\n$/, '').split('\n')) {
          this.mockTerminalOutput(sessionId, `(pratinjau) ${baris}\n@@KKS:0:/@@`);
        }
        return { written: true } as R;
      }
      case 'terminal.complete': {
        const { word, command } = params as { word: string; command: boolean };
        const contoh =
          command && !word.includes('/')
            ? ['cat', 'cd', 'cmd', 'echo', 'getprop', 'logcat', 'ls', 'pm', 'settings']
            : ['Download/', 'Documents/', t('catatan hari ini.txt', 'notes today.txt'), 'com.whatsapp'];
        return { candidates: contoh.filter((x) => x.startsWith(word)).sort() } as R;
      }
      case 'terminal.saveOutput':
        return { path: 'Download/kakas-terminal-pratinjau.txt' } as R;
      case 'terminal.interrupt': {
        const { sessionId } = params as { sessionId: string };
        this.mockTerminalOutput(sessionId, '^C\n@@KKS:130:/@@');
        return { interrupted: true } as R;
      }
      case 'terminal.close':
        return { closed: true } as R;
      default:
        throw new Error(t(`Aksi "${method}" cuma jalan kalau dibuka lewat aplikasi Kakas.`, `"${method}" only works when opened in the Kakas app.`));
    }
  }

  subscribe(listener: BridgeEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

let cachedDefaultTransport: KodokTransport | null = null;
export function getKodokTransport(): KodokTransport {
  if (cachedDefaultTransport) return cachedDefaultTransport;
  if (typeof window !== 'undefined' && window.KodokBridge) {
    cachedDefaultTransport = new NativeBridgeTransport(window.KodokBridge);
  } else {
    cachedDefaultTransport = new PreviewMockTransport();
  }
  return cachedDefaultTransport;
}

// === Mode HP Lain: target RPC ===

/** Target RPC saat ini: 'local' (HP ini) atau 'remote:<serial>'. Tidak disimpan antar sesi. */
let rpcTarget = 'local';

export function setRpcTarget(id: string): void {
  rpcTarget = id || 'local';
}

export function getRpcTarget(): string {
  return rpcTarget;
}

// Selalu lokal: koneksi HP ini, pairing/koneksi HP lain, antrean file installer, skrip, dan berkas simpanan.
const LOCAL_ONLY_PREFIXES = ['adb.', 'akses.', 'target.'];
const LOCAL_ONLY_METHODS = new Set([
  'installer.pickFiles',
  'installer.list',
  'installer.remove',
  'autopilot.saveScript',
  'autopilot.deleteScript',
  'terminal.saveOutput',
]);

/**
 * Sisipkan `target` ke param bila target bukan 'local' dan method-nya tidak khusus-lokal.
 * Target 'local' mengembalikan param apa adanya (mode lokal identik dengan sebelumnya).
 */
export function withRpcTarget(method: string, params: unknown, target: string): unknown {
  if (target === 'local') return params;
  if (LOCAL_ONLY_PREFIXES.some((p) => method.startsWith(p)) || LOCAL_ONLY_METHODS.has(method)) {
    return params;
  }
  return { ...((params as Record<string, unknown> | undefined) ?? {}), target };
}

export const RPC_ERR_CANCELLED = -32800;

/** Konfirmasi UI sebelum aksi yang mengubah HP lain. Mengembalikan false bila user membatalkan. */
export type RemoteActionGuard = (method: string, params: unknown) => Promise<boolean>;

let remoteActionGuard: RemoteActionGuard | null = null;

export function setRemoteActionGuard(guard: RemoteActionGuard | null): void {
  remoteActionGuard = guard;
}

// Aksi yang mengubah HP lain dan perlu konfirmasi bernama HP itu. Rollback & installer (user sudah memilih) tidak.
const REMOTE_GUARDED_METHODS = new Set([
  'profile.apply',
  'junk.clean',
  'app.forceStop',
  'app.trimCaches',
  'display.applyTemp',
  'display.reset',
]);

async function callRemoteRpc<R>(
  method: string,
  params: unknown,
  timeoutMs: number | undefined,
  target: string,
): Promise<R> {
  if (remoteActionGuard && REMOTE_GUARDED_METHODS.has(method)) {
    const ok = await remoteActionGuard(method, params);
    // Target berganti saat menunggu konfirmasi: jangan menjalankan aksi ke HP yang salah.
    if (!ok || rpcTarget !== target) {
      throw new RpcCallError(t('Dibatalkan. HP lain nggak diubah.', 'Canceled. The other phone wasn’t changed.'), RPC_ERR_CANCELLED);
    }
  }
  return await getKodokTransport().call<R, unknown>(
    method,
    withRpcTarget(method, params, target),
    timeoutMs,
  );
}

function callRpc<R = unknown, P = unknown>(
  method: string,
  params?: P,
  timeoutMs?: number,
): Promise<R> {
  const target = rpcTarget;
  if (target !== 'local') return callRemoteRpc<R>(method, params, timeoutMs, target);
  return getKodokTransport().call<R, P>(method, params, timeoutMs);
}

export const KodokApi = {
  status: () => callRpc<BridgeStatusResult>('bridge.status'),
  startPairing: () => callRpc<{ started: boolean }>('adb.startPairing'),
  stopPairing: () => callRpc<{ stopped: boolean }>('adb.stopPairing'),
  setBahasa: (pilihan: PilihanBahasa) => callRpc<{ bahasa: Bahasa }>('app.setBahasa', { pilihan }),
  pairManual: (params: ManualPairParams) =>
    callRpc<{ paired: boolean; connected?: boolean; connectError?: string }>('adb.pairManual', params),
  connectManual: (params: ManualConnectParams) =>
    callRpc<{ connected: boolean }>('adb.connectManual', params),
  reconnect: () => callRpc<{ connected: boolean; host?: string; port?: number }>('adb.reconnect'),
  openDevSettings: () => callRpc<{ opened: boolean }>('adb.openDevSettings'),
  inventory: () => callRpc<DeviceInventoryResult>('device.inventory', undefined, 45000),
  applyProfile: (params: ProfileApplyParams) =>
    callRpc<ProfileApplyResult>('profile.apply', params, 120000),
  rollbackProfile: (params: ProfileRollbackParams = {}) =>
    callRpc<ProfileRollbackResult>('profile.rollback', params, 120000),
  listSnapshots: () => callRpc<SnapshotListResult>('snapshot.list'),
  diagnostics: () => callRpc<DiagnosticsMetricsResult>('diag.metrics', undefined, 30000),
  gfxInfo: (packageName: string) =>
    callRpc<GfxInfoResult>('diag.gfxinfo', { packageName }, 20000),
  diagLive: () => callRpc<DiagLiveResult>('diag.live', undefined, 12000),
  diagBattery: () => callRpc<DiagBatteryResult>('diag.battery', undefined, 45000),
  diagMemory: () => callRpc<DiagMemoryResult>('diag.memory', undefined, 35000),
  diagUsage: () => callRpc<DiagUsageResult>('diag.usage', undefined, 40000),
  diagNetwork: () => callRpc<DiagNetworkResult>('diag.network', undefined, 45000),
  displayGet: () =>
    callRpc<DisplayMetrics>('display.get', undefined, 15000),
  displayApplyTemp: (params: { width?: number; height?: number; density?: number; revertSec?: number }) =>
    callRpc<WmApplyResult>('display.applyTemp', params, 15000),
  displayConfirm: () =>
    callRpc<{ confirmed: boolean }>('display.confirm'),
  displayReset: () =>
    callRpc<DisplayMetrics>('display.reset'),
  extractApk: (packageName: string) =>
    callRpc<ApkExtractResult>('app.extractApk', { packageName }, 35000),
  forceStop: (packageName: string) =>
    callRpc<ForceStopResult>('app.forceStop', { packageName }, 15000),
  openAppDetails: (packageName: string) =>
    callRpc<{ opened: boolean; packageName: string }>('app.openDetails', { packageName }, 10000),
  appInspect: (packageName: string) =>
    callRpc<AppInspectResult>('app.inspect', { packageName }, 10000),
  trimCaches: () =>
    callRpc<TrimCachesResult>('app.trimCaches', undefined, 30000),
  scanJunk: () =>
    callRpc<JunkScanResult>('junk.scan', undefined, 35000),
  cleanJunk: (paths: string[]) =>
    callRpc<JunkCleanResult>('junk.clean', { paths }, 45000),
  auditPrivacy: () =>
    callRpc<PrivacyAuditResult>('privacy.audit', undefined, 25000),
  getAutopilot: () => callRpc<AutopilotState>('autopilot.get', undefined, 15000),
  saveAutopilotProfile: (profile: { id?: string; name: string; operations: ProfileOperation[] }) =>
    callRpc<AutopilotState>('autopilot.saveProfile', { profile }, 20000),
  deleteAutopilotProfile: (id: string) =>
    callRpc<AutopilotState>('autopilot.deleteProfile', { id }, 15000),
  saveAutopilotRule: (rule: {
    id?: string;
    name: string;
    enabled: boolean;
    trigger: AutopilotTrigger;
    action: AutopilotAction;
  }) => callRpc<AutopilotState>('autopilot.saveRule', { rule }, 15000),
  deleteAutopilotRule: (id: string) =>
    callRpc<AutopilotState>('autopilot.deleteRule', { id }, 15000),
  setAutopilotTile: (slot: 1 | 2 | 3, profileId: string | null, scriptId: string | null = null) =>
    callRpc<AutopilotState>('autopilot.setTile', { slot, profileId, scriptId }, 15000),
  // Skrip disimpan di HP ini: dibaca tanpa `target` walau sedang mengatur HP lain.
  getScripts: () => getKodokTransport().call<AutopilotState>('autopilot.get', undefined, 15000),
  saveScript: (script: { id?: string; name: string; body: string }) =>
    callRpc<AutopilotState>('autopilot.saveScript', { script }, 15000),
  deleteScript: (id: string) => callRpc<AutopilotState>('autopilot.deleteScript', { id }, 15000),
  setAutopilotConfig: (config: Partial<AutopilotConfig>) =>
    callRpc<AutopilotState>('autopilot.setConfig', config, 15000),
  runAutopilotRule: (ruleId: string) =>
    // Skrip boleh jalan 2 menit, di luar waktu menyambung ADB.
    callRpc<{ ok: boolean; message: string }>('autopilot.runNow', { ruleId }, 150000),
  grantSecureSettings: () =>
    callRpc<{ granted: boolean; message: string }>('system.grantSecureSettings', undefined, 30000),
  pickInstallFiles: () => callRpc<{ started: true }>('installer.pickFiles', undefined, 15000),
  listInstallItems: () => callRpc<InstallerListResult>('installer.list', undefined, 15000),
  removeInstallItem: (stageId: string) =>
    callRpc<InstallerListResult>('installer.remove', { stageId }, 15000),
  installStagedItems: (params: { stageIds: string[]; grantAll: boolean; allowDowngrade: boolean }) =>
    callRpc<{ jobId: string }>('installer.install', params, 30000),
  getFirewallStatus: () => callRpc<FirewallStatusResult>('firewall.status', undefined, 20000),
  getDozeStatus: () => callRpc<DozeStatusResult>('doze.status', undefined, 20000),
  getDozeAppState: (packageName: string) =>
    callRpc<DozeAppStateResult>('doze.appState', { packageName }, 15000),
  // Mode HP Lain: memasangkan & menyambung HP lain. Selalu lokal (tanpa param target).
  targetList: () => callRpc<TargetListResult>('target.list', undefined, 10000),
  targetDiscover: (timeoutMs = 4000) =>
    callRpc<TargetDiscoverResult>('target.discover', { timeoutMs }, 12000),
  targetPair: (params: TargetPairParams) =>
    callRpc<TargetPairResult>('target.pair', params, 30000),
  targetConnect: (params: TargetConnectParams) =>
    callRpc<TargetConnectResult>('target.connect', params, 15000),
  targetReconnect: (serial: string) =>
    callRpc<TargetConnectResult>('target.reconnect', { serial }, 20000),
  targetDisconnect: () => callRpc<{ disconnected: boolean }>('target.disconnect', undefined, 10000),
  targetForget: (serial: string) =>
    callRpc<TargetListResult>('target.forget', { serial }, 10000),
  aksesStatus: () => callRpc<AksesStatusResult>('akses.status', undefined, 15000),
  aksesSetEnabled: (enabled: boolean) => callRpc<AksesStatusResult>('akses.setEnabled', { enabled }, 30000),
  aksesSetAllowed: (uid: number, allowed: boolean) =>
    callRpc<AksesStatusResult>('akses.setAllowed', { uid, allowed }, 15000),
  aksesRevokeAll: () => callRpc<AksesStatusResult>('akses.revokeAll', undefined, 15000),
  aksesEnableUsbDebugging: () => callRpc<AksesStatusResult>('akses.enableUsbDebugging', undefined, 15000),
  // Terminal: sengaja tidak masuk REMOTE_GUARDED_METHODS (tanpa konfirmasi per perintah).
  terminalOpen: (cols: number) => callRpc<TerminalOpenResult>('terminal.open', { cols }),
  terminalWrite: (sessionId: string, data: string) =>
    callRpc<{ written: boolean }>('terminal.write', { sessionId, data }),
  terminalInterrupt: (sessionId: string) =>
    callRpc<{ interrupted: boolean }>('terminal.interrupt', { sessionId }),
  terminalClose: (sessionId: string) => callRpc<{ closed: boolean }>('terminal.close', { sessionId }),
  terminalComplete: (sessionId: string, word: string, cwd: string, command: boolean) =>
    callRpc<TerminalCompleteResult>('terminal.complete', { sessionId, word, cwd, command }, 15000),
  terminalSaveOutput: (text: string) =>
    callRpc<TerminalSaveResult>('terminal.saveOutput', { text }, 15000),
};
