import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation } from 'framer-motion';
import * as m from 'framer-motion/m';
import {
  Activity,
  ChevronRight,
  History,
  Link2,
  Moon,
  ShieldCheck,
  Sliders,
  SquareTerminal,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import type {
  AdbConnectionState,
  AppPackageInfo,
  BridgeStatusResult,
  DeviceInventoryResult,
  DiagnosticsMetricsResult,
  FirewallStatusResult,
  InstallItemResult,
  InstallStagedItem,
  InstallerDoneEvent,
  InstallerListResult,
  InstallerProgressEvent,
  InstallerStagedEvent,
  ProfileApplyParams,
  RemoteTargetInfo,
  SnapshotSummary,
} from '@shared/rpc';
import {
  KodokApi,
  getKodokTransport,
  getRpcTarget,
  isSilentRpcError,
  setRemoteActionGuard,
  setRpcTarget,
} from '../bridge/transport';
import ikonKakas from '../assets/kakas-icon.png';
import { ConnectionTab } from '../components/ConnectionTab';
import { ControlTab } from '../components/ControlTab';
import { TerminalTab } from '../components/TerminalTab';
import { formatProfileApplyFeedback } from '../logic/profileFeedback';
import { DumbphoneTab } from '../components/DumbphoneTab';
import { OptimizerTab } from '../components/OptimizerTab';
import { DiagnosticsTab } from '../components/DiagnosticsTab';
import { ToolsTab } from '../components/ToolsTab';
import { InstallerSheet, type InstallRunState } from '../components/InstallerSheet';
import { RemoteConfirmSheet, RemoteTargetBanner } from '../components/RemoteTargetUi';
import { SnapshotsTab } from '../components/SnapshotsTab';
import { DmBadge, DmButton, DmCard, cn } from '../components/ui/Primitives';
import { AdBlockTab } from '../components/AdBlockTab';
import { AppDetailSheet } from '../components/AppDetailSheet';
import { PopupDonasi } from '../components/PopupDonasi';
import { pantauPerintah } from '../logic/donasi';
import { type BloatwareCatalogItem, buildDebloatOperations } from '../logic/optimizer';
import { type DozeMode, DOZE_MODE_LABELS, dozeModeFromState, dozeModeOps } from '../logic/autopilot';
import { compareVersions, fetchLatest, YANG_BARU_URL, type LatestRelease } from '../logic/updateCheck';
import { setTelemetryContext, setTelemetryEnabled, catatPakai, trackEvent } from '../logic/telemetry';
import { shouldAutoOpenInstaller } from '../logic/installer';
import { describeRemoteAction, mergeTargetEvent, targetDisplayName } from '../logic/target';
import { t } from '../logic/bahasa';

const UPDATE_DISMISS_KEY = 'kodok_pro_update_dismissed';

function readDismissedVersion(): string | null {
  try {
    return localStorage.getItem(UPDATE_DISMISS_KEY);
  } catch {
    return null;
  }
}

type TabId =
  | 'connection'
  | 'adblock'
  | 'dumbphone'
  | 'optimizer'
  | 'control'
  | 'terminal'
  | 'diagnostics'
  | 'tools'
  | 'snapshots';

const BASE_TABS: Array<{ id: TabId; label: string; shortLabel: string; icon: typeof Link2 }> = [
  { id: 'connection', label: t('Koneksi', 'Connection'), shortLabel: t('Koneksi', 'Connect'), icon: Link2 },
  { id: 'adblock', label: t('Anti-Iklan', 'Ad blocker'), shortLabel: t('Iklan', 'Ads'), icon: ShieldCheck },
  { id: 'dumbphone', label: 'Dumbphone', shortLabel: t('Fokus', 'Focus'), icon: Moon },
  { id: 'optimizer', label: 'Optimizer', shortLabel: 'Optim', icon: Sliders },
  { id: 'control', label: t('Kontrol', 'Control'), shortLabel: t('Kontrol', 'Control'), icon: Zap },
  { id: 'terminal', label: 'Terminal', shortLabel: 'Terminal', icon: SquareTerminal },
  { id: 'diagnostics', label: t('Diagnostik', 'Diagnostics'), shortLabel: 'Stats', icon: Activity },
  { id: 'tools', label: 'Tools', shortLabel: 'Tools', icon: Wrench },
  { id: 'snapshots', label: 'Snapshot', shortLabel: 'Snap', icon: History },
];

const CONN_LABELS: Record<AdbConnectionState, string> = {
  connected: t('Terhubung', 'Connected'),
  discovering: t('Mencari', 'Searching'),
  pairing: 'Pairing',
  disconnected: t('Terputus', 'Disconnected'),
};

interface AppMainProps {
  /** Mode HP Lain: HP lain yang dikendalikan (null = HP ini). */
  target: RemoteTargetInfo | null;
  /** Pesan sukses awal (mis. "Tersambung ke ...") karena AppMain dibuat ulang tiap ganti target. */
  notice: string | null;
  onSwitchTarget: (info: RemoteTargetInfo) => void;
  onTargetUpdate: (info: RemoteTargetInfo) => void;
  onBackToLocal: () => void;
  /** Popup donasi sudah ditutup pada pembukaan aplikasi ini. */
  donasiSelesai: boolean;
  onDonasiSelesai: () => void;
}

function AppMain({
  target,
  notice,
  onSwitchTarget,
  onTargetUpdate,
  onBackToLocal,
  donasiSelesai,
  onDonasiSelesai,
}: AppMainProps) {
  const isRemote = target !== null;
  const [tab, setTab] = useState<TabId>('connection');
  const [debloatIklan, setDebloatIklan] = useState(false);
  const [status, setStatus] = useState<BridgeStatusResult | null>(null);
  const [inventory, setInventory] = useState<DeviceInventoryResult | null>(null);
  const [metrics, setMetrics] = useState<DiagnosticsMetricsResult | null>(null);
  const [baseline, setBaseline] = useState<DiagnosticsMetricsResult | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotSummary[]>([]);
  const [loadingInventory, setLoadingInventory] = useState(false);
  const [loadingDiag, setLoadingDiag] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [detailTarget, setDetailTarget] = useState<{
    app: AppPackageInfo;
    meta?: BloatwareCatalogItem;
  } | null>(null);
  const [updateInfo, setUpdateInfo] = useState<{
    latest: string;
    installed: string;
    url: string | null;
  } | null>(null);
  const [detailExtras, setDetailExtras] = useState<{
    fw: FirewallStatusResult | null;
    dozeMode: DozeMode | null;
  } | null>(null);
  const [detailExtrasBusy, setDetailExtrasBusy] = useState(false);
  const detailReqIdRef = useRef(0);
  const updateCheckedRef = useRef(false);
  const firstStatusRef = useRef(false);
  const pairTrackedRef = useRef(false);
  // Installer APK
  const [installItems, setInstallItems] = useState<InstallStagedItem[]>([]);
  const [installAllowed, setInstallAllowed] = useState<boolean | null>(null);
  const [installBusy, setInstallBusy] = useState(false);
  const [installSheetOpen, setInstallSheetOpen] = useState(false);
  const [installRun, setInstallRun] = useState<InstallRunState | null>(null);
  const installItemsRef = useRef<InstallStagedItem[]>([]);
  const [toast, setToast] = useState<{ id: number; kind: 'ok' | 'err'; text: string } | null>(
    notice ? { id: 1, kind: 'ok', text: notice } : null,
  );
  const toastSeqRef = useRef(1);
  const [latestPro, setLatestPro] = useState<LatestRelease | null>(null);

  const transport = getKodokTransport();

  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const refreshQueuedRef = useRef(false);

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ id: ++toastSeqRef.current, kind, text });
  }, []);

  useEffect(() => {
    if (!toast || toast.kind !== 'ok') return;
    const id = toast.id;
    const timer = window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Pesan gagal bertahan sampai pencetan berikutnya, supaya nggak menutupi tab atau lembar lain.
  // Pakai capture: pencetan yang memunculkan pesannya nggak ikut menutupnya.
  useEffect(() => {
    if (toast?.kind !== 'err') return;
    const tutup = (e: MouseEvent) => {
      if ((e.target as Element).closest('[role="alert"]')) return;
      setToast((prev) => (prev?.id === toast.id ? null : prev));
    };
    document.addEventListener('click', tutup, true);
    return () => document.removeEventListener('click', tutup, true);
  }, [toast]);

  const applyInstallerList = useCallback((res: InstallerListResult) => {
    installItemsRef.current = res.items;
    setInstallItems(res.items);
    setInstallAllowed(res.adbInstallAllowed);
    setInstallBusy(res.busy);
  }, []);

  const refreshAll = useCallback(async () => {
    if (refreshInFlightRef.current) {
      refreshQueuedRef.current = true;
      return refreshInFlightRef.current;
    }

    const activeTransport = getKodokTransport();
    const run = (async () => {
      const nextStatus = await KodokApi.status();
      setStatus(nextStatus);

      if (!firstStatusRef.current) {
        firstStatusRef.current = true;
        const isPreview = activeTransport.kind === 'preview';
        setTelemetryEnabled(!isPreview);
        setTelemetryContext({
          brand: nextStatus.device.brand ?? 'unknown',
          android: nextStatus.device.release,
          appVersion: nextStatus.appVersion,
        });
        if (!isRemote) void catatPakai('kakas');
      }
      if (!isRemote && nextStatus.state === 'connected' && !pairTrackedRef.current) {
        pairTrackedRef.current = true;
        trackEvent('pair_ok');
      }

      try {
        const snapList = await KodokApi.listSnapshots();
        setSnapshots(snapList.snapshots);
      } catch {
        // Non-fatal if snapshot list fails transiently
      }

      if (nextStatus.state === 'connected' || activeTransport.kind === 'preview') {
        setLoadingInventory(true);
        try {
          const inv = await KodokApi.inventory();
          setInventory(inv);
          if (!isRemote && inv.packages.length > 0) trackEvent('scan_ok');
        } catch (err) {
          showToast('err', err instanceof Error ? err.message : String(err));
        } finally {
          setLoadingInventory(false);
        }

        setLoadingDiag(true);
        try {
          const diag = await KodokApi.diagnostics();
          setMetrics(diag);
        } catch (err) {
          showToast('err', err instanceof Error ? err.message : String(err));
        } finally {
          setLoadingDiag(false);
        }
      }
    })().finally(() => {
      refreshInFlightRef.current = null;
      if (refreshQueuedRef.current) {
        refreshQueuedRef.current = false;
        void refreshAll().catch(() => {});
      }
    });

    refreshInFlightRef.current = run;
    return run;
  }, [showToast]);

  const refreshDiagnostics = useCallback(async () => {
    setLoadingDiag(true);
    try {
      const diag = await KodokApi.diagnostics();
      setMetrics(diag);
    } catch (e) {
      showToast('err', e instanceof Error ? e.message : String(e));
    } finally {
      setLoadingDiag(false);
    }
  }, [showToast]);

  const captureBaseline = useCallback(async () => {
    try {
      const diag = await KodokApi.diagnostics();
      setBaseline(diag);
    } catch {
      // Non-fatal if diagnostics fail right before apply
    }
  }, []);

  const executeProfile = useCallback(
    async (params: ProfileApplyParams, _summary: string) => {
      if (params.operations.length === 0) {
        showToast('err', t('Pilih minimal satu item dulu.', 'Pick at least one item first.'));
        return;
      }

      setBusyAction(true);
      try {
        const res = await KodokApi.applyProfile(params);
        if (res.appliedCount > 0) trackEvent('exec_ok');
        await refreshAll();
        setProgressText(null);
        const fb = formatProfileApplyFeedback(params.profileName, res);
        showToast(fb.kind, fb.text);
      } catch (err) {
        if (!isSilentRpcError(err)) {
          showToast('err', err instanceof Error ? err.message : String(err));
        }
      } finally {
        setBusyAction(false);
        setProgressText(null);
      }
    },
    [refreshAll, showToast],
  );

  // Cek update: sekali per sesi app, hanya di native/preview (bukan landing).
  const installedVersion = status?.appVersion;
  const transportKind = transport.kind;
  useEffect(() => {
    if (updateCheckedRef.current || !installedVersion || isRemote) return;
    if (transportKind !== 'native' && transportKind !== 'preview') return;
    updateCheckedRef.current = true;
    void fetchLatest().then((latest) => {
      if (!latest) return;
      setLatestPro(latest);
      if (
        compareVersions(latest.version, installedVersion) > 0 &&
        readDismissedVersion() !== latest.version
      ) {
        setUpdateInfo({
          latest: latest.version,
          installed: installedVersion,
          url: latest.arm64Url ?? latest.universalUrl,
        });
      }
    });
  }, [installedVersion, transportKind, isRemote]);

  useEffect(() => {
    void refreshAll().catch((e) =>
      showToast('err', e instanceof Error ? e.message : String(e)),
    );

    // Installer APK: daftar file yang sudah di-stage (mis. dari "Buka dengan Kakas" saat app belum jalan).
    void KodokApi.listInstallItems()
      .then((res) => {
        applyInstallerList(res);
        if (res.errors?.length) showToast('err', res.errors.join('\n'));
        if (shouldAutoOpenInstaller(res.items, window.localStorage)) setInstallSheetOpen(true);
      })
      .catch(() => {});

    const unsub = getKodokTransport().subscribe((evt) => {
      if (evt.event === 'installer.staged') {
        const p = evt.params as InstallerStagedEvent;
        installItemsRef.current = p.items;
        setInstallItems(p.items);
        setInstallRun((prev) => (prev && prev.results === null ? prev : null));
        if (p.items.length > 0) setInstallSheetOpen(true);
        if (p.errors?.length) showToast('err', p.errors.join('\n'));
      } else if (evt.event === 'installer.progress') {
        const p = evt.params as InstallerProgressEvent;
        setInstallBusy(true);
        setInstallRun((prev) =>
          prev && prev.results === null
            ? { ...prev, progress: { ...prev.progress, [p.stageId]: p } }
            : prev,
        );
      } else if (evt.event === 'installer.done') {
        const p = evt.params as InstallerDoneEvent;
        const results: InstallItemResult[] = p.results ?? [];
        setInstallBusy(false);
        setInstallRun((prev) => ({
          items: prev?.items ?? installItemsRef.current,
          progress: prev?.progress ?? {},
          results,
        }));
        setInstallSheetOpen(true);
        const okCount = results.filter((r) => r.ok).length;
        const failCount = results.length - okCount;
        showToast(
          failCount === 0 ? 'ok' : 'err',
          failCount === 0
            ? t(`${okCount} app terpasang.`, `${okCount} ${okCount === 1 ? 'app' : 'apps'} installed.`)
            : t(`${okCount} app terpasang, ${failCount} gagal.`, `${okCount} ${okCount === 1 ? 'app' : 'apps'} installed, ${failCount} failed.`),
        );
        void KodokApi.listInstallItems()
          .then(applyInstallerList)
          .catch(() => {});
        void refreshAll().catch(() => {});
      } else if (evt.event === 'adb.stateChanged') {
        if (!isRemote) {
          void refreshAll().catch(() => {});
        }
      } else if (evt.event === 'command.progress') {
        const p = evt.params as { current?: number; total?: number; label?: string };
        if (p.current && p.total) {
          setProgressText(t(`Menjalankan ${p.current}/${p.total}: ${p.label ?? ''}`, `Running ${p.current}/${p.total}: ${p.label ?? ''}`));
        }
      } else if (evt.event === 'snapshot.changed') {
        const p = evt.params as { target?: string } | undefined;
        const expectedTarget = target?.id ?? 'local';
        if (!p?.target || p.target === expectedTarget) {
          setProgressText(null);
          void refreshAll().catch(() => {});
        }
      }
    });

    return unsub;
  }, [isRemote, target?.id, refreshAll, showToast, applyInstallerList]);

  const effectiveStatus = useMemo(
    () =>
      status && isRemote && target?.state !== 'connected'
        ? { ...status, state: 'disconnected' as const }
        : status,
    [status, isRemote, target?.state],
  );

  // Firewall + mode baterai untuk sheet detail app. Gagal (ADB putus) = kontrol tidak tampil.
  const detailPkg = detailTarget?.app.packageName ?? null;
  const connectedForDetail = effectiveStatus?.state === 'connected' || (!isRemote && transportKind === 'preview');
  const loadDetailExtras = useCallback(async (pkg: string) => {
    const reqId = ++detailReqIdRef.current;
    const [f, d] = await Promise.allSettled([KodokApi.getFirewallStatus(), KodokApi.getDozeAppState(pkg)]);
    if (detailReqIdRef.current !== reqId) return;
    setDetailExtras({
      fw: f.status === 'fulfilled' ? f.value : null,
      dozeMode: d.status === 'fulfilled' ? dozeModeFromState(d.value) : null,
    });
  }, []);

  useEffect(() => {
    // Firewall & Doze khusus HP ini: tidak diambil saat mengendalikan HP lain.
    if (!detailPkg || !connectedForDetail || isRemote) {
      setDetailExtras(null);
      return;
    }
    setDetailExtras(null);
    void loadDetailExtras(detailPkg);
  }, [detailPkg, connectedForDetail, isRemote, loadDetailExtras]);

  const handlePickInstallFiles = useCallback(() => {
    KodokApi.pickInstallFiles().catch((err) => {
      showToast('err', err instanceof Error ? err.message : String(err));
    });
  }, [showToast]);

  const handleRemoveInstallItem = useCallback(
    (stageId: string) => {
      KodokApi.removeInstallItem(stageId)
        .then(applyInstallerList)
        .catch((err) => showToast('err', err instanceof Error ? err.message : String(err)));
    },
    [applyInstallerList, showToast],
  );

  const handleInstallStaged = useCallback(
    async (opts: { grantAll: boolean; allowDowngrade: boolean }) => {
      const items = installItemsRef.current;
      if (items.length === 0) return;
      setInstallRun({ items, progress: {}, results: null });
      setInstallBusy(true);
      try {
        await KodokApi.installStagedItems({
          stageIds: items.map((i) => i.stageId),
          grantAll: opts.grantAll,
          allowDowngrade: opts.allowDowngrade,
        });
      } catch (err) {
        setInstallRun(null);
        setInstallBusy(false);
        // Cancel tidak perlu toast.
        if (!isSilentRpcError(err)) {
          showToast('err', err instanceof Error ? err.message : String(err));
        }
      }
    },
    [showToast],
  );

  const tabScrollRef = useRef<HTMLDivElement>(null);
  const [tabsOverflowRight, setTabsOverflowRight] = useState(false);
  // Kontrol (Autopilot/Firewall/Doze) khusus HP ini: disembunyikan saat mengendalikan HP lain.
  const tabs = isRemote ? BASE_TABS.filter((t) => t.id !== 'control') : BASE_TABS;
  const tabCount = tabs.length;

  const updateTabOverflow = useCallback(() => {
    const el = tabScrollRef.current;
    if (!el) return;
    setTabsOverflowRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    updateTabOverflow();
    window.addEventListener('resize', updateTabOverflow);
    return () => window.removeEventListener('resize', updateTabOverflow);
  }, [tabCount, updateTabOverflow]);

  useEffect(() => {
    window.scrollTo(0, 0);
    tabScrollRef.current
      ?.querySelector<HTMLElement>('[aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [tab]);

  const openAppDetail = (app: AppPackageInfo, meta?: BloatwareCatalogItem) =>
    setDetailTarget({ app, meta });

  const handleSingleAppAction = (pkg: string, action: 'uninstall' | 'freeze' | 'restore') => {
    const ops = buildDebloatOperations([pkg], action, inventory?.packages);
    const label =
      action === 'uninstall'
        ? `Uninstall ${pkg}`
        : action === 'freeze'
          ? t(`Bekukan ${pkg}`, `Freeze ${pkg}`)
          : t(`Pulihkan ${pkg}`, `Restore ${pkg}`);
    void executeProfile(
      {
        profileId: `single_${action}`,
        profileName: label,
        operations: ops,
      },
      label,
    );
  };

  const runDetailAction = async (params: ProfileApplyParams, pkg: string) => {
    const startTarget = getRpcTarget();
    setDetailExtrasBusy(true);
    try {
      await executeProfile(params, params.profileName);
      if (getRpcTarget() !== startTarget) return;
      await loadDetailExtras(pkg);
    } finally {
      setDetailExtrasBusy(false);
    }
  };

  const isConnected = effectiveStatus?.state === 'connected';
  const connWarn = effectiveStatus?.state === 'pairing' || effectiveStatus?.state === 'discovering';

  return (
    <div className="dm-dot-canvas min-h-screen text-ink">
      {transport.kind === 'preview' && (
        <div className="border-b border-warn/60 bg-warn-tint px-4 py-2 text-center text-xs font-bold text-warn-ink">
          {t('Mode pratinjau. Buka lewat aplikasi Kakas di HP.', 'Preview mode. Open it in the Kakas app on your phone.')}
        </div>
      )}

      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-line bg-canvas/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={ikonKakas}
              alt="Kakas"
              className="h-9 w-9 shrink-0 rounded-xl border border-line object-cover"
            />
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <h1 className="font-dot shrink-0 text-base text-ink">Kakas</h1>
                {status?.appVersion && (
                  <span className="font-mono-tech rounded-full border border-line bg-well px-1.5 py-0.5 text-[10px] font-bold text-muted">
                    {status.appVersion.startsWith('v') ? status.appVersion : `v${status.appVersion}`}
                  </span>
                )}
              </div>
              <p className="truncate text-[11px] text-muted">
                {status?.device.model && status.device.brand !== 'Preview Browser'
                  ? `${status.device.brand} ${status.device.model}`
                  : t('Kontrol ADB di HP', 'ADB control on your phone')}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <DmBadge tone={isConnected ? 'ok' : connWarn ? 'amber' : 'neutral'}>
              <span
                className={cn(
                  'h-2 w-2 rounded-full',
                  isConnected
                    ? 'bg-ok'
                    : connWarn
                      ? 'bg-warn'
                      : status?.lastError
                        ? 'bg-danger'
                        : 'bg-muted',
                )}
              />
              <span>{effectiveStatus ? CONN_LABELS[effectiveStatus.state] : t('Memuat', 'Loading')}</span>
            </DmBadge>
          </div>
        </div>
        {target && (
          <RemoteTargetBanner
            target={target}
            onTargetUpdate={onTargetUpdate}
            onBackToLocal={onBackToLocal}
            onError={(m) => showToast('err', m)}
          />
        )}
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-28 pt-4">
        {updateInfo && (
          <DmCard tone="lime" className="mb-4 flex flex-wrap items-center justify-between gap-2 p-3">
            <span className="text-xs leading-relaxed text-brand-ink">{t(<>
              Ada versi baru Kakas v{updateInfo.latest} (terpasang v{updateInfo.installed}).{' '}
              <a href={YANG_BARU_URL} target="_blank" rel="noopener noreferrer" className="font-bold underline">
                Lihat yang baru
              </a>
            </>, <>Kakas v{updateInfo.latest} is out (you have v{updateInfo.installed}).{' '}
              <a href={YANG_BARU_URL} target="_blank" rel="noopener noreferrer" className="font-bold underline">
                See what’s new
              </a></>)}</span>
            <div className="flex items-center gap-1.5">
              {updateInfo.url && (
                <a
                  href={updateInfo.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center rounded-xl border border-brand bg-brand px-3 py-1.5 text-xs font-bold text-on-brand transition hover:border-brand-hover hover:bg-brand-hover"
                >
                  {t('Unduh', 'Download')}
                </a>
              )}
              <DmButton
                size="sm"
                variant="ghost"
                onClick={() => {
                  try {
                    localStorage.setItem(UPDATE_DISMISS_KEY, updateInfo.latest);
                  } catch {
                    // abaikan
                  }
                  setUpdateInfo(null);
                }}
              >
                {t('Nanti', 'Not now')}
              </DmButton>
            </div>
          </DmCard>
        )}

        <AnimatePresence mode="wait">
          <m.div
            key={tab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}
          >
            {tab === 'connection' && (
              <ConnectionTab
                status={effectiveStatus}
                busy={loadingInventory}
                latestRelease={latestPro}
                onRefresh={refreshAll}
                onActionSuccess={(m) => showToast('ok', m)}
                onActionError={(m) => showToast('err', m)}
                target={target}
                onSwitchTarget={onSwitchTarget}
                onBackToLocal={onBackToLocal}
              />
            )}

            {tab === 'adblock' && (
              <AdBlockTab
                status={effectiveStatus}
                inventory={inventory}
                busy={busyAction}
                progressText={progressText}
                onGoToConnection={() => setTab('connection')}
                onExecuteGatedProfile={executeProfile}
                onPilihSatuSatu={() => {
                  setDebloatIklan(true);
                  setTab('optimizer');
                }}
              />
            )}

            {tab === 'dumbphone' && (
              <DumbphoneTab
                status={effectiveStatus}
                inventory={inventory}
                loadingInventory={loadingInventory}
                progressText={progressText}
                onCaptureBaseline={captureBaseline}
                onAppliedOrRolledBack={async () => {
                  setProgressText(null);
                  await refreshAll();
                }}
                onActionSuccess={(m) => showToast('ok', m)}
                onActionError={(m) => showToast('err', m)}
              />
            )}

            {tab === 'optimizer' && (
              <OptimizerTab
                status={effectiveStatus}
                inventory={inventory}
                progressText={progressText}
                onCaptureBaseline={captureBaseline}
                onApplied={async () => {
                  setProgressText(null);
                  await refreshAll();
                }}
                onActionSuccess={(m) => showToast('ok', m)}
                onActionError={(m) => showToast('err', m)}
                onInspectApp={openAppDetail}
                filterAwal={debloatIklan ? 'Iklan' : undefined}
              />
            )}

            {tab === 'control' && (
              <ControlTab
                status={effectiveStatus}
                inventory={inventory}
                busy={busyAction}
                refreshKey={`${effectiveStatus?.state ?? ''}|${effectiveStatus?.activeSnapshotId ?? ''}`}
                onGoToConnection={() => setTab('connection')}
                onInspectApp={openAppDetail}
                onExecuteProfile={executeProfile}
                onActionSuccess={(m) => showToast('ok', m)}
                onActionError={(m) => showToast('err', m)}
              />
            )}

            {tab === 'terminal' && (
              <TerminalTab
                status={effectiveStatus}
                inventory={inventory}
                onMuatAplikasi={refreshAll}
                onGoToConnection={() => setTab('connection')}
                onActionSuccess={(m) => showToast('ok', m)}
                onActionError={(m) => showToast('err', m)}
              />
            )}

            {tab === 'diagnostics' && (
              <DiagnosticsTab
                metrics={metrics}
                baseline={baseline}
                packages={inventory?.packages ?? []}
                loading={loadingDiag}
                onRefresh={refreshDiagnostics}
                onInspectApp={openAppDetail}
                onActionSuccess={(m) => showToast('ok', m)}
                onActionError={(m) => showToast('err', m)}
              />
            )}

            {tab === 'tools' && (
              <ToolsTab
                status={effectiveStatus}
                inventory={inventory}
                onApplied={refreshAll}
                onActionSuccess={(m) => showToast('ok', m)}
                onActionError={(m) => showToast('err', m)}
                onInspectApp={openAppDetail}
                onPickInstallFiles={handlePickInstallFiles}
              />
            )}

            {tab === 'snapshots' && (
              <SnapshotsTab
                snapshots={snapshots}
                onRefresh={refreshAll}
                onActionSuccess={(m) => showToast('ok', m)}
                onActionError={(m) => showToast('err', m)}
              />
            )}

          </m.div>
        </AnimatePresence>
      </main>

      {/* Navigasi bawah */}
      <nav
        aria-label={t('Navigasi Utama Kakas', 'Kakas main navigation')}
        className="fixed bottom-3 left-1/2 z-40 w-[calc(100%-16px)] max-w-3xl -translate-x-1/2 rounded-3xl border border-line bg-surface/95 p-1.5 shadow-[0_8px_28px_rgba(20,66,84,0.28)] backdrop-blur-md"
      >
        <div className="relative">
        <div
          ref={tabScrollRef}
          onScroll={updateTabOverflow}
          className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setDebloatIklan(false);
                  setTab(item.id);
                }}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex min-w-[48px] flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl px-1 py-2 text-[11px] font-bold transition',
                  active
                    ? 'bg-brand text-on-brand'
                    : 'text-muted hover:bg-sunken hover:text-ink',
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate text-[11px]">
                  <span className="sm:hidden">{item.shortLabel}</span>
                  <span className="hidden sm:inline">{item.label}</span>
                </span>
              </button>
            );
          })}
        </div>
        {tabsOverflowRight && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 flex w-8 items-center justify-end rounded-r-2xl bg-gradient-to-l from-surface to-transparent pr-0.5 text-muted"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </div>
        )}
        </div>
      </nav>

      <AnimatePresence>
        {toast && (
          <m.div
            key={toast.id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.16 }}
            className="pointer-events-none fixed bottom-[88px] left-1/2 z-[60] w-[calc(100%-24px)] max-w-3xl -translate-x-1/2"
          >
            <div
              role={toast.kind === 'err' ? 'alert' : 'status'}
              aria-live={toast.kind === 'err' ? 'assertive' : 'polite'}
              className={cn(
                'pointer-events-auto flex items-start justify-between gap-2 rounded-2xl border p-3 text-xs shadow-[0_10px_28px_rgba(20,36,46,0.22)]',
                toast.kind === 'ok'
                  ? 'border-ok/60 bg-ok-tint text-ok-ink'
                  : 'border-danger/60 bg-danger-tint text-danger-ink',
              )}
            >
              <span className="leading-relaxed">{toast.text}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                aria-label={t('Tutup notifikasi', 'Close notification')}
                className="shrink-0 rounded-full bg-surface/80 p-1 text-muted hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      <AppDetailSheet
        open={detailTarget !== null}
        app={detailTarget?.app ?? null}
        catalogMeta={detailTarget?.meta ?? null}
        busy={busyAction}
        onClose={() => setDetailTarget(null)}
        onSingleAction={handleSingleAppAction}
        firewall={
          detailTarget &&
          detailExtras?.fw &&
          (detailExtras.fw.backend === 'chain3' || detailExtras.fw.backend === 'netpolicy')
            ? {
                blocked: detailExtras.fw.blockedPackages.includes(detailTarget.app.packageName),
                label: detailExtras.fw.label,
                busy: detailExtrasBusy,
                onToggle: () => {
                  const app = detailTarget.app;
                  const blocked = !detailExtras.fw!.blockedPackages.includes(app.packageName);
                  void runDetailAction(
                    {
                      profileId: 'firewall',
                      profileName: `Firewall: ${app.label}`,
                      operations: [{ type: 'set_network_blocked', packageName: app.packageName, blocked }],
                    },
                    app.packageName,
                  );
                },
              }
            : undefined
        }
        doze={
          detailTarget && detailExtras?.dozeMode
            ? {
                mode: detailExtras.dozeMode,
                busy: detailExtrasBusy,
                onSetMode: (mode) => {
                  const app = detailTarget.app;
                  void runDetailAction(
                    {
                      profileId: 'doze',
                      profileName: t(`Baterai: ${app.label} (${DOZE_MODE_LABELS[mode]})`, `Battery: ${app.label} (${DOZE_MODE_LABELS[mode]})`),
                      operations: dozeModeOps(app.packageName, mode),
                    },
                    app.packageName,
                  );
                },
              }
            : undefined
        }
      />

      <InstallerSheet
        open={installSheetOpen}
        items={installItems}
        adbInstallAllowed={isRemote ? null : installAllowed}
        adbConnected={connectedForDetail}
        targetName={target ? targetDisplayName(target) : null}
        busy={installBusy}
        run={installRun}
        onClose={() => setInstallSheetOpen(false)}
        onPickMore={handlePickInstallFiles}
        onRemove={handleRemoveInstallItem}
        onInstall={(opts) => void handleInstallStaged(opts)}
        onUninstall={(pkg) => {
          setInstallSheetOpen(false);
          handleSingleAppAction(pkg, 'uninstall');
        }}
        onDismissResults={() => setInstallRun(null)}
      />

      {!isRemote && !donasiSelesai && (
        <PopupDonasi
          siap={
            status !== null &&
            status.state !== 'pairing' &&
            !busyAction &&
            !loadingInventory &&
            !loadingDiag &&
            !installBusy &&
            !installSheetOpen &&
            detailTarget === null
          }
          sembunyikan={status?.state === 'pairing' || installBusy || installSheetOpen}
          onSelesai={onDonasiSelesai}
        />
      )}
    </div>
  );
}

