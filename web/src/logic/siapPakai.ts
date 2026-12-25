/** Daftar perintah siap pakai di tab Terminal. Cuma mengisi kotak masukan, tidak langsung jalan. */

export interface SiapPakai {
  grup: string;
  judul: string;
  ket?: string;
  pilihan: { label: string; perintah: string }[];
  hanya?: 'xiaomi' | 'bukanXiaomi';
  minSdk?: number;
}

export const GRUP_SIAP_PAKAI = [
  'Layar',
  'Status bar',
  'Notifikasi',
  'Baterai',
  'Sistem',
  'Aplikasi',
  'Jaringan',
  'Halaman',
];

type Daftar = [label: string, perintah: string][];
type Tambahan = Pick<SiapPakai, 'hanya' | 'minSdk'>;

function item(grup: string, judul: string, ket: string | undefined, daftar: Daftar, lain: Tambahan = {}): SiapPakai {
  return { grup, judul, ket, pilihan: daftar.map(([label, perintah]) => ({ label, perintah })), ...lain };
}

/** Satu `settings put` dengan beberapa nilai pilihan. */
function setelan(ns: string, key: string, daftar: [label: string, nilai: string][]): Daftar {
  return daftar.map(([label, nilai]) => [label, `settings put ${ns} ${key} ${nilai}`]);
}

const redup = (tingkat: number) =>
  `settings put secure reduce_bright_colors_activated 1; settings put secure reduce_bright_colors_level ${tingkat}`;
const putar = (arah: number) =>
  `settings put system accelerometer_rotation 0; settings put system user_rotation ${arah}`;
const ikon = (nama: string) => `settings put secure icon_blacklist ${nama}`;

/** Buka halaman Pengaturan tersembunyi. */
function halaman(judul: string, ket: string, argumen: string, lain: Tambahan = {}): SiapPakai {
  return item('Halaman', judul, ket, [['Buka', `am start --activity-clear-task ${argumen}`]], lain);
}

const XIAOMI: Tambahan = { hanya: 'xiaomi' };

