/** Logika murni tab Stats. */
import { LOKAL, t } from './bahasa';

export interface SampelCpu {
  total: number;
  idle: number;
}

/** Persen CPU dari dua sampel /proc/stat; null kalau selisihnya nggak masuk akal. */
export function persenCpu(lalu: SampelCpu, kini: SampelCpu): number | null {
  const total = kini.total - lalu.total;
  const idle = kini.idle - lalu.idle;
  if (total <= 0 || idle < 0) return null;
  return Math.max(0, Math.min(100, (1 - idle / total) * 100));
}

export function formatAngka(n: number, desimal = 0): string {
  return n.toLocaleString(LOKAL, { maximumFractionDigits: desimal });
}

export function formatDurasi(ms: number): string {
  const detik = Math.max(0, Math.floor(ms / 1000));
  if (detik < 60) return t(`${detik} detik`, `${detik} sec`);
  const menit = Math.floor(detik / 60);
  if (menit < 60) return t(`${menit} menit`, `${menit} min`);
  const jam = formatAngka(Math.floor(menit / 60));
  if (!(menit % 60)) return t(`${jam} jam`, `${jam} h`);
  return t(`${jam} jam ${menit % 60} menit`, `${jam} h ${menit % 60} min`);
}

/** Rentang grafik suhu: ikut datanya, minimal selebar 10 derajat. */
export function rentangSuhu(data: number[]): [number, number] {
  if (data.length === 0) return [30, 40];
  const bawah = Math.min(...data);
  const atas = Math.max(...data);
  if (atas - bawah >= 10) return [bawah, atas];
  const tengah = (bawah + atas) / 2;
  return [tengah - 5, tengah + 5];
}

/** Titik "x,y" buat SVG selebar 100: yang terbaru di kanan, sisanya mundur satu slot. */
export function titikSvg(data: number[], min: number, max: number, slot: number, tinggi: number): string {
  const jarak = 100 / (slot - 1);
  const mulai = 100 - (data.length - 1) * jarak;
  return data
    .map((v, i) => {
      const porsi = Math.max(0, Math.min(1, (v - min) / (max - min)));
      // Sisa 1px di atas dan bawah supaya garis 2px nggak kepotong.
      const y = tinggi - 1 - porsi * (tinggi - 2);
      return `${+(mulai + i * jarak).toFixed(2)},${+y.toFixed(2)}`;
    })
    .join(' ');
}
