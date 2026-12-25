import React from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Check, X } from 'lucide-react';
import { t } from '../../logic/bahasa';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type DmTone = 'default' | 'brand' | 'ok' | 'info' | 'red' | 'amber' | 'muted';

interface DmCardProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: DmTone;
  dashed?: boolean;
}

const CARD_TONES: Record<DmTone, string> = {
  default: 'border-line bg-surface',
  brand: 'border-brand/30 bg-brand-tint',
  ok: 'border-ok/35 bg-ok-tint',
  info: 'border-info/35 bg-info-tint',
  red: 'border-danger/35 bg-danger-tint',
  amber: 'border-warn/60 bg-warn-tint',
  muted: 'border-line bg-sunken',
};

export const DmCard: React.FC<DmCardProps> = ({
  tone = 'default',
  dashed = false,
  className,
  children,
  ...rest
}) => (
  <div
    className={cn(
      'rounded-3xl border p-4 shadow-[0_6px_20px_rgba(20,66,84,0.08)]',
      dashed ? 'border-dashed' : 'border-solid',
      CARD_TONES[tone],
      className,
    )}
    {...rest}
  >
    {children}
  </div>
);

interface DmSectionHeaderProps {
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
}) => (
  <div className={cn('flex items-start justify-between gap-3', className)}>
    <div className="min-w-0">
      <h2 className="font-dot text-base leading-snug text-ink">{title}</h2>
      {subtitle && (
        <p className="mt-1 text-xs leading-relaxed text-muted">{subtitle}</p>
      )}
    </div>
    {right && <div className="shrink-0">{right}</div>}
  </div>
);

type BadgeTone = 'neutral' | 'brand' | 'ok' | 'info' | 'red' | 'amber' | 'outline';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'border-line bg-well text-ink-2',
  brand: 'border-brand/30 bg-brand-tint text-brand-ink',
  ok: 'border-ok/35 bg-ok-tint text-ok-ink',
  info: 'border-info/35 bg-info-tint text-info-ink',
  red: 'border-danger/35 bg-danger-tint text-danger-ink',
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
      'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold leading-4',
      BADGE_TONES[tone],
      className,
    )}
  >
    {children}
  </span>
);

/** Label ramah untuk tingkat risiko katalog (nilai aslinya tetap Safe/Moderate/Caution). */
export const RISK_LABEL: Record<string, string> = {
  Safe: t('Aman', 'Safe'),
  Moderate: t('Sedang', 'Moderate'),
  Caution: t('Hati-hati', 'Caution'),
};

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'amber';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-brand text-on-brand hover:bg-brand-hover',
  secondary: 'bg-brand-tint text-brand-ink hover:bg-line',
  danger: 'bg-danger text-on-brand hover:bg-danger-hover',
  amber: 'bg-warn text-warn-ink hover:brightness-95',
  ghost: 'bg-sunken text-ink-2 hover:bg-line hover:text-ink',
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
      ? 'px-3.5 py-1.5 text-xs rounded-full'
      : size === 'lg'
        ? 'px-5 py-3 text-sm rounded-2xl'
        : 'px-4 py-2.5 text-[13px] rounded-2xl';
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 font-bold transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-45',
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

interface DmChipProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
}

/** Chip bulat untuk filter / pilihan mode. */
export const DmChip: React.FC<DmChipProps> = ({
  active = false,
  className,
  children,
  ...rest
}) => (
  <button
    type="button"
    aria-pressed={active}
    className={cn(
      'shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition active:scale-[0.98]',
      active
        ? 'bg-brand text-on-brand hover:bg-brand-hover'
        : 'bg-sunken text-ink-2 hover:bg-line',
      className,
    )}
    {...rest}
  >
    {children}
  </button>
);

/** Penanda centang bulat untuk baris yang bisa dipilih. */
export const DmCheck: React.FC<{ checked: boolean }> = ({ checked }) => (
  <div
    className={cn(
      'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 transition',
      checked
        ? 'border-brand bg-brand text-on-brand'
        : 'border-line-strong bg-surface text-transparent',
    )}
  >
    <Check className="h-3.5 w-3.5 stroke-[3]" />
  </div>
);

interface LiteBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  badge?: string;
  tone?: 'default' | 'red' | 'lime' | 'brand' | 'ok' | 'amber';
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export const LiteBottomSheet: React.FC<LiteBottomSheetProps> = ({
  open,
  onClose,
  title,
  badge,
  tone = 'default',
  children,
  footer,
}) => {
  if (!open) return null;

  const borderClass =
    tone === 'red'
      ? 'border-danger/40'
      : tone === 'lime' || tone === 'brand'
        ? 'border-brand/40'
        : tone === 'ok'
          ? 'border-ok/40'
          : tone === 'amber'
            ? 'border-warn/70'
            : 'border-line';

  const badgeTone: BadgeTone =
    tone === 'red'
      ? 'red'
      : tone === 'lime' || tone === 'brand'
        ? 'brand'
        : tone === 'ok'
          ? 'ok'
          : tone === 'amber'
            ? 'amber'
            : 'neutral';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-scrim/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-[28px] border border-b-0 bg-surface p-5 shadow-[0_-8px_32px_rgba(20,66,84,0.16)] sm:rounded-3xl sm:border-b',
          borderClass,
        )}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line sm:hidden" />
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {badge && (
              <DmBadge tone={badgeTone} className="mb-1.5">
                {badge}
              </DmBadge>
            )}
            <h3 className="font-dot text-lg leading-snug text-ink">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('Tutup dialog', 'Close dialog')}
            className="shrink-0 rounded-full bg-sunken p-2 text-muted transition hover:bg-line hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-3 text-[13px] leading-relaxed text-ink-2">{children}</div>
        {footer && <div className="mt-4 flex gap-2">{footer}</div>}
      </div>
    </div>
  );
};
