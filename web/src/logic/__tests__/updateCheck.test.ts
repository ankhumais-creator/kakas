import { describe, expect, it } from 'vitest';
import { compareVersions, fetchLatest } from '../updateCheck';

describe('compareVersions', () => {
  it('membandingkan per segmen angka', () => {
    expect(compareVersions('0.5.10', '0.5.9')).toBeGreaterThan(0);
    expect(compareVersions('0.5.3', '0.5.4')).toBeLessThan(0);
    expect(compareVersions('1.0', '0.9.9')).toBeGreaterThan(0);
  });

  it('segmen kosong dianggap 0', () => {
    expect(compareVersions('0.6', '0.6.0')).toBe(0);
  });

  it('mengabaikan sufiks setelah -', () => {
    expect(compareVersions('0.5.3-debug', '0.5.3')).toBe(0);
    expect(compareVersions('0.5.4', '0.5.3-debug')).toBeGreaterThan(0);
  });

  it('input tidak valid dianggap 0', () => {
    expect(compareVersions('abc', '0.0.1')).toBe(0);
    expect(compareVersions('', '')).toBe(0);
    expect(compareVersions('0.5.3', 'xyz')).toBe(0);
    expect(compareVersions('9.9.9', '')).toBe(0);
    expect(compareVersions('1.x', '0.5')).toBe(0);
  });
});

describe('fetchLatest: respons gagal', () => {
  const resp = (body: unknown, ok = true) =>
    ({ ok, json: async () => body }) as unknown as Response;

  it('null bila versi tidak ada / bukan string / http gagal', async () => {
    expect(await fetchLatest((async () => resp({})) as unknown as typeof fetch)).toBeNull();
    expect(
      await fetchLatest((async () => resp({ version: 5 })) as unknown as typeof fetch),
    ).toBeNull();
    expect(
      await fetchLatest((async () => resp({ version: '1' }, false)) as unknown as typeof fetch),
    ).toBeNull();
  });

  it('null bila json rusak', async () => {
    const f = (async () =>
      ({
        ok: true,
        json: async () => {
          throw new SyntaxError('bad json');
        },
      }) as unknown as Response) as unknown as typeof fetch;
    expect(await fetchLatest(f)).toBeNull();
  });

  it('null bila jaringan gagal', async () => {
    const f = (async () => {
      throw new TypeError('network');
    }) as unknown as typeof fetch;
    expect(await fetchLatest(f)).toBeNull();
  });
});

describe('fetchLatest', () => {
  const resp = (body: unknown, ok = true) =>
    ({ ok, json: async () => body }) as unknown as Response;

  it('memakai latest-pro.json dan mengubah url relatif jadi absolut', async () => {
    let calledUrl = '';
    const f = (async (u: string) => {
      calledUrl = u;
      return resp({
        version: ' 0.6.0 ',
        arm64: { url: '/downloads/kodok-pro-v0.6.0-arm64.apk' },
        universal: { url: 'https://example.com/u.apk' },
      });
    }) as unknown as typeof fetch;
    expect(await fetchLatest(f)).toEqual({
      version: '0.6.0',
      arm64Url: 'https://kodokapp.com/downloads/kodok-pro-v0.6.0-arm64.apk',
      universalUrl: 'https://example.com/u.apk',
    });
    expect(calledUrl).toBe('https://kodokapp.com/downloads/latest-pro.json');
  });

  it('url null bila tidak ada', async () => {
    const f = (async () => resp({ version: '0.5.4' })) as unknown as typeof fetch;
    expect(await fetchLatest(f)).toEqual({ version: '0.5.4', arm64Url: null, universalUrl: null });
  });

  it('null bila json rusak / versi kosong', async () => {
    const bad = (async () =>
      ({
        ok: true,
        json: async () => {
          throw new SyntaxError('bad');
        },
      }) as unknown as Response) as unknown as typeof fetch;
    expect(await fetchLatest(bad)).toBeNull();
    expect(
      await fetchLatest((async () => resp({ version: '  ' })) as unknown as typeof fetch),
    ).toBeNull();
  });
});
