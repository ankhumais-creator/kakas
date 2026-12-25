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
import { t } from './bahasa';

/** Indeks 0 = Senin (ISO hari 1) ... 6 = Minggu (ISO hari 7). */
export const DAY_LABELS: readonly string[] = t(
  ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'],
  ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
);

const pad2 = (n: number) => String(n).padStart(2, '0');

function describeDays(days: number[]): string {
  const sorted = [...new Set(days)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
  if (sorted.length === 0 || sorted.length === 7) return t('Setiap hari', 'Every day');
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

export function describeTrigger(pemicu: AutopilotTrigger): string {
  switch (pemicu.type) {
    case 'time':
      return `${describeDays(pemicu.days)} ${pad2(pemicu.hour)}:${pad2(pemicu.minute)}`;
    case 'battery_below':
      return t(`Baterai < ${pemicu.percent}%`, `Battery < ${pemicu.percent}%`);
    case 'charging':
      return pemicu.state === 'start'
        ? t('Saat mulai dicas', 'When charging starts')
        : t('Saat berhenti dicas', 'When charging stops');
  }
}

export function describeAction(
  a: AutopilotAction,
  profiles: AutopilotProfile[],
  scripts: AutopilotScript[] = [],
): string {
  if (a.type === 'run_script') {
    const skrip = scripts.find((s) => s.id === a.scriptId)?.name ?? t('skrip terhapus', 'deleted script');
    return t(`Jalankan ${skrip}`, `Run ${skrip}`);
  }
  const name = profiles.find((p) => p.id === a.profileId)?.name ?? t('profil terhapus', 'deleted profile');
  return a.type === 'apply_profile' ? t(`Terapkan ${name}`, `Apply ${name}`) : t(`Batalkan ${name}`, `Undo ${name}`);
}

/** "5 mnt lalu", "2 jam lalu", dst. Untuk lastFiredAt di daftar aturan. */
export function describeRelativeTime(ts: number, now: number = Date.now()): string {
  const diff = Math.max(0, now - ts);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return t('baru saja', 'just now');
  if (min < 60) return t(`${min} mnt lalu`, `${min} min ago`);
  const hr = Math.floor(min / 60);
  if (hr < 24) return t(`${hr} jam lalu`, `${hr} h ago`);
  const hari = Math.floor(hr / 24);
  return t(`${hari} hari lalu`, `${hari} ${hari === 1 ? 'day' : 'days'} ago`);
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
  unrestricted: t('Tanpa batas', 'Unrestricted'),
  optimized: t('Optimal', 'Optimized'),
  restricted: t('Dibatasi', 'Restricted'),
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

/** Nama profil bawaan dalam dua bahasa: [Indonesia, Inggris]. */
export const NAMA_TEMPLATE: Record<ProfileTemplateId, [string, string]> = {
  fokus: ['Fokus', 'Focus'],
  monokrom: ['Monokrom', 'Monochrome'],
  dns_antiiklan: ['DNS Anti-Iklan', 'Ad-blocking DNS'],
  animasi_cepat: ['Animasi Cepat', 'Fast animations'],
};

const namaTemplate = (id: ProfileTemplateId): string => t(...NAMA_TEMPLATE[id]);

export const PROFILE_TEMPLATES: ProfileTemplateMeta[] = [
  {
    id: 'fokus',
    name: namaTemplate('fokus'),
    hint: t('Bekukan sosmed, game, & belanja (preset Deep Work).', 'Freezes social media, games, and shopping (Deep Work preset).'),
    needsInventory: true,
  },
  { id: 'monokrom', name: namaTemplate('monokrom'), hint: t('Layar hitam-putih.', 'Black-and-white screen.'), needsInventory: false },
  { id: 'dns_antiiklan', name: namaTemplate('dns_antiiklan'), hint: t('Private DNS AdGuard.', 'AdGuard Private DNS.'), needsInventory: false },
  { id: 'animasi_cepat', name: namaTemplate('animasi_cepat'), hint: t('Animasi sistem 0.5x.', 'System animations at 0.5x.'), needsInventory: false },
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
        name: namaTemplate(id),
        operations: [
          { type: 'set_setting', namespace: 'secure', key: 'accessibility_display_daltonizer_enabled', value: '1' },
          { type: 'set_setting', namespace: 'secure', key: 'accessibility_display_daltonizer', value: '0' },
        ],
      };
    case 'dns_antiiklan':
      return { name: namaTemplate(id), operations: buildPrivateDnsOperations('adguard') };
    case 'animasi_cepat':
      return { name: namaTemplate(id), operations: buildAnimationScaleOperations('0.5') };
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
      return { name: namaTemplate(id), operations: plan.operations };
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
