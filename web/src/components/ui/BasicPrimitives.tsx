import React from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// 'lime' = sorotan merek (pink). 'ok' = sukses / terhubung / aman (hijau).
export type DmTone = 'default' | 'lime' | 'ok' | 'red' | 'amber' | 'muted';

interface DmCardProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: DmTone;
  dashed?: boolean;
}

const CARD_TONES: Record<DmTone, string> = {
  default: 'border-line bg-surface',
  lime: 'border-brand/40 bg-brand-tint',
  ok: 'border-ok/40 bg-ok-tint',
  red: 'border-danger/40 bg-danger-tint',
  amber: 'border-warn/60 bg-warn-tint',
  muted: 'border-line bg-sunken',
};

export const DmCard: React.FC<DmCardProps> = ({
  tone = 'default',
  dashed = false,
  className,
  children,
  ...rest
}) => {
  return (
    <div
      className={cn(
        'rounded-3xl border p-4',
        dashed
          ? 'border-dashed border-line-strong'
          : 'border-solid shadow-[0_6px_20px_rgba(20,66,84,0.08)]',
        CARD_TONES[tone],
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
};

interface DmSectionHeaderProps {
  /** Dipertahankan agar pemanggil lama tetap valid; tidak lagi ditampilkan. */
  index?: string;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  className?: string;
}

export const DmSectionHeader: React.FC<DmSectionHeaderProps> = ({
  title,
  subtitle,
  right,
  className,
}) => {
  return (
    <div className={cn('flex items-start justify-between gap-3', className)}>
      <div className="min-w-0">
        <h2 className="font-dot text-sm text-ink sm:text-base">{title}</h2>
        {subtitle && (
          <p className="mt-1 text-xs leading-relaxed text-muted">{subtitle}</p>
        )}
      </div>
      {right && <div className="shrink-0">{right}</div>}
    </div>
  );
};

type BadgeTone = 'neutral' | 'lime' | 'ok' | 'red' | 'amber' | 'outline';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'border-line bg-sunken text-ink-2',
  lime: 'border-brand/30 bg-brand-tint text-brand-ink',
  ok: 'border-ok/30 bg-ok-tint text-ok-ink',
  red: 'border-danger/30 bg-danger-tint text-danger-ink',
  amber: 'border-warn/60 bg-warn-tint text-warn-ink',
  outline: 'border-line-strong bg-transparent text-muted',
};

interface DmBadgeProps {
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}

export const DmBadge: React.FC<DmBadgeProps> = ({
  tone = 'neutral',
  children,
  className,
}) => (
  <span
    className={cn(
      'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold leading-snug',
      BADGE_TONES[tone],
      className,
    )}
  >
    {children}
  </span>
);

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'amber';

// Tombol datar: warna solid, tanpa gradien/bayangan; hover = warna lebih gelap.
const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'border border-brand bg-brand text-on-brand hover:border-brand-hover hover:bg-brand-hover',
  secondary: 'border border-line bg-sunken text-ink hover:bg-line',
  danger: 'border border-danger bg-danger text-white hover:border-danger-hover hover:bg-danger-hover',
  amber: 'border border-warn bg-warn text-warn-ink hover:bg-warn/80',
  ghost: 'border border-line bg-transparent text-muted hover:bg-sunken hover:text-ink',
};

interface DmButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
}

export const DmButton: React.FC<DmButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  className,
  children,
  ...rest
}) => {
  const sizeCls =
    size === 'sm'
      ? 'px-3 py-1.5 text-xs rounded-xl'
      : size === 'lg'
        ? 'px-5 py-3 text-sm rounded-2xl'
        : 'px-4 py-2.5 text-[13px] rounded-xl';
  return (
    <button
      className={cn(
        'kodok-btn-spring inline-flex items-center justify-center gap-2 font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:pointer-events-none disabled:opacity-45',
        sizeCls,
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
};
