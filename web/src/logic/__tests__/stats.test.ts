import { describe, expect, it } from 'vitest';
import { formatDurasi, persenCpu, rentangSuhu, titikSvg } from '../stats';

describe('stats', () => {
  it('menghitung persen CPU dan melewati selisih yang aneh', () => {
    expect(persenCpu({ total: 1000, idle: 800 }, { total: 2000, idle: 1550 })).toBe(25);
    expect(persenCpu({ total: 1000, idle: 800 }, { total: 1000, idle: 800 })).toBeNull();
    expect(persenCpu({ total: 1000, idle: 800 }, { total: 1100, idle: 700 })).toBeNull();
  });

  it('memformat durasi', () => {
    expect(formatDurasi(45_000)).toBe('45 detik');
    expect(formatDurasi(720_000)).toBe('12 menit');
    expect(formatDurasi(3_875_000)).toBe('1 jam 4 menit');
    expect(formatDurasi(7_200_000)).toBe('2 jam');
  });

  it('menskalakan titik SVG, terbaru di kanan', () => {
    expect(titikSvg([0, 100], 0, 100, 3, 48)).toBe('50,47 100,1');
    expect(rentangSuhu([35, 37])).toEqual([31, 41]);
    expect(rentangSuhu([30, 45])).toEqual([30, 45]);
  });
});