/**
 * Pembungkus Mode HP Lain: memegang target RPC aktif. AppMain dibuat ulang (key) tiap ganti target
 * supaya seluruh state dibuang dan diambil ulang dari HP yang benar. Target awal selalu HP ini.
 */
export function AppKakas() {
  const [targetId, setTargetId] = useState('local');
  const [target, setTarget] = useState<RemoteTargetInfo | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmSummary, setConfirmSummary] = useState<string | null>(null);
  const targetRef = useRef<RemoteTargetInfo | null>(null);
  const confirmResolveRef = useRef<((ok: boolean) => void) | null>(null);

  const [donasiSelesai, setDonasiSelesai] = useState(false);
  const selesaiDonasi = useCallback(() => setDonasiSelesai(true), []);
  // Sebelum AppMain dirender, supaya perintah pertamanya ikut terhitung.
  pantauPerintah(getKodokTransport());

  // Target RPC harus benar sebelum AppMain dirender (dan efek-efeknya jalan).
  setRpcTarget(targetId);

  const switchTarget = useCallback((info: RemoteTargetInfo) => {
    targetRef.current = info;
    setTarget(info);
    setTargetId(info.id);
    setNotice(t(`Tersambung ke ${targetDisplayName(info)}`, `Connected to ${targetDisplayName(info)}`));
    setEpoch((e) => e + 1);
  }, []);

  const backToLocal = useCallback(() => {
    targetRef.current = null;
    setTarget(null);
    setTargetId('local');
    setNotice(null);
    setEpoch((e) => e + 1);
  }, []);

  const updateTarget = useCallback((next: RemoteTargetInfo) => {
    const prev = targetRef.current;
    targetRef.current = next;
    setTarget(next);
    // Tersambung lagi setelah putus: muat ulang semua data dari HP lain.
    if (prev && prev.id === next.id && prev.state === 'disconnected' && next.state === 'connected') {
      setNotice(t(`Tersambung lagi ke ${targetDisplayName(next)}`, `Reconnected to ${targetDisplayName(next)}`));
      setEpoch((e) => e + 1);
    }
  }, []);

  useEffect(() => {
    if (targetId === 'local') return;
    return getKodokTransport().subscribe((evt) => {
      if (evt.event !== 'target.stateChanged') return;
      const prev = targetRef.current;
      if (!prev) return;
      const next = mergeTargetEvent(prev, evt.params);
      if (next) updateTarget(next);
    });
  }, [targetId, updateTarget]);

  const resolveConfirm = useCallback((ok: boolean) => {
    confirmResolveRef.current?.(ok);
    confirmResolveRef.current = null;
    setConfirmSummary(null);
  }, []);

  // Konfirmasi bernama HP lain sebelum aksi yang mengubahnya (hanya dipanggil saat target bukan lokal).
  useEffect(() => {
    setRemoteActionGuard(
      (method, params) =>
        new Promise<boolean>((resolve) => {
          confirmResolveRef.current?.(false);
          confirmResolveRef.current = resolve;
          setConfirmSummary(describeRemoteAction(method, params));
        }),
    );
    return () => {
      setRemoteActionGuard(null);
      confirmResolveRef.current?.(false);
      confirmResolveRef.current = null;
    };
  }, []);

  // Ganti target saat ada konfirmasi menggantung: batalkan.
  useEffect(() => {
    resolveConfirm(false);
  }, [targetId, epoch, resolveConfirm]);

  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation} strict>
        <AppMain
          key={`${targetId}:${epoch}`}
          target={target}
          notice={notice}
          onSwitchTarget={switchTarget}
          onTargetUpdate={updateTarget}
          onBackToLocal={backToLocal}
          donasiSelesai={donasiSelesai}
          onDonasiSelesai={selesaiDonasi}
        />
        <RemoteConfirmSheet target={target} summary={confirmSummary} onResolve={resolveConfirm} />
      </LazyMotion>
    </MotionConfig>
  );
}

export default AppKakas;