export const SIAP_PAKAI: SiapPakai[] = [
  item(
    'Layar',
    'Layar ekstra redup',
    'Lebih gelap dari batas paling redup. Enak buat main HP di kamar gelap.',
    [
      ['Mati', 'settings put secure reduce_bright_colors_activated 0'],
      ['Redup', redup(50)],
      ['Redup banget', redup(90)],
    ],
    { minSdk: 31 },
  ),
  item(
    'Layar',
    'Ukuran huruf',
    'Bisa lebih kecil atau lebih besar dari pilihan di Pengaturan.',
    setelan('system', 'font_scale', [
      ['0,7×', '0.7'],
      ['0,8×', '0.8'],
      ['0,9×', '0.9'],
      ['Biasa', '1.0'],
      ['1,3×', '1.3'],
      ['1,6×', '1.6'],
      ['2×', '2.0'],
    ]),
  ),
  item(
    'Layar',
    'Layar mati otomatis',
    'Bisa lebih lama dari pilihan di Pengaturan. Awas, baterai jadi boros.',
    setelan('system', 'screen_off_timeout', [
      ['1 menit', '60000'],
      ['10 menit', '600000'],
      ['30 menit', '1800000'],
      ['1 jam', '3600000'],
      ['Nggak pernah', '2147483647'],
    ]),
  ),
  item(
    'Layar',
    'Efek blur',
    'Matikan biar HP kentang lebih enteng.',
    setelan('global', 'disable_window_blurs', [
      ['Nyala', '0'],
      ['Mati', '1'],
    ]),
    { minSdk: 31 },
  ),
  item('Layar', 'Kunci posisi layar', 'Layar bisa dikunci miring atau terbalik. Aplikasi yang wajib tegak tetap tegak.', [
    ['Ikut HP', 'settings put system accelerometer_rotation 1'],
    ['Tegak', putar(0)],
    ['Miring kiri', putar(1)],
    ['Terbalik', putar(2)],
    ['Miring kanan', putar(3)],
  ]),
  item('Layar', 'Kepadatan layar (DPI)', 'Di sini nggak balik sendiri. Biar aman, ubah lewat tab Optim, bagian Tampilan.', [
    ['Lihat', 'wm density'],
    ['Ubah', 'wm density 420'],
    ['Balikin', 'wm density reset'],
  ]),
  item('Layar', 'Resolusi', undefined, [
    ['Lihat', 'wm size'],
    ['Ubah', 'wm size 1080x2400'],
    ['Balikin', 'wm size reset'],
  ]),
  item('Layar', 'Rekam dan foto layar', undefined, [
    ['Foto', 'screencap -p /sdcard/Pictures/layar.png'],
    ['Rekam 30 detik', 'screenrecord --time-limit 30 /sdcard/Movies/layar.mp4'],
  ]),

  item(
    'Status bar',
    'Detik di jam',
    'Jam di status bar tampil sampai detik.',
    setelan('secure', 'clock_seconds', [
      ['Mati', '0'],
      ['Nyala', '1'],
    ]),
    { hanya: 'bukanXiaomi' },
  ),
  item('Status bar', 'Sembunyikan ikon status bar', 'Tulis nama ikonnya, pisah pakai koma.', [
    ['Wi-Fi', ikon('wifi')],
    ['Sinyal', ikon('mobile')],
    ['Wi-Fi + sinyal', ikon('wifi,mobile')],
    ['Tampilkan semua', 'settings delete secure icon_blacklist'],
  ]),

  item(
    'Notifikasi',
    'Riwayat notifikasi',
    'Notifikasi yang sudah dihapus masih bisa dibaca. Yang masuk sebelum dinyalakan nggak ikut tercatat.',
    setelan('secure', 'notification_history_enabled', [
      ['Mati', '0'],
      ['Nyala', '1'],
    ]),
  ),
  item(
    'Notifikasi',
    'Notifikasi mengambang',
    'Matikan biar nggak ada yang nongol di atas layar pas nonton atau main game. Notifikasinya tetap masuk.',
    setelan('global', 'heads_up_notifications_enabled', [
      ['Nyala', '1'],
      ['Mati', '0'],
    ]),
  ),

  item(
    'Baterai',
    'Hemat baterai otomatis',
    'Mode hemat nyala sendiri begitu baterai turun ke angka ini.',
    setelan('global', 'low_power_trigger_level', [
      ['Mati', '0'],
      ['15%', '15'],
      ['20%', '20'],
      ['30%', '30'],
      ['40%', '40'],
      ['50%', '50'],
    ]),
  ),
  item(
    'Baterai',
    'Mode hemat tetap nyala',
    'Biasanya mode hemat mati sendiri pas baterai hampir penuh. Ini bikin tetap nyala.',
    setelan('global', 'low_power_sticky_auto_disable_enabled', [
      ['Mati', '1'],
      ['Nyala', '0'],
    ]),
  ),
  item(
    'Baterai',
    'Data seluler siaga saat Wi-Fi',
    'Matikan biar lebih hemat baterai. Pindah dari Wi-Fi ke data jadi sedikit lebih lama.',
    setelan('global', 'mobile_data_always_on', [
      ['Nyala', '1'],
      ['Mati', '0'],
    ]),
  ),
  item(
    'Baterai',
    'Bluetooth diam-diam memindai',
    'Bluetooth dimatikan pun HP masih mencari perangkat buat lokasi. Matikan kalau nggak perlu.',
    setelan('global', 'ble_scan_always_enabled', [
      ['Nyala', '1'],
      ['Mati', '0'],
    ]),
  ),
  item('Baterai', 'Info baterai', undefined, [['Lihat', 'dumpsys battery']]),
  item('Baterai', 'Paksa tidur (Doze)', undefined, [
    ['Paksa', 'dumpsys deviceidle force-idle'],
    ['Normal', 'dumpsys deviceidle unforce'],
  ]),

  item(
    'Sistem',
    'Kelas HP',
    'HyperOS menyetel efek tampilan dari kelas ini. Kelas bawah lebih enteng tapi polos, flagship efeknya lebih banyak tapi bisa lebih boros. Restart HP biar kerasa.',
    setelan('system', 'deviceLevelList', [
      ['Kelas bawah', 'v:1,c:1,g:1'],
      ['Menengah', 'v:1,c:2,g:2'],
      ['Flagship', 'v:1,c:3,g:3'],
    ]),
    XIAOMI,
  ),
  item(
    'Sistem',
    'Lama tekan tahan',
    'Makin kecil, makin cepat menu tekan tahan muncul.',
    setelan('secure', 'long_press_timeout', [
      ['0,25 dtk', '250'],
      ['0,3 dtk', '300'],
      ['0,4 dtk', '400'],
      ['0,5 dtk', '500'],
      ['1 dtk', '1000'],
    ]),
  ),
  item(
    'Sistem',
    'Paksa semua aplikasi bisa dibagi layar',
    'Aplikasi yang nolak layar ganda jadi bisa. Tampilannya kadang berantakan.',
    setelan('global', 'force_resizable_activities', [
      ['Mati', '0'],
      ['Nyala', '1'],
    ]),
  ),
  item(
    'Sistem',
    'Jangan bunuh proses Termux',
    'Android suka mematikan proses anak aplikasi kayak Termux. Ini mencegahnya.',
    setelan('global', 'settings_enable_monitor_phantom_procs', [
      ['Mati', 'true'],
      ['Nyala', 'false'],
    ]),
    { minSdk: 32 },
  ),
  item(
    'Sistem',
    'Tampilkan titik sentuh',
    'Ada titik putih di tempat jarimu. Pas buat rekam layar.',
    setelan('system', 'show_touches', [
      ['Mati', '0'],
      ['Nyala', '1'],
    ]),
  ),
  item(
    'Sistem',
    'Garis lacak sentuhan',
    'Jejak jari dan angkanya kelihatan. Buat ngecek layar sentuh yang error.',
    setelan('system', 'pointer_location', [
      ['Mati', '0'],
      ['Nyala', '1'],
    ]),
  ),
  item('Sistem', 'Proses yang jalan', undefined, [
    ['Langsung', 'top -m 15'],
    ['Sekali', 'top -b -n 1 -m 15'],
  ]),
  item('Sistem', 'Log sistem', undefined, [
    ['Langsung', 'logcat'],
    ['100 baris terakhir', 'logcat -d -t 100'],
    ['Yang error aja', "logcat -d -t 100 '*:E'"],
    ['Cari kata', "logcat -d | grep -i '<kata>'"],
  ]),
  item('Sistem', 'Info HP', undefined, [
    ['Semua properti', 'getprop'],
    ['RAM', 'cat /proc/meminfo'],
    ['Penyimpanan', 'df -h /data'],
    ['Suhu', 'dumpsys thermalservice'],
  ]),
  item('Sistem', 'Nyalakan ulang', undefined, [
    ['Biasa', 'reboot'],
    ['Recovery', 'reboot recovery'],
    ['Fastboot', 'reboot bootloader'],
  ]),

  item('Aplikasi', 'Daftar aplikasi', undefined, [
    ['Yang dipasang', 'pm list packages -3'],
    ['Yang dibekukan', 'pm list packages -d'],
    ['Semua', 'pm list packages'],
  ]),
  item('Aplikasi', 'Bekukan aplikasi', undefined, [
    ['Bekukan', 'pm disable-user --user 0 <paket>'],
    ['Aktifkan lagi', 'pm enable <paket>'],
  ]),
  item('Aplikasi', 'Copot aplikasi bawaan', undefined, [
    ['Copot', 'pm uninstall -k --user 0 <paket>'],
    ['Pasang lagi', 'cmd package install-existing --user 0 <paket>'],
  ]),
  item('Aplikasi', 'Paksa berhenti', undefined, [['Hentikan', 'am force-stop <paket>']]),
  item('Aplikasi', 'Hapus semua data aplikasi', 'Kayak baru dipasang. Nggak bisa dibalikin.', [
    ['Hapus', 'pm clear <paket>'],
  ]),
  item('Aplikasi', 'Izin aplikasi', undefined, [
    ['Beri', 'pm grant <paket> android.permission.<IZIN>'],
    ['Cabut', 'pm revoke <paket> android.permission.<IZIN>'],
    ['Lihat', 'cmd appops get <paket>'],
  ]),
  item('Aplikasi', 'Larang jalan di latar', undefined, [
    ['Larang', 'cmd appops set <paket> RUN_ANY_IN_BACKGROUND ignore'],
    ['Izinkan', 'cmd appops set <paket> RUN_ANY_IN_BACKGROUND allow'],
  ]),
  item('Aplikasi', 'Info lengkap aplikasi', undefined, [['Lihat', 'dumpsys package <paket>']]),

  item('Jaringan', 'Wi-Fi', 'Kakas nyambung lewat Wi-Fi. Kalau dimatikan, terminal bisa putus.', [
    ['Nyala', 'svc wifi enable'],
    ['Mati', 'svc wifi disable'],
    ['Status', 'cmd wifi status'],
  ]),
  item('Jaringan', 'Data seluler', undefined, [
    ['Nyala', 'svc data enable'],
    ['Mati', 'svc data disable'],
  ]),
  item('Jaringan', 'Mode pesawat', undefined, [
    ['Nyala', 'cmd connectivity airplane-mode enable'],
    ['Mati', 'cmd connectivity airplane-mode disable'],
  ]),
  item('Jaringan', 'Tes koneksi', undefined, [
    ['Ping', 'ping -c 4 1.1.1.1'],
    ['Alamat IP', 'ip -4 addr show wlan0'],
  ]),

  halaman(
    'Riwayat notifikasi',
    'Baca lagi notifikasi yang sudah dihapus.',
    '-a android.settings.NOTIFICATION_HISTORY',
  ),
  halaman(
    'Info jaringan (4G/5G)',
    'Kunci jaringan ke 4G atau 5G aja. Lihat juga kuat sinyalnya.',
    '-n com.android.phone/.settings.RadioInfo',
  ),
  halaman(
    'Lama pemakaian aplikasi',
    'Kapan aplikasi terakhir dibuka dan berapa lama dipakai.',
    '-n com.android.settings/.UsageStatsActivity',
  ),
  halaman(
    'Pemakaian memori',
    'Aplikasi mana yang paling banyak makan RAM.',
    "-n 'com.android.settings/.Settings$MemorySettingsActivity'",
  ),
  halaman(
    'Izin baterai aplikasi',
    'Atur aplikasi mana yang boleh jalan bebas di latar.',
    '-a android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS',
  ),
  halaman('Screensaver', 'Foto atau jam yang muncul pas HP dicas.', '-a android.settings.DREAM_SETTINGS'),
  halaman('Ekstra redup', 'Atur tingkat redupnya pakai geseran.', '-a android.settings.REDUCE_BRIGHT_COLORS_SETTINGS'),
  halaman(
    'Gambar dalam gambar',
    'Aplikasi mana yang boleh muncul di jendela kecil.',
    '-a android.settings.PICTURE_IN_PICTURE_SETTINGS',
  ),
  halaman(
    'Izin alarm',
    'Aplikasi mana yang boleh pasang alarm dan pengingat.',
    '-a android.settings.REQUEST_SCHEDULE_EXACT_ALARM',
  ),
  halaman(
    'Suhu dan hari pertama',
    'Pilih Celsius atau Fahrenheit, dan awal minggu.',
    '-a android.settings.REGIONAL_PREFERENCES_SETTINGS',
  ),
  halaman(
    'Mode performa',
    'Pilih Performa atau Seimbang.',
    '-n com.android.settings/.fuelgauge.PowerModeSettings',
    XIAOMI,
  ),
  halaman(
    'Tes hardware (CIT)',
    'Cek layar, getar, tombol, flash, dan lainnya satu-satu.',
    '-n com.miui.cit/.home.HomeActivity',
    XIAOMI,
  ),
  halaman(
    'Refresh rate per aplikasi',
    'Pilih aplikasi mana yang jalan di refresh rate tinggi.',
    '-n com.xiaomi.misettings/.display.RefreshRate.HighRefreshOptionsActivity',
    XIAOMI,
  ),
  halaman(
    'Video lebih halus (MEMC)',
    'Nambah bingkai di video. Baterai sedikit lebih boros.',
    '-n com.android.settings/.display.ScreenEnhanceEngineMemcActivity',
    XIAOMI,
  ),
  halaman(
    'Gamut warna layar',
    'Pilih warna asli, sRGB, atau lainnya.',
    '-n com.xiaomi.misettings/.display.ScreenExpertActivity',
    XIAOMI,
  ),
  halaman(
    'Flash saat ada notifikasi',
    'Flash kamera atau layar berkedip pas ada notifikasi.',
    "-n 'com.android.settings/.Settings$FlashNotificationsActivity'",
    { minSdk: 34 },
  ),
  halaman(
    'Rasio layar per aplikasi',
    'Buat aplikasi yang tampilannya kepotong.',
    "-n 'com.android.settings/.Settings$UserAspectRatioAppListActivity'",
    { minSdk: 34 },
  ),
  halaman(
    'Izin menyalakan layar',
    'Aplikasi mana yang boleh nyalain layar sendiri.',
    "-n 'com.android.settings/.Settings$TurnScreenOnSettingsActivity'",
    { minSdk: 33 },
  ),
  halaman(
    'Tugas latar yang lama',
    'Aplikasi mana yang boleh jalan lama di latar.',
    "-n 'com.android.settings/.Settings$LongBackgroundTasksActivity'",
    { minSdk: 34 },
  ),
  halaman(
    'Kontras warna',
    'Bikin teks dan tombol lebih tegas.',
    "-n 'com.android.settings/.Settings$ColorContrastActivity'",
    { minSdk: 34 },
  ),
  halaman(
    'Kepekaan gestur kembali',
    'Atur seberapa peka tepi kiri dan kanan.',
    "-n 'com.android.settings/.Settings$GestureNavigationSettingsActivity'",
  ),
  halaman(
    'Keamanan jaringan seluler',
    'Setelan pelindung panggilan dan data.',
    "-n 'com.android.settings/.Settings$CellularSecuritySettingsActivity'",
    { minSdk: 35 },
  ),
];

