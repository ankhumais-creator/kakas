import { type CSSProperties, useLayoutEffect, useState } from 'react';

/**
 * Posisi dan tinggi area yang kelihatan, buat elemen `fixed`. Di WebView ini keyboard tidak mengecilkan
 * jendela, cuma `visualViewport`.
 */
export function useKotakTampak(aktif: boolean): CSSProperties | undefined {
  const [kotak, setKotak] = useState<{ top: number; height: number }>();
  useLayoutEffect(() => {
    const vv = window.visualViewport;
    if (!aktif || !vv) return;
    const ukur = () => setKotak({ top: vv.offsetTop, height: vv.height });
    ukur();
    vv.addEventListener('resize', ukur);
    vv.addEventListener('scroll', ukur);
    return () => {
      vv.removeEventListener('resize', ukur);
      vv.removeEventListener('scroll', ukur);
    };
  }, [aktif]);
  return aktif && kotak ? { top: kotak.top, height: kotak.height, bottom: 'auto' } : undefined;
}
