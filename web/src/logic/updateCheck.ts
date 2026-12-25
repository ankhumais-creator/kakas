import { tautanSitus } from './tautanSitus';

function parseVersion(v: string): number[] | null {
  if (typeof v !== 'string') return null;
  const core = v.trim().split('-')[0];
  if (!/^\d+(\.\d+)*$/.test(core)) return null;
  return core.split('.').map((n) => Number.parseInt(n, 10));
}

/** >0 bila a lebih baru dari b, <0 bila lebih lama, 0 bila sama. Salah satu input tidak valid -> 0. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export const LATEST_PRO_URL = 'https://kodokapp.com/downloads/latest-pro.json';

const SITE_ORIGIN = 'https://kodokapp.com';

/** Riwayat versi Kakas di situs. */
export const YANG_BARU_URL = tautanSitus(`${SITE_ORIGIN}/kakas#perubahan`);

export interface LatestRelease {
  version: string;
  arm64Url: string | null;
  universalUrl: string | null;
}

function absoluteUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const u = raw.trim();
  if (/^https?:\/\//i.test(u)) return u;
  return `${SITE_ORIGIN}${u.startsWith('/') ? '' : '/'}${u}`;
}

export async function fetchLatest(
  fetchImpl: typeof fetch = fetch,
): Promise<LatestRelease | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetchImpl(LATEST_PRO_URL, { cache: 'no-store', signal: ctrl.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      version?: unknown;
      arm64?: { url?: unknown };
      universal?: { url?: unknown };
    };
    if (typeof data?.version !== 'string' || !data.version.trim()) return null;
    return {
      version: data.version.trim(),
      arm64Url: absoluteUrl(data.arm64?.url),
      universalUrl: absoluteUrl(data.universal?.url),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function formatAppVersion(version?: string, versionCode?: number): string | null {
  const clean = typeof version === 'string' ? version.trim() : '';
  if (!clean) return null;
  const prefixed = clean.startsWith('v') ? clean : `v${clean}`;
  if (typeof versionCode === 'number' && Number.isInteger(versionCode) && versionCode > 0) {
    return `${prefixed} (build ${versionCode})`;
  }
  return prefixed;
}
