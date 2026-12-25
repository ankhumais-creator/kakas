import type {
  AutopilotAction,
  AutopilotProfile,
  AutopilotScript,
  AutopilotTrigger,
  DeviceInventoryResult,
  DozeAppStateResult,
  ProfileOperation,
} from '@shared/rpc';
import { buildDumbphoneOperations, computeInitialWhitelist, DUMBPHONE_PRESETS } from './dumbphone';
import {
  buildAnimationScaleOperations,
  buildPrivateDnsOperations,
} from './optimizer';

/** Indeks 0 = Senin (ISO hari 1) ... 6 = Minggu (ISO hari 7). */
export const DAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'] as const;

const pad2 = (n: number) => String(n).padStart(2, '0');

function describeDays(days: number[]): string {
  const sorted = [...new Set(days)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  if (sorted.length === 0 || sorted.length === 7) return 'Setiap hari';
  const parts: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j += 1;
    const runLen = j - i + 1;
    if (runLen >= 3) {
      parts.push(`${DAY_LABELS[sorted[i] - 1]}–${DAY_LABELS[sorted[j] - 1]}`);
    } else {
      for (let k = i; k <= j; k += 1) parts.push(DAY_LABELS[sorted[k] - 1]);
    }
    i = j + 1;
  }
  return parts.join(', ');
}

export function describeTrigger(t: AutopilotTrigger): string {
  switch (t.type) {
    case 'time':
      return `${describeDays(t.days)} ${pad2(t.hour)}:${pad2(t.minute)}`;
    case 'battery_below':
      return `Baterai < ${t.percent}%`;
    case 'charging':
      return t.state === 'start' ? 'Saat mulai mengisi daya' : 'Saat berhenti mengisi daya';
  }
}

export function describeAction(
  a: AutopilotAction,
  profiles: AutopilotProfile[],
  scripts: AutopilotScript[] = [],
): string {
  if (a.type === 'run_script') {
    return `Jalankan ${scripts.find((s) => s.id === a.scriptId)?.name ?? 'skrip terhapus'}`;
  }
  const name = profiles.find((p) => p.id === a.profileId)?.name ?? 'profil terhapus';
  return a.type === 'apply_profile' ? `Terapkan ${name}` : `Batalkan ${name}`;
}

