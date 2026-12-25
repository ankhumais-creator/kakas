import React from 'react';
import { cn } from './Primitives';

export const Switch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}> = ({ checked, onChange, disabled, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={(e) => {
      e.stopPropagation();
      onChange(!checked);
    }}
    className={cn(
      'relative h-6 w-11 shrink-0 rounded-full border transition disabled:pointer-events-none disabled:opacity-45',
      checked ? 'border-ok bg-ok' : 'border-line-strong bg-line-strong',
    )}
  >
    <span
      className={cn(
        'absolute top-0.5 rounded-full transition-all',
        checked ? 'left-[22px] bg-white' : 'left-0.5 bg-white',
      )}
      style={{ height: 18, width: 18 }}
    />
  </button>
);
