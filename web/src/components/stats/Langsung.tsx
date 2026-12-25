import React, { useEffect, useState } from 'react';
import { Activity, BatteryCharging, Cpu, Flame, HardDrive, MemoryStick, PackageX } from 'lucide-react';
import type { DiagLiveResult, DiagnosticsMetricsResult } from '@shared/rpc';
import { KodokApi, isSilentRpcError } from '../../bridge/transport';
import { computeDiagnosticsDelta } from '../../logic/dumbphone';
import { formatBytes } from '../../logic/installer';
import { formatAngka, persenCpu, rentangSuhu, titikSvg, type SampelCpu } from '../../logic/stats';
import { DmBadge, DmButton, DmCard } from '../ui/Primitives';
import { Batang } from './Bersama';

const JEDA_MS = 3000;
/** 60 titik x 3 detik = 3 menit. */
const SLOT = 60;
const TINGGI = 48;

const STATUS_BATERAI: Record<string, string> = {
  Charging: 'Lagi dicas',
  Discharging: 'Lagi dipakai',
  'Not charging': 'Nggak ngecas',
  Full: 'Penuh',
};

interface Riwayat {
  cpu: number[];
  ram: number[];
  suhu: number[];
}

const tambah = (data: number[], nilai: number) => [...data, nilai].slice(-SLOT);

/** Ambil `diag.live` berulang selama komponen tampil dan halaman kelihatan. */
function usePantauan() {
  const [live, setLive] = useState<DiagLiveResult | null>(null);
  const [riwayat, setRiwayat] = useState<Riwayat>({ cpu: [], ram: [], suhu: [] });
  const [berhenti, setBerhenti] = useState(false);

  useEffect(() => {
    if (berhenti) return;
    let mati = false;
    let sedang = false;
    let gagal = 0;
    let lalu: SampelCpu | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const ambil = async () => {
      sedang = true;
      try {
        const res = await KodokApi.diagLive();
        if (mati) return;
        gagal = 0;
        const kini =
          res.cpuTotal !== null && res.cpuIdle !== null ? { total: res.cpuTotal, idle: res.cpuIdle } : null;
        const cpu = lalu && kini ? persenCpu(lalu, kini) : null;
        lalu = kini;
        const { usedMb, totalMb } = res.memory;
        setLive(res);
        setRiwayat((r) => ({
          cpu: cpu === null ? r.cpu : tambah(r.cpu, cpu),
          ram: totalMb > 0 ? tambah(r.ram, (usedMb / totalMb) * 100) : r.ram,
          suhu: tambah(r.suhu, res.thermal.maxTempC ?? res.battery.tempC),
        }));
      } catch (e) {
        if (mati) return;
        if (!isSilentRpcError(e) && ++gagal >= 3) {
          setBerhenti(true);
          return;
        }
      } finally {
        sedang = false;
      }
      // Dijadwalkan setelah selesai, jadi panggilan nggak menumpuk.
      if (document.visibilityState === 'visible') timer = setTimeout(() => void ambil(), JEDA_MS);
    };

    const saatTampil = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'visible' && !sedang) void ambil();
    };
    document.addEventListener('visibilitychange', saatTampil);
    saatTampil();

    return () => {
      mati = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', saatTampil);
    };
  }, [berhenti]);

  return { live, riwayat, berhenti, lanjut: () => setBerhenti(false) };
}

interface KartuGrafikProps {
  judul: string;
  icon: React.ReactNode;
  data: number[];
  min: number;
  max: number;
  satuan: string;
  children?: React.ReactNode;
}

