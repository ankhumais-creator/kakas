import React from 'react';
import { AppIcon } from './AppIcon';
import { DmButton, LiteBottomSheet } from './ui/KartuPrimitives';
import { t } from '../logic/bahasa';

export interface ConfirmAppItem {
  packageName: string;
  label: string;
  subtitle?: string;
}

interface ConfirmAppsSheetProps {
  open: boolean;
  title: string;
  badge: string;
  tone?: 'default' | 'red' | 'lime' | 'brand' | 'ok' | 'amber';
  description: React.ReactNode;
  apps: ConfirmAppItem[];
  extraLines?: string[];
  confirmLabel: string;
  confirmVariant?: 'primary' | 'danger' | 'amber';
  busy?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export const ConfirmAppsSheet: React.FC<ConfirmAppsSheetProps> = ({
  open,
  title,
  badge,
  tone = 'amber',
  description,
  apps,
  extraLines,
  confirmLabel,
  confirmVariant = 'primary',
  busy = false,
  onClose,
  onConfirm,
}) => (
  <LiteBottomSheet
    open={open}
    onClose={onClose}
    title={title}
    badge={badge}
    tone={tone}
    footer={
      <>
        <DmButton type="button" variant="secondary" className="flex-1" onClick={onClose}>
          {t('Batal', 'Cancel')}
        </DmButton>
        <DmButton
          type="button"
          variant={confirmVariant}
          className="flex-1"
          disabled={busy}
          onClick={onConfirm}
        >
          {confirmLabel}
        </DmButton>
      </>
    }
  >
    <div className="space-y-3">
      <div className="text-[13px] leading-relaxed text-ink-2">{description}</div>

      {extraLines && extraLines.length > 0 && (
        <ul className="space-y-1 rounded-2xl border border-line bg-well p-3 text-xs text-brand-ink">
          {extraLines.map((line) => (
            <li key={line}>• {line}</li>
          ))}
        </ul>
      )}

      {apps.length > 0 && (
        <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-2xl border border-line bg-sunken p-2">
          {apps.map((app) => (
            <div
              key={app.packageName}
              className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-2.5 py-2"
            >
              <AppIcon packageName={app.packageName} label={app.label} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-semibold text-ink">{app.label}</div>
                <code className="block truncate text-[11px] text-muted">
                  {app.subtitle || app.packageName}
                </code>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  </LiteBottomSheet>
);