/** "5 mnt lalu", "2 jam lalu", dst. Untuk lastFiredAt di daftar aturan. */
export function describeRelativeTime(ts: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - ts);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'baru saja';
  if (min < 60) return `${min} mnt lalu`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} jam lalu`;
  return `${Math.floor(hr / 24)} hari lalu`;
}

/** Kejadian jam berikutnya (ms epoch) setelah `now`; pakai zona waktu perangkat. days [] = setiap hari. */
export function computeNextFireAt(
  t: Extract<AutopilotTrigger, { type: 'time' }>,
  now: number = Date.now(),
): number {
  const allowed = t.days.length === 0 ? [1, 2, 3, 4, 5, 6, 7] : t.days;
  for (let offset = 0; offset <= 7; offset += 1) {
    const d = new Date(now);
    d.setDate(d.getDate() + offset);
    d.setHours(t.hour, t.minute, 0, 0);
    const iso = d.getDay() === 0 ? 7 : d.getDay();
    if (d.getTime() > now && allowed.includes(iso)) return d.getTime();
  }
  return now + 86_400_000;
}

// --- Doze / optimasi baterai per app ---

export type DozeMode = 'unrestricted' | 'optimized' | 'restricted';

export const DOZE_MODE_LABELS: Record<DozeMode, string> = {
  unrestricted: 'Tanpa batas',
  optimized: 'Optimal',
  restricted: 'Dibatasi',
};

export function dozeModeOps(packageName: string, mode: DozeMode, hpLain = false): ProfileOperation[] {
  const restricted = mode === 'restricted';
  const appOpsMode = restricted ? 'ignore' : 'allow';
  const ops: ProfileOperation[] = [
    { type: 'set_doze_whitelist', packageName, exempt: mode === 'unrestricted' },
    { type: 'set_appops', packageName, op: 'RUN_ANY_IN_BACKGROUND', mode: appOpsMode },
    { type: 'set_appops', packageName, op: 'WAKE_LOCK', mode: appOpsMode },
    { type: 'set_standby_bucket', packageName, bucket: restricted ? 'restricted' : 'active' },
  ];
  // Sisi Android nolak ubah daftar doze buat HP lain, jadi operasi pertama dibuang.
  return hpLain ? ops.slice(1) : ops;
}

export function dozeModeFromState(
  state: Pick<DozeAppStateResult, 'exempt' | 'runAnyInBackground' | 'bucket'>,
): DozeMode {
  if (state.exempt) return 'unrestricted';
  if (state.runAnyInBackground === 'ignore' || state.bucket === 'restricted') return 'restricted';
  return 'optimized';
}

// --- Template profil ---

export type ProfileTemplateId = 'monokrom' | 'dns_antiiklan' | 'animasi_cepat' | 'fokus';

export interface ProfileTemplateMeta {
  id: ProfileTemplateId;
  name: string;
  hint: string;
  needsInventory: boolean;
}

export const PROFILE_TEMPLATES: ProfileTemplateMeta[] = [
  { id: 'fokus', name: 'Fokus', hint: 'Bekukan sosmed, game, & belanja (preset Deep Work).', needsInventory: true },
  { id: 'monokrom', name: 'Monokrom', hint: 'Layar hitam-putih.', needsInventory: false },
  { id: 'dns_antiiklan', name: 'DNS Anti-Iklan', hint: 'Private DNS AdGuard.', needsInventory: false },
  { id: 'animasi_cepat', name: 'Animasi Cepat', hint: 'Animasi sistem 0.5x.', needsInventory: false },
];

export interface BuiltProfileTemplate {
  name: string;
  operations: ProfileOperation[];
}

/** Null kalau template butuh inventory yang belum dimuat. */
export function buildProfileTemplate(
  id: ProfileTemplateId,
  inventory: DeviceInventoryResult | null,
): BuiltProfileTemplate | null {
  switch (id) {
    case 'monokrom':
      return {
        name: 'Monokrom',
        operations: [
          { type: 'set_setting', namespace: 'secure', key: 'accessibility_display_daltonizer_enabled', value: '1' },
          { type: 'set_setting', namespace: 'secure', key: 'accessibility_display_daltonizer', value: '0' },
        ],
      };
    case 'dns_antiiklan':
      return { name: 'DNS Anti-Iklan', operations: buildPrivateDnsOperations('adguard') };
    case 'animasi_cepat':
      return { name: 'Animasi Cepat', operations: buildAnimationScaleOperations('0.5') };
    case 'fokus': {
      if (!inventory) return null;
      const preset = DUMBPHONE_PRESETS.deep_work;
      const plan = buildDumbphoneOperations(inventory.packages, {
        presetId: preset.id,
        whitelistPackages: computeInitialWhitelist(inventory.packages, preset.id),
        grayscale: preset.grayscale,
        disableAnimations: preset.disableAnimations,
        restrictBackground: preset.restrictBackground,
        includeSystemDistractions: false,
      });
      return { name: 'Fokus', operations: plan.operations };
    }
  }
}

/** Gabungkan beberapa template jadi satu profil (operasi identik dibuang). */
export function mergeTemplates(
  ids: ProfileTemplateId[],
  inventory: DeviceInventoryResult | null,
): BuiltProfileTemplate | null {
  const built = [...new Set(ids)]
    .map((id) => buildProfileTemplate(id, inventory))
    .filter((b): b is BuiltProfileTemplate => b !== null);
  if (built.length === 0) return null;
  const seen = new Set<string>();
  const operations: ProfileOperation[] = [];
  for (const b of built) {
    for (const op of b.operations) {
      const key = JSON.stringify(op);
      if (seen.has(key)) continue;
      seen.add(key);
      operations.push(op);
    }
  }
  return { name: built.map((b) => b.name).join(' + '), operations };
}