const KartuGrafik: React.FC<KartuGrafikProps> = ({ judul, icon, data, min, max, satuan, children }) => {
  const teks = (v: number | undefined) => (v === undefined ? '...' : `${formatAngka(v)}${satuan}`);
  const garis = titikSvg(data, min, max, SLOT, TINGGI);
  return (
    <DmCard className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-bold text-muted">
            {icon}
            <span>{judul}</span>
          </div>
          <div className="mt-1 text-[11px] text-muted">
            Tertinggi {teks(data.length ? Math.max(...data) : undefined)}
          </div>
        </div>
        <div className="font-dot text-2xl text-ink">{teks(data.at(-1))}</div>
      </div>
      <svg viewBox={`0 0 100 ${TINGGI}`} preserveAspectRatio="none" className="h-12 w-full" aria-hidden="true">
        {data.length > 1 && (
          <>
            <polygon
              points={`${garis} 100,${TINGGI} ${garis.split(',')[0]},${TINGGI}`}
              fill="var(--color-brand)"
              fillOpacity={0.12}
            />
            <polyline
              points={garis}
              fill="none"
              stroke="var(--color-brand)"
              strokeWidth={2}
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}
      </svg>
      {children}
    </DmCard>
  );
};

interface LangsungProps {
  metrics: DiagnosticsMetricsResult;
  baseline: DiagnosticsMetricsResult | null;
}

export const Langsung: React.FC<LangsungProps> = ({ metrics, baseline }) => {
  const { live, riwayat, berhenti, lanjut } = usePantauan();
  const delta = baseline ? computeDiagnosticsDelta(baseline, metrics) : null;
  const memory = live?.memory ?? metrics.memory;
  const battery = live?.battery ?? metrics.battery;
  const thermal = live?.thermal ?? metrics.thermal;
  const storage = metrics.storage;
  const [suhuMin, suhuMax] = rentangSuhu(riwayat.suhu);

  return (
    <div className="space-y-4">
      {delta && (
        <DmCard tone="lime">
          <div className="mb-2 flex items-center gap-2">
            <Activity className="h-4 w-4 text-brand-ink" />
            <span className="font-dot text-sm text-brand-ink">Perbandingan sebelum vs sesudah mode</span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-2xl border border-line bg-well p-2.5">
              <div className="text-[11px] text-muted">RAM bebas</div>
              <div className="font-dot mt-1 text-sm text-brand-ink">
                {delta.availableRamDeltaMb >= 0 ? '+' : ''}
                {delta.availableRamDeltaMb} MB
              </div>
            </div>
            <div className="rounded-2xl border border-line bg-well p-2.5">
              <div className="text-[11px] text-muted">App beku</div>
              <div className="font-dot mt-1 text-sm text-ink">
                {delta.disabledPackagesDelta >= 0 ? '+' : ''}
                {delta.disabledPackagesDelta}
              </div>
            </div>
            <div className="rounded-2xl border border-line bg-well p-2.5">
              <div className="text-[11px] text-muted">Suhu baterai</div>
              <div className="font-dot mt-1 text-sm text-ink">
                {delta.batteryTempDeltaC >= 0 ? '+' : ''}
                {delta.batteryTempDeltaC}°C
              </div>
            </div>
          </div>
        </DmCard>
      )}

      {berhenti && (
        <DmCard tone="amber" className="flex items-center justify-between gap-3">
          <span className="text-xs text-warn-ink">
            Pantauan berhenti. Cek sambungan ADB, lalu pencet Lanjut.
          </span>
          <DmButton type="button" size="sm" className="shrink-0" onClick={lanjut}>
            Lanjut
          </DmButton>
        </DmCard>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KartuGrafik
          judul="CPU"
          icon={<Cpu className="h-4 w-4 text-brand-ink" />}
          data={riwayat.cpu}
          min={0}
          max={100}
          satuan="%"
        >
          {live && live.cpuTotal === null && (
            <div className="text-[11px] text-muted">HP ini nggak ngasih datanya.</div>
          )}
        </KartuGrafik>
        <KartuGrafik
          judul="RAM"
          icon={<MemoryStick className="h-4 w-4 text-brand-ink" />}
          data={riwayat.ram}
          min={0}
          max={100}
          satuan="%"
        >
          <div className="text-[11px] text-muted">
            Bebas {formatAngka(memory.availableMb)} dari {formatAngka(memory.totalMb)} MB
          </div>
        </KartuGrafik>
        <KartuGrafik
          judul="Suhu terpanas"
          icon={<Flame className="h-4 w-4 text-warn-ink" />}
          data={riwayat.suhu}
          min={suhuMin}
          max={suhuMax}
          satuan="°C"
        >
          <DmBadge tone={thermal.status === 'NONE' ? 'ok' : 'amber'}>
            {thermal.status === 'NONE' ? 'Normal' : thermal.status}
          </DmBadge>
        </KartuGrafik>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <DmCard>
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-bold text-muted">
              <BatteryCharging className="h-4 w-4 text-brand-ink" />
              <span>Baterai</span>
            </span>
            <span className="font-dot text-sm text-ink">{battery.level}%</span>
          </div>
          <div className="mt-2 text-xs text-ink-2">
            Status: <strong className="text-ink">{STATUS_BATERAI[battery.status] ?? 'Nggak diketahui'}</strong>
          </div>
          <div className="mt-1 text-[11px] text-muted">
            Suhu {formatAngka(battery.tempC, 1)}°C · Tegangan {formatAngka(battery.voltageMv)} mV
          </div>
        </DmCard>

        <DmCard>
          <div className="flex items-center gap-1.5 text-xs font-bold text-muted">
            <HardDrive className="h-4 w-4 text-brand-ink" />
            <span>Penyimpanan</span>
          </div>
          {storage ? (
            <div className="mt-2 space-y-2">
              <div className="text-xs text-ink-2">
                Sisa <strong className="text-ink">{formatBytes(storage.freeBytes)}</strong> dari{' '}
                {formatBytes(storage.totalBytes)}
              </div>
              <Batang porsi={(storage.totalBytes - storage.freeBytes) / storage.totalBytes} />
            </div>
          ) : (
            <div className="mt-2 text-xs text-muted">HP ini nggak ngasih datanya.</div>
          )}
        </DmCard>

        <DmCard className="sm:col-span-2">
          <div className="flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 font-bold text-muted">
              <PackageX className="h-4 w-4 text-brand-ink" />
              <span>Paket &amp; tampilan</span>
            </span>
            <DmBadge tone="neutral">{metrics.packages.disabledCount} beku</DmBadge>
          </div>
          <div className="mt-2 text-xs text-ink-2">
            Total paket: {metrics.packages.total} ({metrics.packages.userTotal} app user)
          </div>
          <div className="mt-1 text-[11px] text-muted">
            Monokrom: {metrics.settings.daltonizerEnabled === '1' ? 'aktif' : 'mati'} · Animasi:{' '}
            {metrics.settings.windowAnimationScale ?? '1.0'}x
          </div>
        </DmCard>
      </div>
    </div>
  );
};