export function saringSiapPakai(
  cari: string,
  grup: string | null,
  hp: { sdkInt: number; isXiaomi: boolean },
  daftar: SiapPakai[] = SIAP_PAKAI,
): SiapPakai[] {
  const q = cari.trim().toLowerCase();
  return daftar.filter((i) => {
    if (grup !== null && i.grup !== grup) return false;
    if (i.minSdk !== undefined && hp.sdkInt < i.minSdk) return false;
    if (i.hanya === 'xiaomi' && !hp.isXiaomi) return false;
    if (i.hanya === 'bukanXiaomi' && hp.isXiaomi) return false;
    const isi = [i.judul, i.ket ?? '', ...i.pilihan.map((p) => p.perintah)].join(' ').toLowerCase();
    return !q || isi.includes(q);
  });
}

// --- Daftar dari kodokapp.com ---

/** Naikkan tiap daftar di atas berubah, lalu `npx vitest run -u` buat memperbarui berkas situs. */
export const VERSI_SIAP_PAKAI = 2;

export interface DaftarSiapPakai {
  versi: number;
  grup: string[];
  daftar: SiapPakai[];
}

export const SIAP_PAKAI_BAWAAN: DaftarSiapPakai = { versi: VERSI_SIAP_PAKAI, grup: GRUP_SIAP_PAKAI, daftar: SIAP_PAKAI };

