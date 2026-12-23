import { describe, expect, it } from 'vitest';
import { resolveMotionTier } from '../motionTier';

describe('resolveMotionTier', () => {
  it('returns off when prefers-reduced-motion is enabled', () => {
    expect(
      resolveMotionTier({
        reducedMotion: true,
        hardwareConcurrency: 8,
        deviceMemory: 8,
        effectiveType: '4g',
      }),
    ).toBe('off');
  });

  it('returns lite for saveData or slow cellular networks', () => {
    expect(resolveMotionTier({ reducedMotion: false, saveData: true })).toBe('lite');
    expect(resolveMotionTier({ reducedMotion: false, effectiveType: '2g' })).toBe('lite');
    expect(resolveMotionTier({ reducedMotion: false, effectiveType: 'slow-2g' })).toBe('lite');
  });

  it('returns lite for low-core or low-RAM HP jadul devices', () => {
    expect(
      resolveMotionTier({ reducedMotion: false, hardwareConcurrency: 4, deviceMemory: 6 }),
    ).toBe('lite');
    expect(
      resolveMotionTier({ reducedMotion: false, hardwareConcurrency: 8, deviceMemory: 2 }),
    ).toBe('lite');
    expect(
      resolveMotionTier({ reducedMotion: false, hardwareConcurrency: 8, deviceMemory: 3 }),
    ).toBe('lite');
  });

  it('returns full for modern devices without constraints', () => {
    expect(
      resolveMotionTier({
        reducedMotion: false,
        hardwareConcurrency: 8,
        deviceMemory: 8,
        saveData: false,
        effectiveType: '4g',
      }),
    ).toBe('full');
  });

  it('honors explicit query override over detected hints', () => {
    expect(
      resolveMotionTier({
        reducedMotion: true,
        override: 'full',
      }),
    ).toBe('full');
    expect(
      resolveMotionTier({
        reducedMotion: false,
        hardwareConcurrency: 12,
        override: 'lite',
      }),
    ).toBe('lite');
    expect(
      resolveMotionTier({
        reducedMotion: false,
        hardwareConcurrency: 12,
        override: 'off',
      }),
    ).toBe('off');
  });
});
