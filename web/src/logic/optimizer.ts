import {
  type AppPackageInfo,
  type ArtCompileMode,
  type GameDownscaleValue,
  type GameModeValue,
  type ProfileOperation,
  STATIC_PROTECTED_PACKAGES,
} from '@shared/rpc';
import { t } from './bahasa';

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
    description: t('Layanan pengumpul data pemakaian Xiaomi di background.', 'Xiaomi background service that collects usage data.'),
  },
  {
    packageName: 'com.miui.msa.global',
    title: 'MSA (MIUI System Ads)',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Layanan yang nampilin iklan sistem di aplikasi bawaan HyperOS/MIUI.', 'Shows system ads inside HyperOS/MIUI preinstalled apps.'),
  },
  {
    packageName: 'com.miui.systemAdSolution',
    title: 'MIUI System Ad Solution',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Modul iklan sistem di beberapa varian ROM Xiaomi/MIUI/HyperOS.', 'System ad module on some Xiaomi/MIUI/HyperOS ROM versions.'),
  },
  {
    packageName: 'com.miui.daemon',
    title: 'MIUI Daemon',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Proses background pengumpul statistik performa & log diagnostik.', 'Background process that collects performance stats and diagnostic logs.'),
  },
  {
    packageName: 'com.miui.hybrid',
    title: 'Quick Apps Service Framework',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Quick Apps yang sering bikin muncul iklan atau aplikasi instan di HyperOS.', 'Quick Apps, which often triggers ads or instant apps on HyperOS.'),
  },
  {
    packageName: 'com.miui.hybrid.accessory',
    title: 'Quick Apps Accessory',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Modul pendamping Quick Apps HyperOS.', 'Companion module for HyperOS Quick Apps.'),
  },
  {
    packageName: 'com.miui.android.fashiongallery',
    title: 'Wallpaper Carousel / Glance',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Wallpaper Carousel di layar kunci, isinya feed konten & promo.', 'Lock screen wallpaper carousel with a content and promo feed.'),
  },
  {
    packageName: 'com.miui.bugreport',
    title: 'MIUI Feedback / Bug Report',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Layanan bawaan MIUI/HyperOS buat ngirim laporan bug & diagnostik.', 'Sends built-in MIUI/HyperOS bug reports and diagnostics.'),
  },
  {
    packageName: 'com.facebook.appmanager',
    title: 'Meta App Manager',
    vendor: 'Meta Partner',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: t('Updater background bawaan pabrik buat aplikasi Meta.', 'Factory-installed background updater for Meta apps.'),
  },
  {
    packageName: 'com.facebook.services',
    title: 'Meta Services',
    vendor: 'Meta Partner',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: t('Layanan background pendamping aplikasi Meta.', 'Background service that supports Meta apps.'),
  },
  {
    packageName: 'com.facebook.system',
    title: 'Meta App Installer',
    vendor: 'Meta Partner',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: t('Installer bawaan sistem buat aplikasi Facebook.', 'Preinstalled system installer for Facebook apps.'),
  },
  {
    packageName: 'com.miui.phrase',
    title: 'Frequent Phrases',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'oem_apps',
    description: t('Saran frasa cepat di clipboard/keyboard HyperOS.', 'Quick phrase suggestions in the HyperOS clipboard/keyboard.'),
  },
  {
    packageName: 'com.xiaomi.mircs',
    title: 'Xiaomi RCS Service',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'oem_services',
    description: t('Layanan pesan RCS Xiaomi (nggak dipakai kalau pakai WhatsApp/SMS biasa).', 'Xiaomi RCS messaging service (unused if you stick to WhatsApp or regular SMS).'),
  },
  {
    packageName: 'com.xiaomi.ugd',
    title: 'Xiaomi UGD',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Komponen background Xiaomi buat diagnostik & data pemakaian.', 'Xiaomi background utility for diagnostics and usage data.'),
  },
  {
    packageName: 'com.miui.yellowpage',
    title: 'Yellow Pages',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Safe',
    category: 'oem_apps',
    description: t('Direktori nomor layanan bawaan MIUI/HyperOS.', 'Built-in MIUI/HyperOS directory of service numbers.'),
  },
  // Moderate: preinstalled apps, cloud sync, cross-device continuity
  {
    packageName: 'com.mi.globalbrowser',
    title: 'Mi Browser',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Browser bawaan Xiaomi (aman dihapus kalau sudah pakai Chrome/Firefox).', 'Xiaomi’s built-in browser (safe to remove if you already use Chrome/Firefox).'),
  },
  {
    packageName: 'com.miui.player',
    title: 'Mi Music',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Pemutar musik bawaan dengan feed konten online & iklan.', 'Built-in music player with an online content feed and ads.'),
  },
  {
    packageName: 'com.google.android.videos',
    title: 'Google TV / Videos',
    vendor: 'Google',
    risk: 'Moderate',
    category: 'partner_preinstall',
    description: t('Aplikasi film/TV Google bawaan.', 'Google’s preinstalled movies and TV app.'),
  },
  {
    packageName: 'com.mxtech.videoplayer.ad',
    title: 'MX Player (Ad)',
    vendor: 'Partner',
    risk: 'Moderate',
    category: 'partner_preinstall',
    description: t('Pemutar video bawaan dengan modul iklan.', 'Preinstalled video player with an ad module.'),
  },
  {
    packageName: 'cn.wps.moffice_eng',
    title: 'WPS Office',
    vendor: 'Partner',
    risk: 'Moderate',
    category: 'partner_preinstall',
    description: t('Pembaca dokumen bawaan HP.', 'The phone’s preinstalled document reader.'),
  },
  {
    packageName: 'com.miui.cloudbackup',
    title: 'Xiaomi Cloud Backup',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: t('Cadangan cloud Xiaomi (bekukan/hapus cuma kalau nggak pakai Mi Cloud Backup).', 'Xiaomi cloud backup (freeze or remove only if you don’t use Mi Cloud Backup).'),
  },
  {
    packageName: 'com.miui.cloudservice',
    title: 'Xiaomi Cloud Service',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: t('Sinkronisasi akun Xiaomi Cloud (jangan hapus kalau masih pakai Mi Cloud).', 'Xiaomi Cloud account sync (don’t remove it if you still use Mi Cloud).'),
  },
  {
    packageName: 'com.miui.micloudsync',
    title: 'Mi Cloud Sync',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: t('Sinkronisasi data latar belakang ke Xiaomi Cloud.', 'Background data sync to Xiaomi Cloud.'),
  },
  {
    packageName: 'com.xiaomi.micloud.sdk',
    title: 'Mi Cloud SDK',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: t('Layanan SDK pendukung Xiaomi Cloud.', 'SDK service that supports Xiaomi Cloud.'),
  },
  {
    packageName: 'com.miui.mishare.connectivity',
    title: 'Xiaomi Share',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: t('Berbagi file cepat antar HP Xiaomi/POCO.', 'Fast file sharing between Xiaomi/POCO phones.'),
  },
  {
    packageName: 'com.xiaomi.mirror',
    title: 'Xiaomi Smart Mirror / Interconnectivity',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: t('Fitur mirroring layar & sinkronisasi ke tablet/PC Xiaomi.', 'Screen mirroring and sync with Xiaomi tablets/PCs.'),
  },
  {
    packageName: 'com.xiaomi.mi_connect_service',
    title: 'Mi Connect Service',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: t('Layanan konektivitas lintas perangkat HyperOS (berjalan terus di background).', 'HyperOS cross-device connection service (runs constantly in the background).'),
  },
  {
    packageName: 'com.xiaomi.continuity.sdkapp',
    title: 'Xiaomi Continuity SDK',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: t('Layanan handoff/continuity lintas perangkat Xiaomi.', 'Xiaomi’s cross-device handoff/continuity service.'),
  },
  {
    packageName: 'com.xiaomi.discover',
    title: 'Xiaomi System Apps Updater',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Pembaruan otomatis aplikasi sistem Xiaomi.', 'Automatic updates for Xiaomi system apps.'),
  },
  {
    packageName: 'com.xiaomi.aiasst.vision',
    title: 'Xiaomi AI Vision',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: t('Layanan pemrosesan AI visual HyperOS.', 'HyperOS AI image processing service.'),
  },
  {
    packageName: 'com.xiaomi.aicr',
    title: 'Xiaomi AI Core',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: t('Layanan latar belakang AI Core HyperOS.', 'HyperOS AI Core background service.'),
  },
  {
    packageName: 'com.xiaomi.aiservice',
    title: 'Xiaomi AI Service',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: t('Layanan asisten AI HyperOS.', 'HyperOS AI assistant service.'),
  },
  {
    packageName: 'com.miui.vsimcore',
    title: 'Virtual SIM Core',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_services',
    description: t('Dukungan eSIM/roaming virtual Xiaomi.', 'Xiaomi eSIM/virtual roaming support.'),
  },
  {
    packageName: 'com.miui.compass',
    title: t('Kompas MIUI', 'MIUI Compass'),
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Aplikasi kompas bawaan.', 'The built-in compass app.'),
  },
  {
    packageName: 'com.miui.weather2',
    title: t('Cuaca MIUI / HyperOS', 'MIUI / HyperOS Weather'),
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Aplikasi cuaca bawaan HyperOS dengan iklan/rekomendasi konten.', 'Built-in HyperOS weather app with ads and content recommendations.'),
  },
  {
    packageName: 'com.miui.qr',
    title: t('Pemindai QR MIUI', 'MIUI QR Scanner'),
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Modul pemindai QR bawaan.', 'The built-in QR scanner module.'),
  },
  {
    packageName: 'com.xiaomi.scanner',
    title: 'Mi Scanner',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Aplikasi scanner dokumen/QR bawaan Xiaomi.', 'Xiaomi’s built-in document/QR scanner app.'),
  },
  {
    packageName: 'com.miui.videoplayer',
    title: 'Mi Video',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Pemutar video bawaan Xiaomi dengan feed streaming & iklan.', 'Xiaomi’s built-in video player with a streaming feed and ads.'),
  },
  {
    packageName: 'com.xiaomi.mipicks',
    title: 'GetApps (Mi Picks)',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Toko aplikasi tambahan bawaan Xiaomi/POCO.', 'The extra app store that comes with Xiaomi/POCO.'),
  },
  {
    packageName: 'com.xiaomi.glgm',
    title: 'Xiaomi Games Center',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Portal game bawaan Xiaomi.', 'Xiaomi’s built-in game portal.'),
  },
  {
    packageName: 'com.google.android.apps.tachyon',
    title: 'Google Meet (Tachyon)',
    vendor: 'Google',
    risk: 'Moderate',
    category: 'partner_preinstall',
    description: t('Aplikasi panggilan video Google bawaan.', 'Google’s preinstalled video calling app.'),
  },
  {
    packageName: 'com.google.android.apps.subscriptions.red',
    title: 'Google One',
    vendor: 'Google',
    risk: 'Moderate',
    category: 'partner_preinstall',
    description: t('Aplikasi langganan penyimpanan Google One.', 'Google One storage subscription app.'),
  },
  {
    packageName: 'com.google.android.apps.youtube.music',
    title: 'YouTube Music',
    vendor: 'Google',
    risk: 'Moderate',
    category: 'partner_preinstall',
    description: t('Pemutar musik YouTube bawaan.', 'Preinstalled YouTube music player.'),
  },
  {
    packageName: 'com.google.android.feedback',
    title: 'Market Feedback Agent',
    vendor: 'Google',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Layanan Google yang ngirim feedback & laporan crash.', 'Google’s agent that sends feedback and crash reports.'),
  },
  // Universal OEM & Partner Bloatware
  {
    packageName: 'com.samsung.android.bixby.agent',
    title: 'Samsung Bixby Voice',
    vendor: 'Samsung',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Asisten suara Bixby bawaan perangkat Samsung.', 'Bixby voice assistant built into Samsung devices.'),
  },
  {
    packageName: 'com.samsung.android.game.gos',
    title: 'Samsung Game Optimizing Service',
    vendor: 'Samsung',
    risk: 'Caution',
    category: 'oem_services',
    description: t('Layanan pembatas performa/thermal game Samsung GOS.', 'Samsung GOS, which limits game performance and heat.'),
  },
  {
    packageName: 'com.samsung.android.arzone',
    title: 'Samsung AR Zone',
    vendor: 'Samsung',
    risk: 'Safe',
    category: 'oem_apps',
    description: t('Aplikasi AR emoji/kamera tambahan Samsung.', 'Samsung’s extra AR Emoji/camera app.'),
  },
  {
    packageName: 'com.samsung.android.app.spage',
    title: 'Samsung Free / Daily',
    vendor: 'Samsung',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Feed berita/iklan di layar paling kiri Samsung.', 'News and ad feed on Samsung’s far-left screen.'),
  },
  {
    packageName: 'com.samsung.android.rubin.app',
    title: 'Samsung Customization Service',
    vendor: 'Samsung',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Layanan personalisasi & pelacak kebiasaan pemakaian Samsung.', 'Samsung personalization service that tracks usage habits.'),
  },
  {
    packageName: 'com.aura.oobe.samsung',
    title: 'Samsung AppCloud',
    vendor: 'Samsung',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Layanan Samsung yang ngasih rekomendasi & masang aplikasi sponsor.', 'Samsung service that recommends and installs sponsored apps.'),
  },
  {
    packageName: 'com.dti.samsung',
    title: 'Digital Turbine Ignite (Samsung)',
    vendor: 'Samsung',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Installer bawaan buat aplikasi iklan/partner.', 'Built-in installer for ad and partner apps.'),
  },
  {
    packageName: 'com.heytap.market',
    title: 'Oppo / Realme App Market',
    vendor: 'Oppo/Realme',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Toko aplikasi tambahan bawaan ColorOS/Realme UI.', 'Extra app store that comes with ColorOS/Realme UI.'),
  },
  {
    packageName: 'com.heytap.browser',
    title: 'Oppo / Realme Browser',
    vendor: 'Oppo/Realme',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Browser bawaan ColorOS dengan notifikasi feed berita.', 'Built-in ColorOS browser with news feed notifications.'),
  },
  {
    packageName: 'com.heytap.pictorial',
    title: 'Lockscreen Magazine (Oppo/Realme)',
    vendor: 'Oppo/Realme',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Majalah layar kunci & iklan rekomendasi ColorOS/Realme.', 'ColorOS/Realme lock screen magazine and recommendation ads.'),
  },
  {
    packageName: 'com.opos.cs',
    title: 'Hot Apps / Hot Games (Oppo/Realme)',
    vendor: 'Oppo/Realme',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Folder/rekomendasi aplikasi sponsor bawaan ColorOS/Realme.', 'Sponsored app folder and recommendations built into ColorOS/Realme.'),
  },
  {
    packageName: 'com.nearme.gamecenter',
    title: 'Oppo / Realme Game Center',
    vendor: 'Oppo/Realme',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Portal game bawaan Oppo/Realme.', 'Built-in Oppo/Realme game portal.'),
  },
  {
    packageName: 'com.finshell.fin',
    title: 'FinShell Pay',
    vendor: 'Oppo/Realme',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Dompet/iklan finansial bawaan ColorOS/Realme.', 'Built-in ColorOS/Realme wallet and finance ads.'),
  },
  {
    packageName: 'com.coloros.gamespace',
    title: 'ColorOS Game Space',
    vendor: 'Oppo/Realme',
    risk: 'Caution',
    category: 'oem_services',
    description: t('Hub optimasi game bawaan Oppo/Realme.', 'Built-in Oppo/Realme game optimization hub.'),
  },
  {
    packageName: 'com.vivo.appstore',
    title: 'Vivo V-Appstore',
    vendor: 'Vivo',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Toko aplikasi bawaan FuntouchOS/OriginOS.', 'Built-in FuntouchOS/OriginOS app store.'),
  },
  {
    packageName: 'com.vivo.browser',
    title: 'Vivo Browser',
    vendor: 'Vivo',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Browser bawaan perangkat Vivo.', 'The built-in browser on Vivo devices.'),
  },
  {
    packageName: 'com.vivo.magazine',
    title: 'Vivo Lockscreen Magazine',
    vendor: 'Vivo',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Majalah layar kunci & promosi bawaan Vivo.', 'Built-in Vivo lock screen magazine and promos.'),
  },
  {
    packageName: 'com.vivo.game',
    title: 'Vivo Game Center',
    vendor: 'Vivo',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Portal game bawaan Vivo.', 'Built-in Vivo game portal.'),
  },
  // Transsion (Infinix / Tecno / itel)
  {
    packageName: 'com.transsion.phoenix',
    title: 'Phoenix Browser',
    vendor: 'Transsion/Infinix/Tecno',
    risk: 'Safe',
    category: 'oem_apps',
    description: t('Browser bawaan Infinix/Tecno/itel dengan notifikasi berita & iklan.', 'Built-in Infinix/Tecno/itel browser with news and ad notifications.'),
  },
  {
    packageName: 'com.transsion.palmstore',
    title: 'Palm Store',
    vendor: 'Transsion/Infinix/Tecno',
    risk: 'Moderate',
    category: 'oem_apps',
    description: t('Toko aplikasi tambahan bawaan Transsion.', 'Transsion’s extra app store.'),
  },
  {
    packageName: 'com.transsion.plat.appupdate',
    title: 'Transsion App Updater',
    vendor: 'Transsion/Infinix/Tecno',
    risk: 'Safe',
    category: 'ads_telemetry',
    description: t('Updater & promosi aplikasi bawaan Infinix/Tecno/itel.', 'Built-in Infinix/Tecno/itel app updater and promo service.'),
  },
  {
    packageName: 'com.afmobi.boomplayer',
    title: 'Boomplay Preinstall',
    vendor: 'Transsion/Infinix/Tecno',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: t('Pemutar musik sponsor bawaan Infinix/Tecno/itel.', 'Promoted music player preinstalled on Infinix/Tecno/itel.'),
  },
  {
    packageName: 'com.booking',
    title: 'Booking.com Preinstall',
    vendor: 'Partner/Universal',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: t('Aplikasi perjalanan promosi pabrikan.', 'Travel app promoted by the phone maker.'),
  },
  {
    packageName: 'com.agoda.mobile.consumer',
    title: 'Agoda Preinstall',
    vendor: 'Partner/Universal',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: t('Aplikasi hotel promosi pabrikan.', 'Hotel app promoted by the phone maker.'),
  },
  {
    packageName: 'com.linkedin.android',
    title: 'LinkedIn Preinstall',
    vendor: 'Partner/Universal',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: t('Aplikasi LinkedIn bawaan pabrik.', 'Factory-installed LinkedIn app.'),
  },
  {
    packageName: 'com.opera.browser',
    title: 'Opera Preinstall',
    vendor: 'Partner/Universal',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: t('Browser bawaan di beberapa ROM Android.', 'Preinstalled browser on some Android ROMs.'),
  },
  {
    packageName: 'com.netflix.partner.activation',
    title: 'Netflix Partner Activation',
    vendor: 'Partner/Universal',
    risk: 'Safe',
    category: 'partner_preinstall',
    description: t('Layanan aktivasi Netflix bawaan di background.', 'Background Netflix activation stub.'),
  },
  // Caution: affects game thermal/FPS throttling or battery saver behavior
  {
    packageName: 'com.xiaomi.joyose',
    title: 'Joyose (Game/Thermal Daemon)',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Caution',
    category: 'oem_services',
    description: t('Atur performa & batas panas game. Kalau dibekukan, HP bisa lebih panas.', 'Manages game performance and heat limits. If frozen, the phone can run hotter.'),
  },
  {
    packageName: 'com.miui.powerkeeper',
    title: 'MIUI PowerKeeper',
    vendor: 'Xiaomi/HyperOS',
    risk: 'Caution',
    category: 'oem_services',
    description: t('Pengatur hemat baterai & refresh rate adaptif HyperOS. Ngaruh ke manajemen baterai.', 'HyperOS battery saver and adaptive refresh rate controller. Affects battery management.'),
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
    desc: t('Blokir iklan & tracker di seluruh sistem tanpa aplikasi VPN.', 'Blocks ads and trackers system-wide without a VPN app.'),
  },
  cloudflare: {
    name: 'Cloudflare 1.1.1.1',
    hostname: '1dot1dot1dot1.cloudflare-dns.com',
    desc: t('DNS cepat & privat tanpa filter berlebih.', 'Fast, private DNS without heavy filtering.'),
  },
  quad9: {
    name: 'Quad9 Security',
    hostname: 'dns.quad9.net',
    desc: t('Perlindungan DNS terhadap domain malware & phishing.', 'DNS protection against malware and phishing domains.'),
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
    throw new Error(t(`Hostname Private DNS-nya salah: "${hostname}"`, `Bad Private DNS hostname: "${hostname}"`));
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
