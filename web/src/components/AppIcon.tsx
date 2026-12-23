import React, { useState } from 'react';
import { getKodokTransport } from '../bridge/transport';
import { cn } from './ui/KartuPrimitives';

interface AppIconProps {
  packageName: string;
  label: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-8 w-8 rounded-xl text-[11px]',
  md: 'h-10 w-10 rounded-[14px] text-xs',
  lg: 'h-14 w-14 rounded-[20px] text-base',
};

function pickAccentClass(pkg: string): string {
  const sum = pkg.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const palette = [
    'border-brand/35 bg-brand-tint text-brand-ink',
    'border-warn/35 bg-warn-tint text-warn-ink',
    'border-info/35 bg-info-tint text-info-ink',
    'border-line-strong bg-well text-ink',
  ];
  return palette[sum % palette.length];
}

export const AppIcon: React.FC<AppIconProps> = ({
  packageName,
  label,
  size = 'md',
  className,
}) => {
  const [failed, setFailed] = useState(false);
  const isNative = getKodokTransport().isNative;
  const initials = (label || packageName)
    .replace(/[^a-zA-Z0-9 ]/g, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('') || '?';

  if (!isNative || failed) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          'font-dot flex shrink-0 items-center justify-center border font-bold select-none',
          SIZE_CLASSES[size],
          pickAccentClass(packageName),
          className,
        )}
      >
        {initials}
      </div>
    );
  }

  return (
    <img
      src={`/app-icon/${encodeURIComponent(packageName)}.png`}
      alt={label}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn(
        'shrink-0 border border-line bg-well object-cover',
        SIZE_CLASSES[size],
        className,
      )}
    />
  );
};