export const SIAP_PAKAI_URL = 'https://kodokapp.com/downloads/siap-pakai.json';

const MAKS_BYTE = 200 * 1024;
const KUNCI_UNDUHAN = 'kakas_siap_pakai';
const KUNCI_CEK = 'kakas_siap_pakai_cek';
const JEDA_CEK_MS = 12 * 60 * 60 * 1000;
// Karakter kontrol (selain baris baru), pembalik arah, dan karakter tak terlihat bisa menyamarkan perintah.
const TERLARANG = /[\x00-\x09\x0b-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;

function tolak(): never {
  throw new Error('siap-pakai.json nggak valid');
}

function objek(v: unknown): Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : tolak();
}

function larik(v: unknown, maks: number): unknown[] {
  return Array.isArray(v) && v.length > 0 && v.length <= maks ? v : tolak();
}

function tulisan(v: unknown): string {
  return typeof v === 'string' && v.trim() !== '' && v.length <= 2000 && !TERLARANG.test(v) ? v : tolak();
}

function bulat(v: unknown): number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : tolak();
}

/** Null = berkas ditolak seluruhnya. Kolom yang tak dikenal dibuang. */
export function bacaSiapPakai(mentah: string): DaftarSiapPakai | null {
  if (new TextEncoder().encode(mentah).length > MAKS_BYTE) return null;
  try {
    const isi = objek(JSON.parse(mentah));
    const grup = larik(isi.grup, 20).map(tulisan);
    const daftar = larik(isi.daftar, 300).map((x) => {
      const i = objek(x);
      const item: SiapPakai = {
        grup: tulisan(i.grup),
        judul: tulisan(i.judul),
        pilihan: larik(i.pilihan, 20).map((y) => {
          const p = objek(y);
          return { label: tulisan(p.label), perintah: tulisan(p.perintah) };
        }),
      };
      if (!grup.includes(item.grup)) tolak();
      if (i.ket !== undefined) item.ket = tulisan(i.ket);
      if (i.minSdk !== undefined) item.minSdk = bulat(i.minSdk);
      if (i.hanya !== undefined) {
        item.hanya = i.hanya === 'xiaomi' || i.hanya === 'bukanXiaomi' ? i.hanya : tolak();
      }
      return item;
    });
    return { versi: bulat(isi.versi), grup, daftar };
  } catch {
    return null;
  }
}

