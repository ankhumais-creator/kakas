import { useEffect, useState } from 'react';

export type MotionTier = 'off' | 'lite' | 'full';

export interface DeviceHints {
  reducedMotion: boolean;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  saveData?: boolean;
  effectiveType?: string;
  override?: string | null;
}

interface NavigatorWithDeviceHints extends Navigator {
  deviceMemory?: number;
  connection?: {
    saveData?: boolean;
    effectiveType?: string;
  };
}

function isValidMotionTier(value: string | null | undefined): value is MotionTier {
  return value === 'off' || value === 'lite' || value === 'full';
}

/** Resolves animation fidelity tier from reduced-motion preference and device capability hints. */
export function resolveMotionTier(hints: DeviceHints): MotionTier {
  if (isValidMotionTier(hints.override)) {
    return hints.override;
  }
  if (hints.reducedMotion) {
    return 'off';
  }
  if (
    hints.saveData === true ||
    hints.effectiveType === '2g' ||
    hints.effectiveType === 'slow-2g'
  ) {
    return 'lite';
  }
  if (
    (typeof hints.hardwareConcurrency === 'number' &&
      hints.hardwareConcurrency > 0 &&
      hints.hardwareConcurrency <= 4) ||
    (typeof hints.deviceMemory === 'number' && hints.deviceMemory > 0 && hints.deviceMemory <= 3)
  ) {
    return 'lite';
  }
  return 'full';
}

/** Safely reads browser capability hints for the current runtime. */
export function readDeviceHints(): DeviceHints {
  if (typeof window === 'undefined') {
    return { reducedMotion: false };
  }
  const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as
    | NavigatorWithDeviceHints
    | undefined;
  let reducedMotion = false;
  try {
    reducedMotion =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    reducedMotion = false;
  }

  let override: string | null = null;
  try {
    override = new URLSearchParams(window.location.search).get('motion');
  } catch {
    override = null;
  }

  return {
    reducedMotion,
    hardwareConcurrency: nav?.hardwareConcurrency,
    deviceMemory: nav?.deviceMemory,
    saveData: nav?.connection?.saveData,
    effectiveType: nav?.connection?.effectiveType,
    override,
  };
}

/** Syncs `data-motion-tier` on `<html>` and subscribes to reduced-motion OS changes. */
export function useMotionTier(): MotionTier {
  const [tier, setTier] = useState<MotionTier>(() => resolveMotionTier(readDeviceHints()));

  useEffect(() => {
    const sync = () => {
      const next = resolveMotionTier(readDeviceHints());
      setTier(next);
      document.documentElement.dataset.motionTier = next;
    };

    sync();

    if (typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    // Legacy Android WebView fallback
    const legacyMq = mq as MediaQueryList & {
      addListener?: (cb: () => void) => void;
      removeListener?: (cb: () => void) => void;
    };
    if (typeof legacyMq.addListener === 'function') {
      legacyMq.addListener(sync);
      return () => legacyMq.removeListener?.(sync);
    }
    return undefined;
  }, []);

  return tier;
}
