import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BatteryCharging,
  Clock,
  ExternalLink,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  WifiOff,
  Zap,
} from 'lucide-react';
import type {
  AppPackageInfo,
  AutopilotAction,
  AutopilotRule,
  AutopilotState,
  AutopilotTrigger,
  BridgeStatusResult,
  DeviceInventoryResult,
  DozeStatusResult,
  FirewallStatusResult,
  ProfileApplyParams,
} from '@shared/rpc';
import { KodokApi, getKodokTransport, getRpcTarget } from '../bridge/transport';
import { AppIcon } from './AppIcon';
import {
  DAY_LABELS,
  NAMA_TEMPLATE,
  PROFILE_TEMPLATES,
  type ProfileTemplateId,
  buildProfileTemplate,
  describeAction,
  describeRelativeTime,
  describeTrigger,
  mergeTemplates,
} from '../logic/autopilot';
import { AksesAplikasi } from './AksesAplikasi';
import { DmBadge, DmButton, DmCard, DmSectionHeader, cn } from './ui/Primitives';
import { Switch } from './ui/Switch';
import { LOKAL, t } from '../logic/bahasa';

const KODOK_PRO_PACKAGE = 'id.kodok.bridge';
const MAX_NAME = 40;
const MAX_OPS = 300;
const MAX_APP_ROWS = 80;

interface ControlTabProps {
  status: BridgeStatusResult | null;
  inventory: DeviceInventoryResult | null;
  busy: boolean;
  /** Berubah setiap ada perubahan snapshot/koneksi, memicu muat ulang status firewall & Doze. */
  refreshKey: string;
  onGoToConnection: () => void;
  onInspectApp: (app: AppPackageInfo) => void;
  onExecuteProfile: (params: ProfileApplyParams, summary: string) => Promise<void>;
  onActionSuccess: (msg: string) => void;
  onActionError: (msg: string) => void;
}

