import type { AppCategory } from '@shared/rpc';
import { t } from './bahasa';

const LABEL: Record<AppCategory | 'Semua', string> = {
  Semua: t('Semua', 'All'),
  Sosmed: t('Sosmed', 'Social'),
  Video: 'Video',
  Game: t('Game', 'Games'),
  Browser: 'Browser',
  Chat: 'Chat',
  Belanja: t('Belanja', 'Shopping'),
  Utilitas: t('Utilitas', 'Utilities'),
  Sistem: t('Sistem', 'System'),
};

/** Label untuk ditampilkan. Nilai AppCategory sendiri tetap. */
export const labelKategori = (k: AppCategory | 'Semua'): string => LABEL[k] ?? k;