/** Versi paling besar yang dipakai. */
function terbaru(unduhan: DaftarSiapPakai | null): DaftarSiapPakai {
  return unduhan && unduhan.versi > VERSI_SIAP_PAKAI ? unduhan : SIAP_PAKAI_BAWAAN;
}

export function siapPakaiTersimpan(): DaftarSiapPakai {
  try {
    const isi = localStorage.getItem(KUNCI_UNDUHAN);
    return terbaru(isi ? bacaSiapPakai(isi) : null);
  } catch {
    return SIAP_PAKAI_BAWAAN;
  }
}

/** Cek daftar baru, paling sering sekali per 12 jam. Nggak mengirim data apa pun; gagal = diam. */
export async function segarkanSiapPakai(
  fetchImpl: typeof fetch = fetch,
  sekarang: number = Date.now(),
): Promise<DaftarSiapPakai> {
  try {
    const terakhir = Number(localStorage.getItem(KUNCI_CEK));
    if (terakhir <= sekarang && sekarang - terakhir < JEDA_CEK_MS) return siapPakaiTersimpan();
    localStorage.setItem(KUNCI_CEK, String(sekarang));
  } catch {
    // penyimpanan tidak tersedia: cek tiap dibuka
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetchImpl(SIAP_PAKAI_URL, {
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: ctrl.signal,
    });
    const isi = res.ok ? await res.text() : '';
    const baru = bacaSiapPakai(isi);
    if (baru) {
      try {
        localStorage.setItem(KUNCI_UNDUHAN, isi);
      } catch {
        // penyimpanan penuh/tidak tersedia: dipakai sekali ini saja
      }
      return terbaru(baru);
    }
  } catch {
    // tanpa internet atau kelamaan
  } finally {
    clearTimeout(timer);
  }
  return siapPakaiTersimpan();
}
