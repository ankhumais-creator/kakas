import {
  type AppPackageInfo,
  type ArtCompileMode,
  type GameDownscaleValue,
  type GameModeValue,
  type ProfileOperation,
  STATIC_PROTECTED_PACKAGES,
} from '@shared/rpc';

export type BloatRiskTier = 'Safe' | 'Moderate' | 'Caution';

export type BloatCategory = 'ads_telemetry' | 'oem_apps' | 'partner_preinstall' | 'oem_services';

export interface BloatwareCatalogItem {
  packageName: string;
  title: string;
  vendor: string;
  risk: BloatRiskTier;
  category: BloatCategory;
  description: string;
}

export interface MatchedBloatwareItem extends BloatwareCatalogItem {
  isEnabled: boolean;
  isUninstalled: boolean;
  isSystem: boolean;
  installedLabel: string;
}

export const BLOATWARE_CATALOG: readonly BloatwareCatalogItem[] = [
  // Safe: telemetry, ad/analytics, partner stubs
  {
    packageName: 'com.miui.analytics',
    title: 'MIUI Analytics',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Layanan telemetri dan pengumpulan metrik penggunaan Xiaomi di background.',
  },
  {
    packageName: 'com.miui.msa.global',
    title: 'MSA (MIUI System Ads)',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Layanan penampil iklan sistem di aplikasi bawaan HyperOS/MIUI.',
  },
  {
    packageName: 'com.miui.systemAdSolution',
    title: 'MIUI System Ad Solution',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Modul iklan sistem pada beberapa varian ROM Xiaomi/MIUI/HyperOS.',
  },
  {
    packageName: 'com.miui.daemon',
    title: 'MIUI Daemon',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Proses background pengumpul statistik performa & log diagnostik.',
  },
  {
    packageName: 'com.miui.hybrid',
    title: 'Quick Apps Service Framework',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Framework Quick Apps yang sering memicu iklan/aplikasi instan di HyperOS.',
  },
  {
    packageName: 'com.miui.hybrid.accessory',
    title: 'Quick Apps Accessory',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Modul pendamping Quick Apps HyperOS.',
  },
  {
    packageName: 'com.miui.android.fashiongallery',
    title: 'Wallpaper Carousel / Glance',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Korsel wallpaper layar kunci berisi feed konten & promosi.',
  },
  {
    packageName: 'com.miui.bugreport',
    title: 'MIUI Feedback / Bug Report',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Pengirim laporan bug dan diagnostik bawaan MIUI/HyperOS.',
  },
  {
    packageName: 'com.facebook.appmanager',
    title: 'Meta App Manager',
    vendor: 'Meta Partner',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: 'Updater background bawaan pabrik untuk aplikasi Meta.',
  },
  {
    packageName: 'com.facebook.services',
    title: 'Meta Services',
    vendor: 'Meta Partner',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: 'Layanan background pendamping aplikasi Meta.',
  },
  {
    packageName: 'com.facebook.system',
    title: 'Meta App Installer',
    vendor: 'Meta Partner',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: 'Stub installer sistem untuk aplikasi Facebook.',
  },
  {
    packageName: 'com.miui.phrase',
    title: 'Frequent Phrases',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'oem_apps',
    description: 'Saran frasa cepat di clipboard/keyboard HyperOS.',
  },
  {
    packageName: 'com.xiaomi.mircs',
    title: 'Xiaomi RCS Service',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'oem_services',
    description: 'Layanan pesan RCS Xiaomi (tidak dipakai jika memakai WhatsApp/SMS standar).',
  },
  {
    packageName: 'com.xiaomi.ugd',
    title: 'Xiaomi UGD',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Komponen utilitas diagnostik/penggunaan Xiaomi di background.',
  },
  {
    packageName: 'com.miui.yellowpage',
    title: 'Yellow Pages',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'oem_apps',
    description: 'Direktori nomor layanan bawaan MIUI/HyperOS.',
  },
  // Moderate: preinstalled apps, cloud sync, cross-device continuity
  {
    packageName: 'com.mi.globalbrowser',
    title: 'Mi Browser',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Browser bawaan Xiaomi (aman dihapus jika sudah memakai Chrome/Firefox).',
  },
  {
    packageName: 'com.miui.player',
    title: 'Mi Music',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Pemutar musik bawaan dengan feed konten online & iklan.',
  },
  {
    packageName: 'com.google.android.videos',
    title: 'Google TV / Videos',
    vendor: 'Google',
    risk: 'Moderate',
    category: 'partner_preinstall',
    description: 'Aplikasi film/TV Google bawaan.',
  },
  {
    packageName: 'com.mxtech.videoplayer.ad',
    title: 'MX Player (Ad)',
    vendor: 'Partner',
    risk: 'Moderate',
    category: 'partner_preinstall',
    description: 'Pemutar video preinstalled dengan modul iklan.',
  },
  {
    packageName: 'cn.wps.moffice_eng',
    title: 'WPS Office',
    vendor: 'Partner',
    risk: 'Moderate',
    category: 'partner_preinstall',
    description: 'Pembaca dokumen bawaan preinstalled.',
  },
  {
    packageName: 'com.miui.cloudbackup',
    title: 'Xiaomi Cloud Backup',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: 'Backup cloud Xiaomi (hapus/bekukan hanya jika tidak memakai Mi Cloud Backup).',
  },
  {
    packageName: 'com.miui.cloudservice',
    title: 'Xiaomi Cloud Service',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: 'Sinkronisasi akun Xiaomi Cloud (jangan hapus jika masih memakai Mi Cloud).',
  },
  {
    packageName: 'com.miui.micloudsync',
    title: 'Mi Cloud Sync',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: 'Sinkronisasi data latar belakang ke Xiaomi Cloud.',
  },
  {
    packageName: 'com.xiaomi.micloud.sdk',
    title: 'Mi Cloud SDK',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: 'Layanan SDK pendukung Xiaomi Cloud.',
  },
  {
    packageName: 'com.miui.mishare.connectivity',
    title: 'Xiaomi Share',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: 'Berbagi file cepat antar HP Xiaomi/POCO.',
  },
  {
    packageName: 'com.xiaomi.mirror',
    title: 'Xiaomi Smart Mirror / Interconnectivity',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: 'Fitur cermin layar dan sinkronisasi ke tablet/PC Xiaomi.',
  },
  {
    packageName: 'com.xiaomi.mi_connect_service',
    title: 'Mi Connect Service',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: 'Layanan konektivitas lintas perangkat HyperOS (berjalan terus di background).',
  },
  {
    packageName: 'com.xiaomi.continuity.sdkapp',
    title: 'Xiaomi Continuity SDK',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: 'Layanan handoff/continuity lintas perangkat Xiaomi.',
  },
  {
    packageName: 'com.xiaomi.discover',
    title: 'Xiaomi System Apps Updater',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Pembaruan otomatis aplikasi sistem Xiaomi.',
  },
  {
    packageName: 'com.xiaomi.aiasst.vision',
    title: 'Xiaomi AI Vision',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: 'Layanan pemrosesan AI visual HyperOS.',
  },
  {
    packageName: 'com.xiaomi.aicr',
    title: 'Xiaomi AI Core',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: 'Layanan latar belakang AI Core HyperOS.',
  },
  {
    packageName: 'com.xiaomi.aiservice',
    title: 'Xiaomi AI Service',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: 'Layanan asisten AI HyperOS.',
  },
  {
    packageName: 'com.miui.vsimcore',
    title: 'Virtual SIM Core',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: 'Dukungan eSIM/roaming virtual Xiaomi.',
  },
  {
    packageName: 'com.miui.compass',
    title: 'Kompas MIUI',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Aplikasi kompas bawaan.',
  },
  {
    packageName: 'com.miui.weather2',
    title: 'Cuaca MIUI / HyperOS',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Aplikasi cuaca bawaan HyperOS dengan iklan/rekomendasi konten.',
  },
  {
    packageName: 'com.miui.qr',
    title: 'Pemindai QR MIUI',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Modul pemindai QR bawaan.',
  },
  {
    packageName: 'com.xiaomi.scanner',
    title: 'Mi Scanner',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Aplikasi scanner dokumen/QR bawaan Xiaomi.',
  },
  {
    packageName: 'com.miui.videoplayer',
    title: 'Mi Video',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Pemutar video bawaan Xiaomi dengan feed streaming & iklan.',
  },
  {
    packageName: 'com.xiaomi.mipicks',
    title: 'GetApps (Mi Picks)',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Toko aplikasi sekunder bawaan Xiaomi/POCO.',
  },
  {
    packageName: 'com.xiaomi.glgm',
    title: 'Xiaomi Games Center',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Portal game bawaan Xiaomi.',
  },
  {
    packageName: 'com.google.android.apps.tachyon',
    title: 'Google Meet (Tachyon)',
    vendor: 'Google',
    risk: 'Moderate',
    category: 'partner_preinstall',
    description: 'Aplikasi panggilan video Google preinstalled.',
  },
  {
    packageName: 'com.google.android.apps.subscriptions.red',
    title: 'Google One',
    vendor: 'Google',
    risk: 'Moderate',
    category: 'partner_preinstall',
    description: 'Aplikasi langganan penyimpanan Google One.',
  },
  {
    packageName: 'com.google.android.apps.youtube.music',
    title: 'YouTube Music',
    vendor: 'Google',
    risk: 'Moderate',
    category: 'partner_preinstall',
    description: 'Pemutar musik YouTube bawaan.',
  },
  {
    packageName: 'com.google.android.feedback',
    title: 'Market Feedback Agent',
    vendor: 'Google',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Agen pengirim umpan balik & laporan crash Google.',
  },
  // Universal OEM & Partner Bloatware
  {
    packageName: 'com.samsung.android.bixby.agent',
    title: 'Samsung Bixby Voice',
    vendor: 'Samsung',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Asisten suara Bixby bawaan perangkat Samsung.',
  },
  {
    packageName: 'com.samsung.android.game.gos',
    title: 'Samsung Game Optimizing Service',
    vendor: 'Samsung',
    risk: 'Caution',
    category: 'oem_services',
    description: 'Layanan pembatas performa/thermal game Samsung GOS.',
  },
  {
    packageName: 'com.samsung.android.arzone',
    title: 'Samsung AR Zone',
    vendor: 'Samsung',
    risk: 'Safe',
    category: 'oem_apps',
    description: 'Aplikasi AR emoji/kamera tambahan Samsung.',
  },
  {
    packageName: 'com.samsung.android.app.spage',
    title: 'Samsung Free / Daily',
    vendor: 'Samsung',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Feed berita/iklan di layar paling kiri Samsung.',
  },
  {
    packageName: 'com.samsung.android.rubin.app',
    title: 'Samsung Customization Service',
    vendor: 'Samsung',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Layanan personalisasi & telemetri kebiasaan Samsung.',
  },
  {
    packageName: 'com.aura.oobe.samsung',
    title: 'Samsung AppCloud',
    vendor: 'Samsung',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Layanan rekomendasi & instalasi aplikasi sponsor Samsung.',
  },
  {
    packageName: 'com.dti.samsung',
    title: 'Digital Turbine Ignite (Samsung)',
    vendor: 'Samsung',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Layanan penginstal aplikasi iklan/partner bawaan.',
  },
  {
    packageName: 'com.heytap.market',
    title: 'Oppo / Realme App Market',
    vendor: 'Oppo/Realme',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Toko aplikasi sekunder bawaan ColorOS/Realme UI.',
  },
  {
    packageName: 'com.heytap.browser',
    title: 'Oppo / Realme Browser',
    vendor: 'Oppo/Realme',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Browser bawaan ColorOS dengan notifikasi feed berita.',
  },
  {
    packageName: 'com.heytap.pictorial',
    title: 'Lockscreen Magazine (Oppo/Realme)',
    vendor: 'Oppo/Realme',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Majalah layar kunci & iklan rekomendasi ColorOS/Realme.',
  },
  {
    packageName: 'com.opos.cs',
    title: 'Hot Apps / Hot Games (Oppo/Realme)',
    vendor: 'Oppo/Realme',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Folder/rekomendasi aplikasi sponsor bawaan ColorOS/Realme.',
  },
  {
    packageName: 'com.nearme.gamecenter',
    title: 'Oppo / Realme Game Center',
    vendor: 'Oppo/Realme',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Portal game bawaan Oppo/Realme.',
  },
  {
    packageName: 'com.finshell.fin',
    title: 'FinShell Pay',
    vendor: 'Oppo/Realme',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Dompet/iklan finansial bawaan ColorOS/Realme.',
  },
  {
    packageName: 'com.coloros.gamespace',
    title: 'ColorOS Game Space',
    vendor: 'Oppo/Realme',
    risk: 'Caution',
    category: 'oem_services',
    description: 'Hub optimasi game bawaan Oppo/Realme.',
  },
  {
    packageName: 'com.vivo.appstore',
    title: 'Vivo V-Appstore',
    vendor: 'Vivo',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Toko aplikasi bawaan FuntouchOS/OriginOS.',
  },
  {
    packageName: 'com.vivo.browser',
    title: 'Vivo Browser',
    vendor: 'Vivo',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Browser bawaan perangkat Vivo.',
  },
  {
    packageName: 'com.vivo.magazine',
    title: 'Vivo Lockscreen Magazine',
    vendor: 'Vivo',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Majalah layar kunci & promosi bawaan Vivo.',
  },
  {
    packageName: 'com.vivo.game',
    title: 'Vivo Game Center',
    vendor: 'Vivo',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Portal game bawaan Vivo.',
  },
  // Transsion (Infinix / Tecno / itel)
  {
    packageName: 'com.transsion.phoenix',
    title: 'Phoenix Browser',
    vendor: 'Transsion/Infinix/Tecno',
    risk: 'Safe',
    category: 'oem_apps',
    description: 'Browser bawaan Infinix/Tecno/itel dengan notifikasi berita & iklan.',
  },
  {
    packageName: 'com.transsion.palmstore',
    title: 'Palm Store',
    vendor: 'Transsion/Infinix/Tecno',
    risk: 'Moderate',
    category: 'oem_apps',
    description: 'Toko aplikasi sekunder bawaan Transsion.',
  },
  {
    packageName: 'com.transsion.plat.appupdate',
    title: 'Transsion App Updater',
    vendor: 'Transsion/Infinix/Tecno',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: 'Updater & promosi aplikasi bawaan Infinix/Tecno/itel.',
  },
  {
    packageName: 'com.afmobi.boomplayer',
    title: 'Boomplay Preinstall',
    vendor: 'Transsion/Infinix/Tecno',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: 'Pemutar musik promosi bawaan Infinix/Tecno/itel.',
  },
  {
    packageName: 'com.booking',
    title: 'Booking.com Preinstall',
    vendor: 'Partner/Universal',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: 'Aplikasi perjalanan promosi pabrikan.',
  },
  {
    packageName: 'com.agoda.mobile.consumer',
    title: 'Agoda Preinstall',
    vendor: 'Partner/Universal',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: 'Aplikasi hotel promosi pabrikan.',
  },
  {
    packageName: 'com.linkedin.android',
    title: 'LinkedIn Preinstall',
    vendor: 'Partner/Universal',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: 'Aplikasi LinkedIn bawaan pabrik.',
  },
  {
    packageName: 'com.opera.browser',
    title: 'Opera Preinstall',
    vendor: 'Partner/Universal',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: 'Browser preinstalled di beberapa ROM Android.',
  },
  {
    packageName: 'com.netflix.partner.activation',
    title: 'Netflix Partner Activation',
    vendor: 'Partner/Universal',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: 'Stub aktivasi Netflix preinstalled di background.',
  },
  // Caution: affects game thermal/FPS throttling or battery saver behavior
  {
    packageName: 'com.xiaomi.joyose',
    title: 'Joyose (Game/Thermal Daemon)',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Caution',
    category: 'oem_services',
    description: 'Mengatur profil performa & limit thermal game. Membekukannya bisa menaikkan panas.',
  },
  {
    packageName: 'com.miui.powerkeeper',
    title: 'MIUI PowerKeeper',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Caution',
    category: 'oem_services',
    description: 'Pengontrol hemat baterai & refresh rate adaptif HyperOS. Berpengaruh ke manajemen baterai.',
  },
];

