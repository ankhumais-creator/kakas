import { PASANGAN } from '../situs/alihan';
import { bahasa } from './bahasa';

/** Halaman kodokapp.com sesuai bahasa aplikasi. Yang tidak berpasangan (mis. unduhan) tetap. */
export function tautanSitus(alamat: string): string {
  if (bahasa !== 'en') return alamat;
  const u = new URL(alamat);
  const en = PASANGAN[u.pathname];
  if (en) u.pathname = en;
  return u.toString();
}
