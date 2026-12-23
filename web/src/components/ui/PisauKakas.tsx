import type { FC } from 'react';

/** Gambar pisau serbaguna Kakas. Bilahnya membuka sekali saat muncul (lihat `.pisau-*` di motion.css). */
export const PisauKakas: FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="20 20 68 68" className={className} aria-hidden="true">
    <g transform="translate(55 57) scale(.78) rotate(-38) translate(-55 -48)">
      <g fill="#8FA9B3">
        <g transform="rotate(-24 41 60)">
          <path className="pisau-kiri" d="M33 52V24h4l3-6h3l3 6h4V52Z" />
        </g>
        <path className="pisau-tengah" d="M47 50V24a10 10 0 0 1 5-11v11h6V13a10 10 0 0 1 5 11V50Z" />
        <g transform="rotate(24 70 60)">
          <path className="pisau-kanan" d="M66 52V20q11 9 11 22V52Z" />
        </g>
      </g>
      <rect x="28" y="48" width="54" height="25" rx="12.5" fill="#F0563F" />
      <g fill="#FFC933">
        <circle cx="41" cy="60.5" r="4" />
        <circle cx="69" cy="60.5" r="4" />
      </g>
    </g>
  </svg>
);