const INPUT_CLS =
  'w-full rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink';

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export const ControlTab: React.FC<ControlTabProps> = ({
  status,
  inventory,
  busy,
  refreshKey,
  onGoToConnection,
  onInspectApp,
  onExecuteProfile,
  onActionSuccess,
  onActionError,
}) => {
  const isPreview = getKodokTransport().kind === 'preview';
  const connected = status?.state === 'connected';
  const adbReady = isPreview || connected;

  const [ap, setAp] = useState<AutopilotState | null>(null);
  const [apError, setApError] = useState<string | null>(null);
  const [fw, setFw] = useState<FirewallStatusResult | null>(null);
  const [doze, setDoze] = useState<DozeStatusResult | null>(null);
  const [working, setWorking] = useState(false);

  // form profil
  const [profName, setProfName] = useState('');
  const [profTemplates, setProfTemplates] = useState<Set<ProfileTemplateId>>(new Set());

  // form aturan
  const [ruleName, setRuleName] = useState('');
  const [trigType, setTrigType] = useState<AutopilotTrigger['type']>('time');
  const [timeValue, setTimeValue] = useState('22:00');
  const [days, setDays] = useState<Set<number>>(new Set());
  const [percent, setPercent] = useState('20');
  const [chargeState, setChargeState] = useState<'start' | 'stop'>('start');
  const [actionType, setActionType] = useState<AutopilotAction['type']>('apply_profile');
  const [actionProfileId, setActionProfileId] = useState('');
  const [actionScriptId, setActionScriptId] = useState('');

  // firewall
  const [appSearch, setAppSearch] = useState('');
  const [fwBusyPkg, setFwBusyPkg] = useState<string | null>(null);

  const loadAutopilot = useCallback(async () => {
    try {
      setAp(await KodokApi.getAutopilot());
      setApError(null);
    } catch (e) {
      setApError(errText(e));
    }
  }, []);

  const loadFirewallDoze = useCallback(async () => {
    const [f, d] = await Promise.allSettled([KodokApi.getFirewallStatus(), KodokApi.getDozeStatus()]);
    setFw(f.status === 'fulfilled' ? f.value : null);
    setDoze(d.status === 'fulfilled' ? d.value : null);
  }, []);

  useEffect(() => {
    void loadAutopilot();
    // Jadwal bisa jalan saat Kakas di latar belakang.
    const saatTampil = () => {
      if (document.visibilityState === 'visible') void loadAutopilot();
    };
    document.addEventListener('visibilitychange', saatTampil);
    return () => document.removeEventListener('visibilitychange', saatTampil);
  }, [loadAutopilot]);

  useEffect(() => {
    void loadFirewallDoze();
  }, [loadFirewallDoze, refreshKey]);

  /** Jalankan aksi yang mengembalikan AutopilotState baru. */
  const act = async (fn: () => Promise<AutopilotState>, okMsg?: string): Promise<AutopilotState | null> => {
    setWorking(true);
    try {
      const next = await fn();
      setAp(next);
      if (okMsg) onActionSuccess(okMsg);
      return next;
    } catch (e) {
      onActionError(errText(e));
      return null;
    } finally {
      setWorking(false);
    }
  };

  const isRemoteTarget = getRpcTarget() !== 'local';
  const profiles = ap?.profiles ?? [];
  const rules = ap?.rules ?? [];
  const scripts = ap?.scripts ?? [];
  const runsScript = actionType === 'run_script';
  const disabledUi = working || busy || isRemoteTarget;

  // --- Bagian 1: status ---
  const grantSecure = async () => {
    setWorking(true);
    try {
      const res = await KodokApi.grantSecureSettings();
      if (res.granted) onActionSuccess(res.message || t('Izin diberikan.', 'Permission granted.'));
      else onActionError(res.message || t('Izin belum diberikan.', 'Permission not granted yet.'));
      await loadAutopilot();
    } catch (e) {
      onActionError(errText(e));
    } finally {
      setWorking(false);
    }
  };

  // --- Bagian 2: profil ---
  const saveProfile = async (name: string, operations: AutopilotState['profiles'][number]['operations']) => {
    if (operations.length === 0) {
      onActionError(t('Profil masih kosong. Pilih minimal satu template.', 'This profile is empty. Pick at least one template.'));
      return null;
    }
    if (operations.length > MAX_OPS) {
      onActionError(t(`Kebanyakan (${operations.length}, maks ${MAX_OPS}). Kurangi dulu.`, `Too many (${operations.length}, max ${MAX_OPS}). Trim it down first.`));
      return null;
    }
    return act(() => KodokApi.saveAutopilotProfile({ name: name.slice(0, MAX_NAME), operations }));
  };

  const createProfile = async () => {
    const merged = mergeTemplates([...profTemplates], inventory);
    if (!merged) {
      onActionError(t('Pilih minimal satu template.', 'Pick at least one template.'));
      return;
    }
    const name = (profName.trim() || merged.name).slice(0, MAX_NAME);
    const next = await saveProfile(name, merged.operations);
    if (next) {
      onActionSuccess(t(`Profil "${name}" disimpan.`, `Profile "${name}" saved.`));
      setProfName('');
      setProfTemplates(new Set());
    }
  };

  const createDefaults = async () => {
    const ids: ProfileTemplateId[] = [];
    if (inventory) ids.push('fokus');
    ids.push('monokrom', 'dns_antiiklan');
    setWorking(true);
    try {
      let state = ap ?? (await KodokApi.getAutopilot());
      const slotIds: string[] = [];
      for (const id of ids) {
        const tpl = buildProfileTemplate(id, inventory);
        if (!tpl) continue;
        // Profil bawaan bisa saja disimpan waktu aplikasi masih pakai bahasa lain.
        const existing = state.profiles.find((p) => NAMA_TEMPLATE[id].includes(p.name));
        if (existing) {
          slotIds.push(existing.id);
          continue;
        }
        if (tpl.operations.length > MAX_OPS) {
          onActionError(t(`Profil ${tpl.name} dilewati: ${tpl.operations.length} aksi (maks ${MAX_OPS}).`, `Skipped profile ${tpl.name}: ${tpl.operations.length} actions (max ${MAX_OPS}).`));
          continue;
        }
        const before = new Set(state.profiles.map((p) => p.id));
        state = await KodokApi.saveAutopilotProfile({ name: tpl.name, operations: tpl.operations });
        const created = state.profiles.find((p) => !before.has(p.id));
        if (created) slotIds.push(created.id);
      }
      for (let i = 0; i < Math.min(3, slotIds.length); i += 1) {
        state = await KodokApi.setAutopilotTile((i + 1) as 1 | 2 | 3, slotIds[i]);
      }
      setAp(state);
      onActionSuccess(t(`${slotIds.length} profil bawaan siap dan terpasang ke tile.`, `${slotIds.length} built-in ${slotIds.length === 1 ? 'profile' : 'profiles'} ready and set on tiles.`));
    } catch (e) {
      onActionError(errText(e));
      await loadAutopilot();
    } finally {
      setWorking(false);
    }
  };

  // --- Bagian 3: aturan ---
  const buildTrigger = (): AutopilotTrigger | string => {
    if (trigType === 'time') {
      const m = /^(\d{1,2}):(\d{2})$/.exec(timeValue);
      if (!m) return t('Isi jam dengan benar.', 'Enter a valid time.');
      return { type: 'time', hour: Number(m[1]), minute: Number(m[2]), days: [...days].sort((a, b) => a - b) };
    }
    if (trigType === 'battery_below') {
      const n = Number(percent);
      if (!Number.isInteger(n) || n < 5 || n > 95) return t('Persen baterai harus 5 sampai 95.', 'Battery percent must be from 5 to 95.');
      return { type: 'battery_below', percent: n };
    }
    return { type: 'charging', state: chargeState };
  };

  const addRule = async () => {
    const trigger = buildTrigger();
    if (typeof trigger === 'string') {
      onActionError(trigger);
      return;
    }
    if (actionType === 'run_script' ? !actionScriptId : !actionProfileId) {
      onActionError(runsScript ? t('Pilih skrip buat aturan ini.', 'Pick a script for this rule.') : t('Pilih profil buat aturan ini.', 'Pick a profile for this rule.'));
      return;
    }
    const action: AutopilotAction =
      actionType === 'run_script'
        ? { type: actionType, scriptId: actionScriptId }
        : { type: actionType, profileId: actionProfileId };
    const name = (
      ruleName.trim() || `${describeTrigger(trigger)} → ${describeAction(action, profiles, scripts)}`
    ).slice(0, MAX_NAME);
    const next = await act(
      () => KodokApi.saveAutopilotRule({ name, enabled: true, trigger, action }),
      t(`Aturan "${name}" ditambahkan.`, `Rule "${name}" added.`),
    );
    if (next) setRuleName('');
  };

  const toggleRule = (rule: AutopilotRule, enabled: boolean) =>
    act(() =>
      KodokApi.saveAutopilotRule({
        id: rule.id,
        name: rule.name,
        enabled,
        trigger: rule.trigger,
        action: rule.action,
      }),
    );

  const runRule = async (rule: AutopilotRule) => {
    setWorking(true);
    try {
      const res = await KodokApi.runAutopilotRule(rule.id);
      if (res.ok) onActionSuccess(res.message);
      else onActionError(res.message);
      await loadAutopilot();
      await loadFirewallDoze();
    } catch (e) {
      onActionError(errText(e));
    } finally {
      setWorking(false);
    }
  };

  // --- Bagian 5: firewall ---
  const blockedSet = useMemo(() => new Set(fw?.blockedPackages ?? []), [fw]);
  const unrestrictedSet = useMemo(() => new Set(doze?.userWhitelist ?? []), [doze]);

  const visibleApps = useMemo(() => {
    const q = appSearch.trim().toLowerCase();
    const all = (inventory?.packages ?? []).filter((a) => !a.isUninstalled);
    const filtered = q
      ? all.filter((a) => a.label.toLowerCase().includes(q) || a.packageName.toLowerCase().includes(q))
      : all;
    return [...filtered].sort(
      (a, b) => Number(a.isSystem) - Number(b.isSystem) || a.label.localeCompare(b.label),
    );
  }, [inventory, appSearch]);

  const fwUsable = adbReady && (fw?.backend === 'chain3' || fw?.backend === 'netpolicy');

  const toggleInternet = async (app: AppPackageInfo) => {
    const blocked = !blockedSet.has(app.packageName);
    setFwBusyPkg(app.packageName);
    try {
      await onExecuteProfile(
        {
          profileId: 'firewall',
          profileName: `Firewall: ${app.label}`,
          operations: [{ type: 'set_network_blocked', packageName: app.packageName, blocked }],
        },
        `Firewall: ${app.label}`,
      );
      await loadFirewallDoze();
    } finally {
      setFwBusyPkg(null);
    }
  };

  const toggleTemplate = (id: ProfileTemplateId) =>
    setProfTemplates((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className="space-y-4">
      {isRemoteTarget && (
        <DmCard tone="amber" className="text-xs text-warn-ink">
          {t('Autopilot, Tile, Firewall, dan Doze cuma jalan di HP ini. Semuanya mati saat lagi atur HP lain.', 'Autopilot, Tiles, Firewall, and Doze only run on this phone. They’re off while you manage another phone.')}
        </DmCard>
      )}
      {!adbReady && (
        <DmCard tone="amber">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-warn-ink" />
              <div>
                <div className="font-dot text-sm text-ink">{t('ADB belum terhubung', 'ADB not connected')}</div>
                <p className="mt-0.5 text-xs text-muted-2">
                  {t('Aturan tetap bisa disusun, tapi profil, firewall, dan baterai butuh Debugging nirkabel.', 'You can still set up rules, but profiles, firewall, and battery need Wireless debugging.')}
                </p>
              </div>
            </div>
            <DmButton type="button" size="sm" variant="amber" onClick={onGoToConnection}>
              {t('Hubungkan', 'Connect')}
            </DmButton>
          </div>
        </DmCard>
      )}

      {apError && (
        <DmCard tone="red">
          <p className="text-xs text-danger-ink">{apError}</p>
        </DmCard>
      )}

      {/* Status Autopilot */}
      <DmCard className="space-y-3">
        <DmSectionHeader
          title={t('Status Autopilot', 'Autopilot status')}
          subtitle={t('Jalankan profil otomatis sesuai jadwal, baterai, atau saat dicas.', 'Run profiles automatically by schedule, battery, or charging.')}
          right={
            <DmBadge tone={ap?.serviceRunning ? 'ok' : 'neutral'}>
              <Zap className="h-3 w-3" />
              <span>{ap?.serviceRunning ? t('Aktif', 'On') : t('Mati', 'Off')}</span>
            </DmBadge>
          }
        />

        {ap && !ap.exactAlarmAllowed && (
          <p className="rounded-2xl border border-warn/60 bg-warn-tint p-2.5 text-xs text-warn-ink">
            {t('Alarm presisi belum diizinkan, jadwal jam bisa meleset beberapa menit.', 'Exact alarms aren’t allowed yet, so timed rules may run a few minutes off.')}
          </p>
        )}

        <div className="rounded-2xl border border-line bg-well p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 text-xs leading-relaxed text-muted-2">
              <div className="text-xs font-bold text-ink">{t('Izin pengaturan aman', 'Secure settings permission')}</div>
              {ap?.canWriteSecureSettings
                ? t('Diizinkan. Kakas bisa nyalakan Debugging nirkabel sendiri setelah restart.', 'Allowed. Kakas can turn on Wireless debugging by itself after a restart.')
                : t('Perlu izin ini biar Kakas bisa nyalakan Debugging nirkabel setelah HP restart.', 'Needed so Kakas can turn on Wireless debugging after your phone restarts.')}
            </div>
            {ap?.canWriteSecureSettings ? (
              <DmBadge tone="ok">{t('Siap', 'Ready')}</DmBadge>
            ) : (
              <DmButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={disabledUi || !adbReady}
                onClick={() => void grantSecure()}
              >
                {t('Izinkan sekali', 'Allow once')}
              </DmButton>
            )}
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-ink">{t('Nyalakan Debugging nirkabel otomatis', 'Turn on Wireless debugging automatically')}</span>
            <Switch
              label={t('Nyalakan Debugging nirkabel otomatis', 'Turn on Wireless debugging automatically')}
              checked={ap?.config.autoWirelessDebugging ?? false}
              disabled={disabledUi || !ap?.canWriteSecureSettings}
              onChange={(v) =>
                void act(() => KodokApi.setAutopilotConfig({ autoWirelessDebugging: v }))
              }
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-ink">{t('Jalankan saat HP dinyalakan', 'Run when the phone starts')}</span>
            <Switch
              label={t('Jalankan saat HP dinyalakan', 'Run when the phone starts')}
              checked={ap?.config.startOnBoot ?? true}
              disabled={disabledUi || !ap}
              onChange={(v) => void act(() => KodokApi.setAutopilotConfig({ startOnBoot: v }))}
            />
          </div>
        </div>

        <p className="text-xs leading-relaxed text-muted">
          {t('Cuma jalan di Wi-Fi yang pernah dipilih \'Selalu izinkan\'. Di HyperOS, nyalakan Autostart dan atur baterai Kakas ke \'Tanpa batasan\' biar nggak dimatikan.', 'Only works on Wi-Fi networks you chose ‘Always allow’ for. On HyperOS, turn on Autostart and set battery for Kakas to ‘No restrictions’ so it doesn’t get killed.')}
        </p>
        <DmButton
          type="button"
          size="sm"
          variant="secondary"
          className="w-full"
          onClick={() =>
            void KodokApi.openAppDetails(KODOK_PRO_PACKAGE).catch((e) => onActionError(errText(e)))
          }
        >
          <ExternalLink className="h-3.5 w-3.5" />
          <span>{t('Buka info aplikasi Kakas', 'Open Kakas app info')}</span>
        </DmButton>
      </DmCard>

      {/* Profil tersimpan */}
      <DmCard className="space-y-3">
        <DmSectionHeader
          title={t(`Profil tersimpan (${profiles.length})`, `Saved profiles (${profiles.length})`)}
          subtitle={t('Kumpulan setelan yang bisa dipasang ke aturan atau tile, lalu dibatalkan lagi.', 'Sets of settings you can attach to a rule or tile, then undo.')}
        />

        {profiles.length === 0 ? (
          <p className="text-xs text-muted">{t('Belum ada profil.', 'No profiles yet.')}</p>
        ) : (
          <div className="space-y-1.5">
            {profiles.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-well px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-ink">{p.name}</div>
                  <div className="text-[11px] text-muted">{t(<>{p.operations.length} aksi</>, <>{p.operations.length} {p.operations.length === 1 ? 'action' : 'actions'}</>)}</div>
                </div>
                <DmButton
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={t(`Hapus profil ${p.name}`, `Delete profile ${p.name}`)}
                  disabled={disabledUi}
                  onClick={() => void act(() => KodokApi.deleteAutopilotProfile(p.id), t(`Profil "${p.name}" dihapus.`, `Profile "${p.name}" deleted.`))}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </DmButton>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2 rounded-2xl border border-line bg-well p-3">
          <div className="text-xs font-bold text-ink">{t('Buat profil', 'Create a profile')}</div>
          <input
            value={profName}
            maxLength={MAX_NAME}
            onChange={(e) => setProfName(e.target.value)}
            placeholder={t('Nama profil (opsional)', 'Profile name (optional)')}
            className={INPUT_CLS}
          />
          <div className="space-y-1.5">
            {PROFILE_TEMPLATES.map((tpl) => {
              const disabled = tpl.needsInventory && !inventory;
              return (
                <label
                  key={tpl.id}
                  className={cn(
                    'flex items-start gap-2 rounded-xl border border-line bg-surface px-2.5 py-2 text-xs',
                    disabled && 'opacity-50',
                  )}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-brand"
                    checked={profTemplates.has(tpl.id)}
                    disabled={disabled}
                    onChange={() => toggleTemplate(tpl.id)}
                  />
                  <span className="min-w-0">
                    <span className="font-bold text-ink">{tpl.name}</span>
                    <span className="block text-[11px] text-muted">
                      {disabled ? t('Muat daftar aplikasi dulu (hubungkan ADB).', 'Load your app list first (connect ADB).') : tpl.hint}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          <DmButton
            type="button"
            variant="primary"
            className="w-full"
            disabled={disabledUi || profTemplates.size === 0}
            onClick={() => void createProfile()}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('Simpan profil', 'Save profile')}</span>
          </DmButton>
        </div>

        <DmButton
          type="button"
          variant="secondary"
          className="w-full"
          disabled={disabledUi}
          onClick={() => void createDefaults()}
        >
          <span>{t('Buat 3 profil bawaan + pasang ke tile', 'Create 3 built-in profiles and set tiles')}</span>
        </DmButton>
      </DmCard>

      {/* Aturan otomatis */}
      <DmCard className="space-y-3">
        <DmSectionHeader
          title={t(`Aturan otomatis (${rules.length})`, `Automation rules (${rules.length})`)}
          subtitle={t('Kalau pemicunya cocok, Kakas terapkan profil, batalkan, atau jalankan skrip.', 'When a trigger matches, Kakas applies a profile, undoes it, or runs a script.')}
        />

        {rules.length === 0 ? (
          <p className="text-xs text-muted">{t('Belum ada aturan.', 'No rules yet.')}</p>
        ) : (
          <div className="space-y-2">
            {rules.map((r) => (
              <div key={r.id} className="space-y-2 rounded-2xl border border-line bg-well p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-ink">{r.name}</div>
                    <div className="mt-0.5 text-[11px] text-ink-2">
                      {describeTrigger(r.trigger)} → {describeAction(r.action, profiles, scripts)}
                    </div>
                  </div>
                  <Switch
                    label={t(`Aktifkan aturan ${r.name}`, `Turn on rule ${r.name}`)}
                    checked={r.enabled}
                    disabled={disabledUi}
                    onChange={(v) => void toggleRule(r, v)}
                  />
                </div>
                {(r.lastResult || r.nextFireAt) && (
                  <div className="space-y-0.5 text-[11px] text-muted">
                    {r.lastResult && (
                      <div>
                        {r.lastResult}
                        {r.lastFiredAt ? ` · ${describeRelativeTime(r.lastFiredAt)}` : ''}
                      </div>
                    )}
                    {r.enabled && r.nextFireAt && (
                      <div className="flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        <span>
                          {t('Berikutnya:', 'Next:')}{' '}
                          {new Date(r.nextFireAt).toLocaleString(LOKAL, {
                            weekday: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5">
                  <DmButton
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={disabledUi || !adbReady}
                    onClick={() => void runRule(r)}
                  >
                    <Play className="h-3 w-3" />
                    <span>{t('Jalankan sekarang', 'Run now')}</span>
                  </DmButton>
                  <DmButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={t(`Hapus aturan ${r.name}`, `Delete rule ${r.name}`)}
                    disabled={disabledUi}
                    onClick={() => void act(() => KodokApi.deleteAutopilotRule(r.id), t(`Aturan "${r.name}" dihapus.`, `Rule "${r.name}" deleted.`))}
                  >
                    <Trash2 className="h-3 w-3" />
                  </DmButton>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2 rounded-2xl border border-line bg-well p-3">
          <div className="text-xs font-bold text-ink">{t('Tambah aturan', 'Add a rule')}</div>

          <select
            value={trigType}
            onChange={(e) => setTrigType(e.target.value as AutopilotTrigger['type'])}
            className={INPUT_CLS}
            aria-label={t('Jenis pemicu', 'Trigger type')}
          >
            <option value="time">{t('Jam', 'Time')}</option>
            <option value="battery_below">{t('Baterai', 'Battery')}</option>
            <option value="charging">{t('Status cas', 'Charging')}</option>
          </select>

          {trigType === 'time' && (
            <div className="space-y-2">
              <input
                type="time"
                value={timeValue}
                onChange={(e) => setTimeValue(e.target.value)}
                className={INPUT_CLS}
                aria-label={t('Jam', 'Time')}
              />
              <div className="flex flex-wrap gap-1">
                {DAY_LABELS.map((label, i) => {
                  const day = i + 1;
                  const on = days.has(day);
                  return (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={on}
                      onClick={() =>
                        setDays((prev) => {
                          const next = new Set(prev);
                          if (next.has(day)) next.delete(day);
                          else next.add(day);
                          return next;
                        })
                      }
                      className={cn(
                        'rounded-full border px-2.5 py-1 text-[11px] font-bold transition',
                        on
                          ? 'border-brand bg-brand text-on-brand'
                          : 'border-line bg-surface text-muted hover:bg-sunken',
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted">{t('Nggak pilih hari = tiap hari.', 'No days picked means every day.')}</p>
            </div>
          )}

          {trigType === 'battery_below' && (
            <div className="flex items-center gap-2">
              <BatteryCharging className="h-4 w-4 shrink-0 text-warn-ink" />
              <span className="text-xs text-ink-2">{t('Baterai di bawah', 'Battery below')}</span>
              <input
                type="number"
                inputMode="numeric"
                min={5}
                max={95}
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
                className={cn(INPUT_CLS, 'w-20')}
                aria-label={t('Persen baterai', 'Battery percent')}
              />
              <span className="text-xs text-ink-2">%</span>
            </div>
          )}

          {trigType === 'charging' && (
            <select
              value={chargeState}
              onChange={(e) => setChargeState(e.target.value as 'start' | 'stop')}
              className={INPUT_CLS}
              aria-label={t('Status cas', 'Charging state')}
            >
              <option value="start">{t('Saat mulai dicas', 'When charging starts')}</option>
              <option value="stop">{t('Saat berhenti dicas', 'When charging stops')}</option>
            </select>
          )}

          <div className="grid grid-cols-2 gap-2">
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value as AutopilotAction['type'])}
              className={INPUT_CLS}
              aria-label={t('Aksi', 'Action')}
            >
              <option value="apply_profile">{t('Terapkan', 'Apply')}</option>
              <option value="rollback_profile">{t('Batalkan', 'Undo')}</option>
              <option value="run_script">{t('Jalankan skrip', 'Run script')}</option>
            </select>
            <select
              value={runsScript ? actionScriptId : actionProfileId}
              onChange={(e) => (runsScript ? setActionScriptId : setActionProfileId)(e.target.value)}
              className={cn(INPUT_CLS, 'min-w-0')}
              aria-label={runsScript ? t('Skrip', 'Script') : t('Profil', 'Profile')}
            >
              <option value="">{runsScript ? t('Pilih skrip', 'Pick a script') : t('Pilih profil', 'Pick a profile')}</option>
              {(runsScript ? scripts : profiles).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          {runsScript && (
            <p className="text-[11px] text-muted">
              {t('Skrip otomatis nggak dicatat di Snapshot. Paling lama jalan 2 menit.', 'Automatic scripts aren’t recorded in Snapshot. They run for 2 minutes at most.')}
            </p>
          )}
          {runsScript && scripts.length === 0 && (
            <p className="text-[11px] text-warn-ink">{t('Buat skrip dulu di tab Terminal.', 'Create a script in the Terminal tab first.')}</p>
          )}
          {!runsScript && profiles.length === 0 && (
            <p className="text-[11px] text-warn-ink">{t('Buat profil dulu di bagian Profil tersimpan.', 'Create a profile in Saved profiles first.')}</p>
          )}

          <input
            value={ruleName}
            maxLength={MAX_NAME}
            onChange={(e) => setRuleName(e.target.value)}
            placeholder={t('Nama aturan (opsional)', 'Rule name (optional)')}
            className={INPUT_CLS}
          />
          <DmButton
            type="button"
            variant="primary"
            className="w-full"
            disabled={disabledUi || (runsScript ? scripts : profiles).length === 0}
            onClick={() => void addRule()}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('Tambah aturan', 'Add rule')}</span>
          </DmButton>
        </div>
      </DmCard>

      {/* Tile Quick Settings */}
      <DmCard className="space-y-3">
        <DmSectionHeader
          title={t('Tile Quick Settings', 'Quick Settings tiles')}
          subtitle={t('Pencet tile di panel Quick Settings buat terapkan atau batalkan profil, atau jalankan skrip.', 'Tap a tile in Quick Settings to apply or undo a profile, or run a script.')}
        />
        <div className="space-y-2">
          {(ap?.tiles ?? []).map((tile) => (
            <div key={tile.slot} className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-[11px] font-bold text-muted">
                Kakas {tile.slot}
              </span>
              <select
                value={tile.scriptId ? `script:${tile.scriptId}` : (tile.profileId ?? '')}
                disabled={disabledUi}
                onChange={(e) => {
                  const [jenis, scriptId] = e.target.value.split(':');
                  void act(() =>
                    jenis === 'script'
                      ? KodokApi.setAutopilotTile(tile.slot, null, scriptId)
                      : KodokApi.setAutopilotTile(tile.slot, jenis || null),
                  );
                }}
                className={cn(INPUT_CLS, 'min-w-0 flex-1')}
                aria-label={t(`Isi tile Kakas ${tile.slot}`, `Content of Kakas tile ${tile.slot}`)}
              >
                <option value="">{t('(kosong)', '(empty)')}</option>
                <optgroup label={t('Profil', 'Profiles')}>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label={t('Skrip', 'Scripts')}>
                  {scripts.map((s) => (
                    <option key={s.id} value={`script:${s.id}`}>
                      {s.name}
                    </option>
                  ))}
                </optgroup>
              </select>
              {tile.profileId && <DmBadge tone={tile.active ? 'ok' : 'neutral'}>{tile.active ? t('Aktif', 'On') : t('Mati', 'Off')}</DmBadge>}
              {tile.scriptId && <DmBadge tone="neutral">{t('Skrip', 'Script')}</DmBadge>}
            </div>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-muted">
          {t('Tambah tile \'Kakas 1–3\' lewat ikon pensil di panel Quick Settings.', 'Add the ‘Kakas 1–3’ tiles with the pencil icon in Quick Settings.')}
        </p>
      </DmCard>

      <AksesAplikasi
        adbReady={adbReady}
        disabled={busy || isRemoteTarget}
        onActionSuccess={onActionSuccess}
        onActionError={onActionError}
      />

      {/* Firewall & baterai per aplikasi */}
      <DmCard className="space-y-3">
        <DmSectionHeader
          title={t('Firewall & baterai per aplikasi', 'Per-app firewall and battery')}
          subtitle={t('Matikan internet satu app, atau bebaskan app dari hemat baterai (Doze).', 'Turn off internet for one app, or free an app from battery saving (Doze).')}
        />

        {fw ? (
          <div
            className={cn(
              'rounded-2xl border p-2.5 text-xs leading-relaxed',
              fw.backend === 'chain3'
                ? 'border-line bg-well text-muted-2'
                : 'border-warn/60 bg-warn-tint text-warn-ink',
            )}
          >
            {fw.label}
            {fw.backend === 'chain3' && ap && !ap.serviceRunning && (
              <div className="mt-1 text-muted">
                {t('Blokir dipasang lagi saat Kakas nyambung setelah restart.', 'Blocks are applied again when Kakas reconnects after a restart.')}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted">
            {adbReady ? t('Memuat status firewall...', 'Loading firewall status...') : t('Status firewall muncul setelah ADB terhubung.', 'Firewall status shows up once ADB is connected.')}
          </p>
        )}

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            value={appSearch}
            onChange={(e) => setAppSearch(e.target.value)}
            placeholder={t('Cari aplikasi...', 'Search apps...')}
            className={cn(INPUT_CLS, 'pl-8')}
          />
        </div>

        {!inventory ? (
          <p className="text-xs text-muted">{t('Daftar aplikasi belum dimuat.', 'App list not loaded yet.')}</p>
        ) : (
          <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
            {visibleApps.slice(0, MAX_APP_ROWS).map((app) => {
              const blocked = blockedSet.has(app.packageName);
              const unrestricted = unrestrictedSet.has(app.packageName);
              return (
                <div
                  key={app.packageName}
                  role="button"
                  tabIndex={0}
                  onClick={() => onInspectApp(app)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onInspectApp(app);
                    }
                  }}
                  className="flex cursor-pointer items-center gap-2.5 rounded-2xl border border-line bg-well px-2.5 py-2"
                >
                  <AppIcon packageName={app.packageName} label={app.label} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-bold text-ink">{app.label}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                      <code className="truncate text-[10px] text-muted">
                        {app.packageName}
                      </code>
                      {blocked && <DmBadge tone="red">{t('Diblokir', 'Blocked')}</DmBadge>}
                      {unrestricted && <DmBadge tone="lime">{t('Tanpa batas', 'Unrestricted')}</DmBadge>}
                    </div>
                  </div>
                  <Switch
                    label={t(`Internet ${app.label}`, `Internet for ${app.label}`)}
                    checked={!blocked}
                    disabled={
                      disabledUi || !fwUsable || fwBusyPkg !== null || (app.isProtected && !blocked)
                    }
                    onChange={() => void toggleInternet(app)}
                  />
                </div>
              );
            })}
            {visibleApps.length > MAX_APP_ROWS && (
              <p className="py-1 text-center text-[11px] text-muted">{t(<>
                Menampilkan {MAX_APP_ROWS} dari {visibleApps.length}. Ketik buat cari.
              </>, <>Showing {MAX_APP_ROWS} of {visibleApps.length}. Type to search.</>)}</p>
            )}
            {visibleApps.length === 0 && (
              <p className="py-1 text-center text-xs text-muted">{t('Nggak ada aplikasi yang cocok.', 'No matching apps.')}</p>
            )}
          </div>
        )}
        <p className="flex items-start gap-1.5 text-[11px] text-muted">
          <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0" />
          <span>{t('Saklar nyala = internet diizinkan. Pencet barisnya buat atur mode baterai app.', 'Switch on = internet allowed. Tap a row to set the app’s battery mode.')}</span>
        </p>
      </DmCard>
    </div>
  );
};
