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
      if (res.granted) onActionSuccess(res.message || 'Izin diberikan.');
      else onActionError(res.message || 'Izin belum diberikan.');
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
      onActionError('Profil kosong, pilih minimal satu template.');
      return null;
    }
    if (operations.length > MAX_OPS) {
      onActionError(`Kebanyakan (${operations.length}, maks ${MAX_OPS}). Kurangi dulu.`);
      return null;
    }
    return act(() => KodokApi.saveAutopilotProfile({ name: name.slice(0, MAX_NAME), operations }));
  };

  const createProfile = async () => {
    const merged = mergeTemplates([...profTemplates], inventory);
    if (!merged) {
      onActionError('Pilih minimal satu template.');
      return;
    }
    const name = (profName.trim() || merged.name).slice(0, MAX_NAME);
    const next = await saveProfile(name, merged.operations);
    if (next) {
      onActionSuccess(`Profil "${name}" disimpan.`);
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
        const existing = state.profiles.find((p) => p.name === tpl.name);
        if (existing) {
          slotIds.push(existing.id);
          continue;
        }
        if (tpl.operations.length > MAX_OPS) {
          onActionError(`Profil ${tpl.name} dilewati: ${tpl.operations.length} aksi (maks ${MAX_OPS}).`);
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
      onActionSuccess(`${slotIds.length} profil bawaan siap dan terpasang ke tile.`);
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
      if (!m) return 'Isi jam dengan benar.';
      return { type: 'time', hour: Number(m[1]), minute: Number(m[2]), days: [...days].sort((a, b) => a - b) };
    }
    if (trigType === 'battery_below') {
      const n = Number(percent);
      if (!Number.isInteger(n) || n < 5 || n > 95) return 'Persen baterai harus 5 sampai 95.';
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
      onActionError(runsScript ? 'Pilih skrip buat aturan ini.' : 'Pilih profil buat aturan ini.');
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
      `Aturan "${name}" ditambahkan.`,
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
          Autopilot, Tile, Firewall, dan Doze cuma jalan di HP ini, mati saat atur HP lain.
        </DmCard>
      )}
      {!adbReady && (
        <DmCard tone="amber">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs">
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-warn-ink" />
              <div>
                <div className="font-dot text-sm text-ink">ADB belum terhubung</div>
                <p className="mt-0.5 text-xs text-muted-2">
                  Aturan tetap bisa disusun, tapi profil, firewall, dan baterai butuh Debugging nirkabel.
                </p>
              </div>
            </div>
            <DmButton type="button" size="sm" variant="amber" onClick={onGoToConnection}>
              Hubungkan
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
          title="Status Autopilot"
          subtitle="Jalankan profil otomatis dari jadwal, baterai, atau pengisian daya."
          right={
            <DmBadge tone={ap?.serviceRunning ? 'ok' : 'neutral'}>
              <Zap className="h-3 w-3" />
              <span>{ap?.serviceRunning ? 'Aktif' : 'Mati'}</span>
            </DmBadge>
          }
        />

        {ap && !ap.exactAlarmAllowed && (
          <p className="rounded-2xl border border-warn/60 bg-warn-tint p-2.5 text-xs text-warn-ink">
            Alarm presisi belum diizinkan, jadwal jam bisa meleset beberapa menit.
          </p>
        )}

        <div className="rounded-2xl border border-line bg-well p-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 text-xs leading-relaxed text-muted-2">
              <div className="text-xs font-bold text-ink">Izin pengaturan aman</div>
              {ap?.canWriteSecureSettings
                ? 'Diizinkan. Kakas bisa nyalakan Debugging nirkabel sendiri setelah restart.'
                : 'Perlu izin ini biar Kakas bisa nyalakan Debugging nirkabel setelah HP restart.'}
            </div>
            {ap?.canWriteSecureSettings ? (
              <DmBadge tone="ok">Siap</DmBadge>
            ) : (
              <DmButton
                type="button"
                size="sm"
                variant="secondary"
                disabled={disabledUi || !adbReady}
                onClick={() => void grantSecure()}
              >
                Izinkan sekali
              </DmButton>
            )}
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-ink">Nyalakan Debugging nirkabel otomatis</span>
            <Switch
              label="Nyalakan Debugging nirkabel otomatis"
              checked={ap?.config.autoWirelessDebugging ?? false}
              disabled={disabledUi || !ap?.canWriteSecureSettings}
              onChange={(v) =>
                void act(() => KodokApi.setAutopilotConfig({ autoWirelessDebugging: v }))
              }
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-ink">Jalankan saat HP menyala</span>
            <Switch
              label="Jalankan saat HP menyala"
              checked={ap?.config.startOnBoot ?? true}
              disabled={disabledUi || !ap}
              onChange={(v) => void act(() => KodokApi.setAutopilotConfig({ startOnBoot: v }))}
            />
          </div>
        </div>

        <p className="text-xs leading-relaxed text-muted">
          Cuma jalan di Wi-Fi yang pernah di-&apos;Selalu izinkan&apos;. Di HyperOS, nyalakan Autostart dan atur baterai Kakas ke &apos;Tanpa batasan&apos; biar nggak dimatikan.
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
          <span>Buka info aplikasi Kakas</span>
        </DmButton>
      </DmCard>

      {/* Profil tersimpan */}
      <DmCard className="space-y-3">
        <DmSectionHeader
          title={`Profil tersimpan (${profiles.length})`}
          subtitle="Kumpulan setelan yang bisa dipasang ke aturan atau tile, lalu dibatalkan lagi."
        />

        {profiles.length === 0 ? (
          <p className="text-xs text-muted">Belum ada profil.</p>
        ) : (
          <div className="space-y-1.5">
            {profiles.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-well px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-ink">{p.name}</div>
                  <div className="text-[11px] text-muted">{p.operations.length} operasi</div>
                </div>
                <DmButton
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Hapus profil ${p.name}`}
                  disabled={disabledUi}
                  onClick={() => void act(() => KodokApi.deleteAutopilotProfile(p.id), `Profil "${p.name}" dihapus.`)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </DmButton>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2 rounded-2xl border border-line bg-well p-3">
          <div className="text-xs font-bold text-ink">Buat profil</div>
          <input
            value={profName}
            maxLength={MAX_NAME}
            onChange={(e) => setProfName(e.target.value)}
            placeholder="Nama profil (opsional)"
            className={INPUT_CLS}
          />
          <div className="space-y-1.5">
            {PROFILE_TEMPLATES.map((t) => {
              const disabled = t.needsInventory && !inventory;
              return (
                <label
                  key={t.id}
                  className={cn(
                    'flex items-start gap-2 rounded-xl border border-line bg-surface px-2.5 py-2 text-xs',
                    disabled && 'opacity-50',
                  )}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 accent-brand"
                    checked={profTemplates.has(t.id)}
                    disabled={disabled}
                    onChange={() => toggleTemplate(t.id)}
                  />
                  <span className="min-w-0">
                    <span className="font-bold text-ink">{t.name}</span>
                    <span className="block text-[11px] text-muted">
                      {disabled ? 'Muat daftar aplikasi dulu (hubungkan ADB).' : t.hint}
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
            <span>Simpan profil</span>
          </DmButton>
        </div>

        <DmButton
          type="button"
          variant="secondary"
          className="w-full"
          disabled={disabledUi}
          onClick={() => void createDefaults()}
        >
          <span>Buat 3 profil bawaan + pasang ke tile</span>
        </DmButton>
      </DmCard>

      {/* Aturan otomatis */}
      <DmCard className="space-y-3">
        <DmSectionHeader
          title={`Aturan otomatis (${rules.length})`}
          subtitle="Kalau pemicunya cocok, Kakas terapkan profil, batalkan, atau jalankan skrip."
        />

        {rules.length === 0 ? (
          <p className="text-xs text-muted">Belum ada aturan.</p>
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
                    label={`Aktifkan aturan ${r.name}`}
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
                          Berikutnya:{' '}
                          {new Date(r.nextFireAt).toLocaleString('id-ID', {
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
                    <span>Jalankan sekarang</span>
                  </DmButton>
                  <DmButton
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Hapus aturan ${r.name}`}
                    disabled={disabledUi}
                    onClick={() => void act(() => KodokApi.deleteAutopilotRule(r.id), `Aturan "${r.name}" dihapus.`)}
                  >
                    <Trash2 className="h-3 w-3" />
                  </DmButton>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2 rounded-2xl border border-line bg-well p-3">
          <div className="text-xs font-bold text-ink">Tambah aturan</div>

          <select
            value={trigType}
            onChange={(e) => setTrigType(e.target.value as AutopilotTrigger['type'])}
            className={INPUT_CLS}
            aria-label="Jenis pemicu"
          >
            <option value="time">Jam</option>
            <option value="battery_below">Baterai</option>
            <option value="charging">Pengisian daya</option>
          </select>

          {trigType === 'time' && (
            <div className="space-y-2">
              <input
                type="time"
                value={timeValue}
                onChange={(e) => setTimeValue(e.target.value)}
                className={INPUT_CLS}
                aria-label="Jam"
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
              <p className="text-[11px] text-muted">Nggak pilih hari = tiap hari.</p>
            </div>
          )}

          {trigType === 'battery_below' && (
            <div className="flex items-center gap-2">
              <BatteryCharging className="h-4 w-4 shrink-0 text-warn-ink" />
              <span className="text-xs text-ink-2">Baterai di bawah</span>
              <input
                type="number"
                inputMode="numeric"
                min={5}
                max={95}
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
                className={cn(INPUT_CLS, 'w-20')}
                aria-label="Persen baterai"
              />
              <span className="text-xs text-ink-2">%</span>
            </div>
          )}

          {trigType === 'charging' && (
            <select
              value={chargeState}
              onChange={(e) => setChargeState(e.target.value as 'start' | 'stop')}
              className={INPUT_CLS}
              aria-label="Status pengisian"
            >
              <option value="start">Saat mulai mengisi daya</option>
              <option value="stop">Saat berhenti mengisi daya</option>
            </select>
          )}

          <div className="grid grid-cols-2 gap-2">
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value as AutopilotAction['type'])}
              className={INPUT_CLS}
              aria-label="Aksi"
            >
              <option value="apply_profile">Terapkan</option>
              <option value="rollback_profile">Batalkan</option>
              <option value="run_script">Jalankan skrip</option>
            </select>
            <select
              value={runsScript ? actionScriptId : actionProfileId}
              onChange={(e) => (runsScript ? setActionScriptId : setActionProfileId)(e.target.value)}
              className={cn(INPUT_CLS, 'min-w-0')}
              aria-label={runsScript ? 'Skrip' : 'Profil'}
            >
              <option value="">{runsScript ? 'Pilih skrip' : 'Pilih profil'}</option>
              {(runsScript ? scripts : profiles).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          {runsScript && (
            <p className="text-[11px] text-muted">
              Skrip otomatis nggak dicatat di Snapshot. Paling lama jalan 2 menit.
            </p>
          )}
          {runsScript && scripts.length === 0 && (
            <p className="text-[11px] text-warn-ink">Buat skrip dulu di tab Terminal.</p>
          )}
          {!runsScript && profiles.length === 0 && (
            <p className="text-[11px] text-warn-ink">Buat profil dulu di bagian Profil tersimpan.</p>
          )}

          <input
            value={ruleName}
            maxLength={MAX_NAME}
            onChange={(e) => setRuleName(e.target.value)}
            placeholder="Nama aturan (opsional)"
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
            <span>Tambah aturan</span>
          </DmButton>
        </div>
      </DmCard>

      {/* Tile Quick Settings */}
      <DmCard className="space-y-3">
        <DmSectionHeader
          title="Tile Quick Settings"
          subtitle="Pencet tile di panel notifikasi buat terapkan atau batalkan profil, atau jalankan skrip."
        />
        <div className="space-y-2">
          {(ap?.tiles ?? []).map((t) => (
            <div key={t.slot} className="flex items-center gap-2">
              <span className="w-14 shrink-0 text-[11px] font-bold text-muted">
                Kakas {t.slot}
              </span>
              <select
                value={t.scriptId ? `script:${t.scriptId}` : (t.profileId ?? '')}
                disabled={disabledUi}
                onChange={(e) => {
                  const [jenis, scriptId] = e.target.value.split(':');
                  void act(() =>
                    jenis === 'script'
                      ? KodokApi.setAutopilotTile(t.slot, null, scriptId)
                      : KodokApi.setAutopilotTile(t.slot, jenis || null),
                  );
                }}
                className={cn(INPUT_CLS, 'min-w-0 flex-1')}
                aria-label={`Isi tile Kakas ${t.slot}`}
              >
                <option value="">(kosong)</option>
                <optgroup label="Profil">
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Skrip">
                  {scripts.map((s) => (
                    <option key={s.id} value={`script:${s.id}`}>
                      {s.name}
                    </option>
                  ))}
                </optgroup>
              </select>
              {t.profileId && <DmBadge tone={t.active ? 'ok' : 'neutral'}>{t.active ? 'Aktif' : 'Mati'}</DmBadge>}
              {t.scriptId && <DmBadge tone="neutral">Skrip</DmBadge>}
            </div>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-muted">
          Tambah tile &apos;Kakas 1–3&apos; lewat ikon pensil di panel Quick Settings.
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
          title="Firewall & baterai per aplikasi"
          subtitle="Matikan internet satu app, atau bebaskan app dari hemat baterai (Doze)."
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
                Blokir dipasang lagi saat Kakas nyambung setelah restart.
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-muted">
            {adbReady ? 'Memuat status firewall...' : 'Status firewall muncul setelah ADB terhubung.'}
          </p>
        )}

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            value={appSearch}
            onChange={(e) => setAppSearch(e.target.value)}
            placeholder="Cari aplikasi..."
            className={cn(INPUT_CLS, 'pl-8')}
          />
        </div>

        {!inventory ? (
          <p className="text-xs text-muted">Daftar aplikasi belum dimuat.</p>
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
                      {blocked && <DmBadge tone="red">Diblokir</DmBadge>}
                      {unrestricted && <DmBadge tone="lime">Tanpa batas</DmBadge>}
                    </div>
                  </div>
                  <Switch
                    label={`Internet ${app.label}`}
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
              <p className="py-1 text-center text-[11px] text-muted">
                Tampil {MAX_APP_ROWS} dari {visibleApps.length}. Ketik buat cari.
              </p>
            )}
            {visibleApps.length === 0 && (
              <p className="py-1 text-center text-xs text-muted">Nggak ada aplikasi cocok.</p>
            )}
          </div>
        )}
        <p className="flex items-start gap-1.5 text-[11px] text-muted">
          <ShieldCheck className="mt-0.5 h-3 w-3 shrink-0" />
          <span>Saklar nyala = internet boleh. Pencet baris buat atur mode baterai app.</span>
        </p>
      </DmCard>
    </div>
  );
};
