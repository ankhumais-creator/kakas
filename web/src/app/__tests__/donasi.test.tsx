// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'framer-motion';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JEDA_DONASI_MS, PopupDonasi } from '../../components/PopupDonasi';
import { KodokApi } from '../../bridge/transport';
import { AppKakas } from '../AppKakas';

const tombolSudah = () => screen.queryByRole('button', { name: 'Aku sudah donasi' });
// Bertahap: efek React baru jalan di akhir tiap act().
const maju = async (ms: number) => {
  for (let t = 0; t < ms; t += 500) await act(() => vi.advanceTimersByTimeAsync(500));
};

describe('popup donasi', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('tanpa internet'))));
    localStorage.clear();
    MotionGlobalConfig.skipAnimations = true;
    // Mock pratinjau punya APK yang menunggu dipasang (membuka lembar installer).
    vi.spyOn(KodokApi, 'listInstallItems').mockResolvedValue({ items: [], busy: false, adbInstallAllowed: null, errors: [] });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('muncul saat aplikasi dibuka', async () => {
    render(<AppKakas />);
    expect(tombolSudah()).toBeNull();
    await maju(10_000);
    expect(tombolSudah()).not.toBeNull();
  });

  it('tidak muncul sesudah ditandai', async () => {
    render(<AppKakas />);
    await maju(10_000);
    fireEvent.click(tombolSudah()!);
    expect(localStorage.getItem('sudah_donasi')).toBe('1');
    cleanup();
    render(<AppKakas />);
    await maju(10_000);
    expect(tombolSudah()).toBeNull();
  });

  it('menunggu saat lembar lain terbuka', async () => {
    const lembar = document.createElement('div');
    lembar.setAttribute('role', 'dialog');
    document.body.appendChild(lembar);
    render(<PopupDonasi siap sembunyikan={false} onSelesai={() => {}} />);
    await maju(JEDA_DONASI_MS * 3);
    expect(tombolSudah()).toBeNull();
    lembar.remove();
    await maju(JEDA_DONASI_MS * 3);
    expect(tombolSudah()).not.toBeNull();
  });
});
