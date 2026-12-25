import React from 'react';
import { AnimatePresence } from 'framer-motion';
import * as m from 'framer-motion/m';
import { X } from 'lucide-react';
import { DmBadge, cn } from './BasicPrimitives';
import { t } from '../../logic/bahasa';

export * from './BasicPrimitives';

interface DmBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  badge?: string;
  tone?: 'default' | 'red' | 'lime' | 'ok' | 'amber';
  children: React.ReactNode;
  footer?: React.ReactNode;
  /** Gaya latar lembar, mis. dibatasi ke area di atas keyboard. */
  bingkai?: React.CSSProperties;
}

export const DmBottomSheet: React.FC<DmBottomSheetProps> = ({
  open,
  onClose,
  title,
  badge,
  tone = 'default',
  children,
  footer,
  bingkai,
}) => {
  const borderClass =
    tone === 'red'
      ? 'border-danger/50'
      : tone === 'lime'
        ? 'border-brand/50'
        : tone === 'ok'
          ? 'border-ok/50'
          : tone === 'amber'
            ? 'border-warn'
            : 'border-line';

  return (
    <AnimatePresence>
      {open && (
        <m.div
          className="fixed inset-0 z-50 flex items-end justify-center bg-scrim/60 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          style={bingkai}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <m.div
            role="dialog"
            aria-modal="true"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'max-h-full w-full max-w-md overflow-y-auto rounded-t-3xl border border-b-0 bg-surface p-5 shadow-[0_-8px_32px_rgba(20,66,84,0.18)] sm:rounded-3xl sm:border-b',
              borderClass,
            )}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-line-strong sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div>
                {badge && (
                  <DmBadge
                    tone={
                      tone === 'red'
                        ? 'red'
                        : tone === 'lime'
                          ? 'lime'
                          : tone === 'ok'
                            ? 'ok'
                            : tone === 'amber'
                              ? 'amber'
                              : 'neutral'
                    }
                    className="mb-1.5"
                  >
                    {badge}
                  </DmBadge>
                )}
                <h3 className="font-dot text-base text-ink">{title}</h3>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={t('Tutup dialog', 'Close dialog')}
                className="relative rounded-full bg-sunken p-1.5 text-muted transition after:absolute after:-inset-2 hover:bg-line hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 text-xs leading-relaxed text-ink-2">{children}</div>
            {footer && <div className="mt-4 flex gap-2">{footer}</div>}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
};