export type PrivateDnsPresetId = 'adguard' | 'cloudflare' | 'quad9' | 'off' | 'custom';

export const PRIVATE_DNS_PRESETS: Record<
  Exclude<PrivateDnsPresetId, 'custom' | 'off'>,
  { name: string; hostname: string; desc: string }
> = {
  adguard: {
    name: 'AdGuard DNS',
    hostname: 'dns.adguard-dns.com',
    desc: 'Blokir iklan & tracker di seluruh sistem tanpa aplikasi VPN.',
  },
  cloudflare: {
    name: 'Cloudflare 1.1.1.1',
    hostname: '1dot1dot1dot1.cloudflare-dns.com',
    desc: 'Resolver cepat & privat tanpa penyaringan agresif.',
  },
  quad9: {
    name: 'Quad9 Security',
    hostname: 'dns.quad9.net',
    desc: 'Perlindungan DNS terhadap domain malware & phishing.',
  },
};

const HOSTNAME_REGEX =
  /^(?=.{1,253}$)(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/;

export function matchInstalledBloatware(
  packages: AppPackageInfo[],
): MatchedBloatwareItem[] {
  const protectedSet = new Set<string>(STATIC_PROTECTED_PACKAGES);
  const byPkg = new Map(packages.map((p) => [p.packageName, p]));
  const matched: MatchedBloatwareItem[] = [];

  for (const item of BLOATWARE_CATALOG) {
    const installed = byPkg.get(item.packageName);
    if (!installed) continue;
    if (installed.isProtected || protectedSet.has(item.packageName)) continue;
    matched.push({
      ...item,
      isEnabled: installed.isEnabled,
      isUninstalled: Boolean(installed.isUninstalled),
      isSystem: installed.isSystem,
      installedLabel: installed.label,
    });
  }
  return matched;
}

export function buildDebloatOperations(
  packageNames: string[],
  action: 'freeze' | 'uninstall' | 'restore',
  packages?: AppPackageInfo[],
): ProfileOperation[] {
  const protectedSet = new Set<string>(STATIC_PROTECTED_PACKAGES);
  const byPkg = packages ? new Map(packages.map((p) => [p.packageName, p])) : null;
  return packageNames
    .filter((pkg) => action === 'restore' || !protectedSet.has(pkg))
    .map((packageName) => {
      if (action === 'freeze') {
        return { type: 'disable_package', packageName };
      }
      if (action === 'uninstall') {
        return { type: 'uninstall_package', packageName };
      }
      const info = byPkg?.get(packageName);
      if (info?.isUninstalled) {
        return { type: 'install_existing_package', packageName };
      }
      return { type: 'enable_package', packageName };
    });
}

export function buildBackgroundLockOperations(
  packageNames: string[],
): ProfileOperation[] {
  const ops: ProfileOperation[] = [];
  for (const packageName of packageNames) {
    ops.push(
      { type: 'set_standby_bucket', packageName, bucket: 'restricted' },
      { type: 'set_appops', packageName, op: 'RUN_ANY_IN_BACKGROUND', mode: 'ignore' },
      { type: 'set_appops', packageName, op: 'WAKE_LOCK', mode: 'ignore' },
    );
  }
  return ops;
}

export function buildPrivateDnsOperations(
  preset: PrivateDnsPresetId,
  customHostname?: string,
): ProfileOperation[] {
  if (preset === 'off') {
    return [
      {
        type: 'set_setting',
        namespace: 'global',
        key: 'private_dns_mode',
        value: 'off',
      },
    ];
  }

  const hostname =
    preset === 'custom'
      ? (customHostname ?? '').trim().toLowerCase()
      : PRIVATE_DNS_PRESETS[preset].hostname;

  if (!HOSTNAME_REGEX.test(hostname)) {
    throw new Error(`Hostname Private DNS tidak valid: "${hostname}"`);
  }

  return [
    {
      type: 'set_setting',
      namespace: 'global',
      key: 'private_dns_mode',
      value: 'hostname',
    },
    {
      type: 'set_setting',
      namespace: 'global',
      key: 'private_dns_specifier',
      value: hostname,
    },
  ];
}

export function buildAnimationScaleOperations(scale: '0' | '0.25' | '0.5' | '1.0'): ProfileOperation[] {
  return [
    { type: 'set_setting', namespace: 'global', key: 'window_animation_scale', value: scale },
    { type: 'set_setting', namespace: 'global', key: 'transition_animation_scale', value: scale },
    { type: 'set_setting', namespace: 'global', key: 'animator_duration_scale', value: scale },
  ];
}

export function buildArtCompileOperations(
  packageNames: string[],
  mode: ArtCompileMode,
): ProfileOperation[] {
  return packageNames.map((packageName) => ({
    type: 'compile_package',
    packageName,
    mode,
  }));
}

export function buildGameModeOperations(
  packageName: string,
  mode: GameModeValue,
  downscale?: GameDownscaleValue,
): ProfileOperation[] {
  return [
    {
      type: 'set_game_mode',
      packageName,
      mode,
      ...(mode === 'reset' || !downscale ? {} : { downscale }),
    },
  ];
}

export function buildAdTelemetryOperations(
  scope: 'universal' | 'xiaomi_hyperos',
  disable: boolean,
): ProfileOperation[] {
  if (scope === 'xiaomi_hyperos') {
    return [
      {
        type: 'set_setting',
        namespace: 'global',
        key: 'personalized_ad_enabled',
        value: disable ? '0' : '2',
      },
    ];
  }
  return [
    {
      type: 'set_setting',
      namespace: 'global',
      key: 'network_recommendations_enabled',
      value: disable ? '0' : '1',
    },
  ];
}

export interface QuickAdCleanOptions {
  packages: AppPackageInfo[];
  isMiuiOrHyperOs: boolean;
  includePrivateDns: boolean;
  dnsPreset?: PrivateDnsPresetId;
  customDnsHostname?: string;
  includeSystemFlags: boolean;
  adPackageAction: 'uninstall' | 'freeze';
  selectedAdPackages?: string[];
}

export interface QuickAdCleanPlan {
  operations: ProfileOperation[];
  adPackages: MatchedBloatwareItem[];
  dnsIncluded: boolean;
  flagsIncluded: boolean;
}

export function buildQuickAdCleanOperations(options: QuickAdCleanOptions): QuickAdCleanPlan {
  const operations: ProfileOperation[] = [];
  const matchedAds = matchInstalledBloatware(options.packages).filter(
    (item) => item.category === 'ads_telemetry' && item.isEnabled && !item.isUninstalled,
  );
  const selectedSet = options.selectedAdPackages ? new Set(options.selectedAdPackages) : null;
  const targetAds = selectedSet
    ? matchedAds.filter((item) => selectedSet.has(item.packageName))
    : matchedAds;

  let dnsIncluded = false;
  if (options.includePrivateDns) {
    operations.push(
      ...buildPrivateDnsOperations(options.dnsPreset ?? 'adguard', options.customDnsHostname),
    );
    dnsIncluded = true;
  }

  let flagsIncluded = false;
  if (options.includeSystemFlags) {
    operations.push(...buildAdTelemetryOperations('universal', true));
    if (options.isMiuiOrHyperOs) {
      operations.push(...buildAdTelemetryOperations('xiaomi_hyperos', true));
    }
    flagsIncluded = true;
  }

  if (targetAds.length > 0) {
    operations.push(
      ...buildDebloatOperations(
        targetAds.map((t) => t.packageName),
        options.adPackageAction,
      ),
    );
  }

  return {
    operations,
    adPackages: targetAds,
    dnsIncluded,
    flagsIncluded,
  };
}
