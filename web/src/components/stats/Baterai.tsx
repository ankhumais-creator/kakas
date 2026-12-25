import React, { useEffect } from 'react';
import type { AppPackageInfo, DiagBatteryEntry, DiagBatteryResult } from '@shared/rpc';
import { KodokApi, getRpcTarget, isSilentRpcError } from '../../bridge/transport';
import { dozeModeOps } from '../../logic/autopilot';
import { formatAngka, formatDurasi } from '../../logic/stats';
import { DmButton, DmCard, DmSectionHeader } from '../ui/Primitives';
import { BarisApp, Kosong, StatusMuat, TombolSegarkan, type Sumber } from './Bersama';
import { t } from '../../logic/bahasa';

interface BateraiProps {
  sumber: Sumber<DiagBatteryResult>;
  packages: AppPackageInfo[];
  onInspectApp: (app: AppPackageInfo) => void;
  onActionSuccess?: (msg: string) => void;
  onActionError?: (msg: string) => void;
}

const mahTeks = (n: number) => formatAngka(n, n < 10 ? 1 : 0);

function keterangan(e: DiagBatteryEntry) {
  const melek = e.wakelockMs >= 60_000;
  const pisah = e.mah !== null && e.backgroundMah !== null;
  if (!melek && !pisah) return undefined;
  return (
    <>
      {e.mah !== null && e.backgroundMah !== null && (
        <div>{t(<>
          Dibuka {mahTeks(Math.max(0, e.mah - e.backgroundMah))} · Latar belakang {mahTeks(e.backgroundMah)} mAh
        </>, <>In use {mahTeks(Math.max(0, e.mah - e.backgroundMah))} · Background {mahTeks(e.backgroundMah)} mAh</>)}</div>
      )}
      {melek && (
        <div>{t(<>
          Bikin HP melek {formatDurasi(e.wakelockMs)} ({e.wakelockTag}, {formatAngka(e.wakelockCount)}×)
        </>, <>Kept the phone awake {formatDurasi(e.wakelockMs)} ({e.wakelockTag}, {formatAngka(e.wakelockCount)}×)</>)}</div>
      )}
    </>
  );
}

export const Baterai: React.FC<BateraiProps> = ({
  sumber,
  packages,
  onInspectApp,
  onActionSuccess,
  onActionError,
}) => {
  const { data, muatSekali } = sumber;
  useEffect(muatSekali, [muatSekali]);

  const batasi = async (pkg: string, label: string) => {
    try {
      await KodokApi.applyProfile({
        profileId: 'wakelock_lock',
        profileName: t(`Batasi ${label}`, `Limit ${label}`),
        operations: dozeModeOps(pkg, 'restricted', getRpcTarget() !== 'local'),
      });
      onActionSuccess?.(t(`${label} dibatasi di latar belakang.`, `${label} is limited in the background.`));
    } catch (e) {
      if (!isSilentRpcError(e)) onActionError?.(e instanceof Error ? e.message : String(e));
    }
  };

  const health = data?.health;
  const terbesar = Math.max(0, ...(data?.entries.map((e) => e.mah ?? 0) ?? []));
  let sejak: string | undefined;
  if (data && data.onBatteryMs !== null) {
    sejak =
      data.onBatteryMs < 60_000
        ? t('Baru dicas, hitungannya belum banyak.', 'Just charged, so there’s not much to count yet.')
        : t(`Sejak terakhir dicas: ${formatDurasi(data.onBatteryMs)} pakai baterai`, `Since the last charge: ${formatDurasi(data.onBatteryMs)} on battery`) +
          (data.screenOnMs !== null ? t(`, layar nyala ${formatDurasi(data.screenOnMs)}.`, `, screen on ${formatDurasi(data.screenOnMs)}.`) : '.');
  }

  return (
    <div className="space-y-4">
      <DmCard className="space-y-3">
        <DmSectionHeader title={t('Kesehatan baterai', 'Battery health')} right={<TombolSegarkan sumber={sumber} />} />
        <StatusMuat sumber={sumber} />
        {health && (
          <>
            {health.healthPercent !== null && health.fullMah !== null && health.designMah !== null ? (
              <div>
                <div className="font-dot text-3xl text-ink">{health.healthPercent}%</div>
                <p className="mt-1 text-xs leading-relaxed text-muted">{t(<>
                  Terukur {formatAngka(health.fullMah)} dari {formatAngka(health.designMah)} mAh. Ini perkiraan
                  sistem, bukan hasil alat ukur.
                </>, <>Measured {formatAngka(health.fullMah)} of {formatAngka(health.designMah)} mAh. This is the system’s estimate, not a meter reading.</>)}</p>
              </div>
            ) : (
              <p className="text-xs text-muted">{t('HP ini nggak ngasih datanya.', 'This phone doesn’t report it.')}</p>
            )}
            <div className="border-t border-line pt-3">
              <div className="text-xs font-bold text-muted">{t('Cycle', 'Cycles')}</div>
              {health.cycleCount !== null ? (
                <>
                  <div className="font-dot mt-1 text-xl text-ink">{t(<>{formatAngka(health.cycleCount)} kali</>, <>{formatAngka(health.cycleCount)} {health.cycleCount === 1 ? 'cycle' : 'cycles'}</>)}</div>
                  <p className="mt-1 text-xs text-muted">{t('Satu cycle = total pemakaian 100%.', 'One cycle = 100% total battery use.')}</p>
                </>
              ) : (
                <p className="mt-1 text-xs text-muted">{t('HP ini nggak ngasih datanya.', 'This phone doesn’t report it.')}</p>
              )}
            </div>
          </>
        )}
      </DmCard>

      {data && (
        <DmCard className="space-y-3">
          <DmSectionHeader title={t('Boros baterai', 'Battery drain')} subtitle={sejak} />
          {data.entries.length === 0 && <Kosong />}
          <ul className="space-y-4">
            {data.entries.map((e) => {
              const pkg = e.packageName;
              const dilindungi = packages.some((p) => p.packageName === pkg && p.isProtected);
              const persen =
                e.mah !== null && data.drainMah ? ` · ${Math.round((e.mah / data.drainMah) * 100)}%` : '';
              return (
                <BarisApp
                  key={e.uid}
                  packageName={pkg}
                  label={e.label}
                  nilai={e.mah !== null ? `${mahTeks(e.mah)} mAh${persen}` : '-'}
                  porsi={(e.mah ?? 0) / terbesar}
                  keterangan={keterangan(e)}
                  aksi={
                    pkg && !dilindungi ? (
                      <DmButton
                        type="button"
                        size="sm"
                        className="ml-auto shrink-0"
                        onClick={() => void batasi(pkg, e.label)}
                      >
                        {t('Batasi', 'Limit')}
                      </DmButton>
                    ) : undefined
                  }
                  packages={packages}
                  onInspectApp={onInspectApp}
                />
              );
            })}
          </ul>
        </DmCard>
      )}
    </div>
  );
};
