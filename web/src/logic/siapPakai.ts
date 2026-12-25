import { bahasa, t } from './bahasa';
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
  t('Layar', 'Screen'),
  t('Status bar', 'Status bar'),
  t('Notifikasi', 'Notifications'),
  t('Baterai', 'Battery'),
  t('Sistem', 'System'),
  t('Aplikasi', 'Apps'),
  t('Jaringan', 'Network'),
  t('Halaman', 'Pages'),
];

type Daftar = [label: string, perintah: string][];
type Tambahan = Pick<SiapPakai, 'hanya' | 'minSdk'>;

/** Isian `<paket>` dkk. di perintah ditulis Indonesia; di Inggris namanya diganti. */
const isian = (perintah: string) =>
  bahasa === 'en'
    ? perintah.replaceAll('<paket>', '<package>').replaceAll('<kata>', '<word>').replaceAll('<IZIN>', '<PERMISSION>')
    : perintah;

function item(grup: string, judul: string, ket: string | undefined, daftar: Daftar, lain: Tambahan = {}): SiapPakai {
  return { grup, judul, ket, pilihan: daftar.map(([label, perintah]) => ({ label, perintah: isian(perintah) })), ...lain };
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
  return item(t('Halaman', 'Pages'), judul, ket, [[t('Buka', 'Open'), `am start --activity-clear-task ${argumen}`]], lain);
}

const XIAOMI: Tambahan = { hanya: 'xiaomi' };

export const SIAP_PAKAI: SiapPakai[] = [
  item(
    t('Layar', 'Screen'),
    t('Layar ekstra redup', 'Extra dim screen'),
    t('Lebih gelap dari batas paling redup. Enak buat main HP di kamar gelap.', 'Darker than the lowest brightness. Nice for using your phone in a dark room.'),
    [
      [t('Mati', 'Off'), 'settings put secure reduce_bright_colors_activated 0'],
      [t('Redup', 'Dim'), redup(50)],
      [t('Redup banget', 'Very dim'), redup(90)],
    ],
    { minSdk: 31 },
  ),
  item(
    t('Layar', 'Screen'),
    t('Ukuran huruf', 'Font size'),
    t('Bisa lebih kecil atau lebih besar dari pilihan di Pengaturan.', 'Can go smaller or bigger than the choices in Settings.'),
    setelan('system', 'font_scale', [
      [t('0,7×', '0.7×'), '0.7'],
      [t('0,8×', '0.8×'), '0.8'],
      [t('0,9×', '0.9×'), '0.9'],
      [t('Biasa', 'Default'), '1.0'],
      [t('1,3×', '1.3×'), '1.3'],
      [t('1,6×', '1.6×'), '1.6'],
      ['2×', '2.0'],
    ]),
  ),
  item(
    t('Layar', 'Screen'),
    t('Layar mati otomatis', 'Screen timeout'),
    t('Bisa lebih lama dari pilihan di Pengaturan. Awas, baterai jadi boros.', 'Can go longer than the choices in Settings. Watch out, it drains the battery.'),
    setelan('system', 'screen_off_timeout', [
      [t('1 menit', '1 min'), '60000'],
      [t('10 menit', '10 min'), '600000'],
      [t('30 menit', '30 min'), '1800000'],
      [t('1 jam', '1 hour'), '3600000'],
      [t('Nggak pernah', 'Never'), '2147483647'],
    ]),
  ),
  item(
    t('Layar', 'Screen'),
    t('Efek blur', 'Blur effects'),
    t('Matikan biar HP kentang lebih enteng.', 'Turn off to make a slow phone run smoother.'),
    setelan('global', 'disable_window_blurs', [
      [t('Nyala', 'On'), '0'],
      [t('Mati', 'Off'), '1'],
    ]),
    { minSdk: 31 },
  ),
  item(t('Layar', 'Screen'), t('Kunci posisi layar', 'Lock screen orientation'), t('Layar bisa dikunci miring atau terbalik. Aplikasi yang wajib tegak tetap tegak.', 'Lock the screen sideways or upside down. Apps that must stay upright still do.'), [
    [t('Ikut HP', 'Follow phone'), 'settings put system accelerometer_rotation 1'],
    [t('Tegak', 'Portrait'), putar(0)],
    [t('Miring kiri', 'Rotate left'), putar(1)],
    [t('Terbalik', 'Upside down'), putar(2)],
    [t('Miring kanan', 'Rotate right'), putar(3)],
  ]),
  item(t('Layar', 'Screen'), t('Kepadatan layar (DPI)', 'Screen density (DPI)'), t('Di sini nggak balik sendiri. Biar aman, ubah lewat tab Optim, bagian Tampilan.', 'This one doesn’t revert on its own. To be safe, change it in the Optimizer tab, Display section.'), [
    [t('Lihat', 'View'), 'wm density'],
    [t('Ubah', 'Change'), 'wm density 420'],
    [t('Balikin', 'Reset'), 'wm density reset'],
  ]),
  item(t('Layar', 'Screen'), t('Resolusi', 'Resolution'), undefined, [
    [t('Lihat', 'View'), 'wm size'],
    [t('Ubah', 'Change'), 'wm size 1080x2400'],
    [t('Balikin', 'Reset'), 'wm size reset'],
  ]),
  item(t('Layar', 'Screen'), t('Rekam & screenshot layar', 'Record and screenshot'), undefined, [
    [t('Screenshot', 'Screenshot'), 'screencap -p /sdcard/Pictures/layar.png'],
    [t('Rekam 30 detik', 'Record 30 s'), 'screenrecord --time-limit 30 /sdcard/Movies/layar.mp4'],
  ]),

  item(
    t('Status bar', 'Status bar'),
    t('Detik di jam', 'Seconds on the clock'),
    t('Jam di status bar nampilin detik.', 'The status bar clock shows seconds.'),
    setelan('secure', 'clock_seconds', [
      [t('Mati', 'Off'), '0'],
      [t('Nyala', 'On'), '1'],
    ]),
    { hanya: 'bukanXiaomi' },
  ),
  item(t('Status bar', 'Status bar'), t('Sembunyikan ikon status bar', 'Hide status bar icons'), t('Tulis nama ikonnya, pisah pakai koma.', 'Type the icon names, separated by commas.'), [
    ['Wi-Fi', ikon('wifi')],
    [t('Sinyal', 'Signal'), ikon('mobile')],
    [t('Wi-Fi + sinyal', 'Wi-Fi + signal'), ikon('wifi,mobile')],
    [t('Tampilkan semua', 'Show all'), 'settings delete secure icon_blacklist'],
  ]),

  item(
    t('Notifikasi', 'Notifications'),
    t('Riwayat notifikasi', 'Notification history'),
    t('Notifikasi yang sudah dihapus masih bisa dibaca. Yang masuk sebelum dinyalakan nggak ikut tercatat.', 'Read notifications you already cleared. Ones that arrived before you turned this on aren’t recorded.'),
    setelan('secure', 'notification_history_enabled', [
      [t('Mati', 'Off'), '0'],
      [t('Nyala', 'On'), '1'],
    ]),
  ),
  item(
    t('Notifikasi', 'Notifications'),
    t('Notifikasi mengambang', 'Pop-up notifications'),
    t('Matikan biar nggak ada yang nongol di atas layar pas nonton atau main game. Notifikasinya tetap masuk.', 'Turn off so nothing pops up while you watch or play. Notifications still arrive.'),
    setelan('global', 'heads_up_notifications_enabled', [
      [t('Nyala', 'On'), '1'],
      [t('Mati', 'Off'), '0'],
    ]),
  ),

  item(
    t('Baterai', 'Battery'),
    t('Hemat baterai otomatis', 'Auto battery saver'),
    t('Mode hemat nyala sendiri begitu baterai turun ke angka ini.', 'Battery saver turns itself on when the battery drops to this level.'),
    setelan('global', 'low_power_trigger_level', [
      [t('Mati', 'Off'), '0'],
      ['15%', '15'],
      ['20%', '20'],
      ['30%', '30'],
      ['40%', '40'],
      ['50%', '50'],
    ]),
  ),
  item(
    t('Baterai', 'Battery'),
    t('Mode hemat tetap nyala', 'Keep battery saver on'),
    t('Biasanya mode hemat mati sendiri pas baterai hampir penuh. Ini bikin tetap nyala.', 'Battery saver usually turns off by itself near a full charge. This keeps it on.'),
    setelan('global', 'low_power_sticky_auto_disable_enabled', [
      [t('Mati', 'Off'), '1'],
      [t('Nyala', 'On'), '0'],
    ]),
  ),
  item(
    t('Baterai', 'Battery'),
    t('Data seluler siaga saat Wi-Fi', 'Mobile data on standby with Wi-Fi'),
    t('Matikan biar lebih hemat baterai. Pindah dari Wi-Fi ke data jadi sedikit lebih lama.', 'Turn off to save battery. Switching from Wi-Fi to data takes a bit longer.'),
    setelan('global', 'mobile_data_always_on', [
      [t('Nyala', 'On'), '1'],
      [t('Mati', 'Off'), '0'],
    ]),
  ),
  item(
    t('Baterai', 'Battery'),
    t('Scan Bluetooth di background', 'Background Bluetooth scanning'),
    t('Bluetooth dimatikan pun HP masih mencari perangkat buat lokasi. Matikan kalau nggak perlu.', 'Even with Bluetooth off, your phone scans for devices for location. Turn off if you don’t need it.'),
    setelan('global', 'ble_scan_always_enabled', [
      [t('Nyala', 'On'), '1'],
      [t('Mati', 'Off'), '0'],
    ]),
  ),
  item(t('Baterai', 'Battery'), t('Info baterai', 'Battery info'), undefined, [[t('Lihat', 'View'), 'dumpsys battery']]),
  item(t('Baterai', 'Battery'), t('Paksa tidur (Doze)', 'Force sleep (Doze)'), undefined, [
    [t('Paksa', 'Force'), 'dumpsys deviceidle force-idle'],
    ['Normal', 'dumpsys deviceidle unforce'],
  ]),

  item(
    t('Sistem', 'System'),
    t('Kelas HP', 'Device class'),
    t('HyperOS menyetel efek tampilan dari kelas ini. Kelas bawah lebih enteng tapi polos, flagship efeknya lebih banyak tapi bisa lebih boros. Restart HP biar kerasa.', 'HyperOS sets visual effects based on this class. Low end is simpler but plain. Flagship has more effects but may use more battery. Restart to see the change.'),
    setelan('system', 'deviceLevelList', [
      [t('Kelas bawah', 'Low end'), 'v:1,c:1,g:1'],
      [t('Menengah', 'Mid range'), 'v:1,c:2,g:2'],
      ['Flagship', 'v:1,c:3,g:3'],
    ]),
    XIAOMI,
  ),
  item(
    t('Sistem', 'System'),
    t('Lama tekan tahan', 'Touch and hold delay'),
    t('Makin kecil, makin cepat menu tekan tahan muncul.', 'The shorter it is, the faster the long-press menu shows up.'),
    setelan('secure', 'long_press_timeout', [
      [t('0,25 dtk', '0.25 s'), '250'],
      [t('0,3 dtk', '0.3 s'), '300'],
      [t('0,4 dtk', '0.4 s'), '400'],
      [t('0,5 dtk', '0.5 s'), '500'],
      [t('1 dtk', '1 s'), '1000'],
    ]),
  ),
  item(
    t('Sistem', 'System'),
    t('Paksa semua aplikasi bisa split screen', 'Force split screen for all apps'),
    t('Aplikasi yang nolak split screen jadi bisa. Tampilannya kadang berantakan.', 'Apps that refuse split screen will allow it. They may look messy.'),
    setelan('global', 'force_resizable_activities', [
      [t('Mati', 'Off'), '0'],
      [t('Nyala', 'On'), '1'],
    ]),
  ),
  item(
    t('Sistem', 'System'),
    t('Jangan bunuh proses Termux', 'Don’t kill Termux processes'),
    t('Android suka mematikan subproses aplikasi kayak Termux. Ini mencegahnya.', 'Android likes to kill child processes of apps like Termux. This stops it.'),
    setelan('global', 'settings_enable_monitor_phantom_procs', [
      [t('Mati', 'Off'), 'true'],
      [t('Nyala', 'On'), 'false'],
    ]),
    { minSdk: 32 },
  ),
  item(
    t('Sistem', 'System'),
    t('Tampilkan titik sentuh', 'Show taps'),
    t('Ada titik putih di tempat jarimu. Pas buat rekam layar.', 'A white dot appears where your finger is. Handy for screen recordings.'),
    setelan('system', 'show_touches', [
      [t('Mati', 'Off'), '0'],
      [t('Nyala', 'On'), '1'],
    ]),
  ),
  item(
    t('Sistem', 'System'),
    t('Garis lacak sentuhan', 'Pointer location'),
    t('Jejak jari dan angkanya kelihatan. Buat ngecek layar sentuh yang error.', 'Shows your finger trail and coordinates. For checking a faulty touchscreen.'),
    setelan('system', 'pointer_location', [
      [t('Mati', 'Off'), '0'],
      [t('Nyala', 'On'), '1'],
    ]),
  ),
  item(t('Sistem', 'System'), t('Proses yang jalan', 'Running processes'), undefined, [
    [t('Langsung', 'Live'), 'top -m 15'],
    [t('Sekali', 'Once'), 'top -b -n 1 -m 15'],
  ]),
  item(t('Sistem', 'System'), t('Log sistem', 'System log'), undefined, [
    [t('Langsung', 'Live'), 'logcat'],
    [t('100 baris terakhir', 'Last 100 lines'), 'logcat -d -t 100'],
    [t('Yang error aja', 'Errors only'), "logcat -d -t 100 '*:E'"],
    [t('Cari kata', 'Find a word'), "logcat -d | grep -i '<kata>'"],
  ]),
  item(t('Sistem', 'System'), t('Info HP', 'Phone info'), undefined, [
    [t('Semua properti', 'All properties'), 'getprop'],
    ['RAM', 'cat /proc/meminfo'],
    [t('Penyimpanan', 'Storage'), 'df -h /data'],
    [t('Suhu', 'Temperature'), 'dumpsys thermalservice'],
  ]),
  item(t('Sistem', 'System'), t('Nyalakan ulang', 'Restart'), undefined, [
    [t('Biasa', 'Normal'), 'reboot'],
    ['Recovery', 'reboot recovery'],
    ['Fastboot', 'reboot bootloader'],
  ]),

  item(t('Aplikasi', 'Apps'), t('Daftar aplikasi', 'App list'), undefined, [
    [t('Yang dipasang', 'Installed by you'), 'pm list packages -3'],
    [t('Yang dibekukan', 'Frozen'), 'pm list packages -d'],
    [t('Semua', 'All'), 'pm list packages'],
  ]),
  item(t('Aplikasi', 'Apps'), t('Bekukan aplikasi', 'Freeze an app'), undefined, [
    [t('Bekukan', 'Freeze'), 'pm disable-user --user 0 <paket>'],
    [t('Aktifkan lagi', 'Unfreeze'), 'pm enable <paket>'],
  ]),
  item(t('Aplikasi', 'Apps'), t('Copot aplikasi bawaan', 'Remove a preinstalled app'), undefined, [
    [t('Copot', 'Remove'), 'pm uninstall -k --user 0 <paket>'],
    [t('Pasang lagi', 'Reinstall'), 'cmd package install-existing --user 0 <paket>'],
  ]),
  item(t('Aplikasi', 'Apps'), t('Paksa berhenti', 'Force stop'), undefined, [[t('Hentikan', 'Stop'), 'am force-stop <paket>']]),
  item(t('Aplikasi', 'Apps'), t('Hapus semua data aplikasi', 'Clear all app data'), t('Kayak baru dipasang. Nggak bisa dibalikin.', 'Like a fresh install. Can’t be undone.'), [
    [t('Hapus', 'Clear'), 'pm clear <paket>'],
  ]),
  item(t('Aplikasi', 'Apps'), t('Izin aplikasi', 'App permissions'), undefined, [
    [t('Beri', 'Grant'), 'pm grant <paket> android.permission.<IZIN>'],
    [t('Cabut', 'Revoke'), 'pm revoke <paket> android.permission.<IZIN>'],
    [t('Lihat', 'View'), 'cmd appops get <paket>'],
  ]),
  item(t('Aplikasi', 'Apps'), t('Larang jalan di background', 'Block background activity'), undefined, [
    [t('Larang', 'Block'), 'cmd appops set <paket> RUN_ANY_IN_BACKGROUND ignore'],
    [t('Izinkan', 'Allow'), 'cmd appops set <paket> RUN_ANY_IN_BACKGROUND allow'],
  ]),
  item(t('Aplikasi', 'Apps'), t('Info lengkap aplikasi', 'Full app info'), undefined, [[t('Lihat', 'View'), 'dumpsys package <paket>']]),

  item(t('Jaringan', 'Network'), 'Wi-Fi', t('Kakas nyambung lewat Wi-Fi. Kalau dimatikan, terminal bisa putus.', 'Kakas connects over Wi-Fi. Turning it off may drop the terminal.'), [
    [t('Nyala', 'On'), 'svc wifi enable'],
    [t('Mati', 'Off'), 'svc wifi disable'],
    ['Status', 'cmd wifi status'],
  ]),
  item(t('Jaringan', 'Network'), t('Data seluler', 'Mobile data'), undefined, [
    [t('Nyala', 'On'), 'svc data enable'],
    [t('Mati', 'Off'), 'svc data disable'],
  ]),
  item(t('Jaringan', 'Network'), t('Mode pesawat', 'Airplane mode'), undefined, [
    [t('Nyala', 'On'), 'cmd connectivity airplane-mode enable'],
    [t('Mati', 'Off'), 'cmd connectivity airplane-mode disable'],
  ]),
  item(t('Jaringan', 'Network'), t('Tes koneksi', 'Connection test'), undefined, [
    ['Ping', 'ping -c 4 1.1.1.1'],
    [t('Alamat IP', 'IP address'), 'ip -4 addr show wlan0'],
  ]),

  halaman(
    t('Riwayat notifikasi', 'Notification history'),
    t('Baca lagi notifikasi yang sudah dihapus.', 'Read notifications you already cleared.'),
    '-a android.settings.NOTIFICATION_HISTORY',
  ),
  halaman(
    t('Info jaringan (4G/5G)', 'Network info (4G/5G)'),
    t('Kunci jaringan ke 4G atau 5G aja. Lihat juga kuat sinyalnya.', 'Lock the network to 4G or 5G only. Shows signal strength too.'),
    '-n com.android.phone/.settings.RadioInfo',
  ),
  halaman(
    t('Lama pemakaian aplikasi', 'App usage time'),
    t('Kapan aplikasi terakhir dibuka dan berapa lama dipakai.', 'When each app was last opened and how long you used it.'),
    '-n com.android.settings/.UsageStatsActivity',
  ),
  halaman(
    t('Pemakaian memori', 'Memory use'),
    t('Aplikasi mana yang paling banyak makan RAM.', 'Which apps use the most RAM.'),
    "-n 'com.android.settings/.Settings$MemorySettingsActivity'",
  ),
  halaman(
    t('Izin baterai aplikasi', 'App battery permissions'),
    t('Atur aplikasi mana yang boleh jalan bebas di background.', 'Choose which apps can run freely in the background.'),
    '-a android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS',
  ),
  halaman('Screensaver', t('Foto atau jam yang muncul pas HP dicas.', 'Photos or a clock shown while your phone charges.'), '-a android.settings.DREAM_SETTINGS'),
  halaman(t('Ekstra redup', 'Extra dim'), t('Atur tingkat redupnya pakai slider.', 'Set the dim level with a slider.'), '-a android.settings.REDUCE_BRIGHT_COLORS_SETTINGS'),
  halaman(
    t('Gambar dalam gambar', 'Picture-in-picture'),
    t('Aplikasi mana yang boleh muncul di jendela kecil.', 'Which apps can show in a small window.'),
    '-a android.settings.PICTURE_IN_PICTURE_SETTINGS',
  ),
  halaman(
    t('Izin alarm', 'Alarm permissions'),
    t('Aplikasi mana yang boleh pasang alarm dan pengingat.', 'Which apps can set alarms and reminders.'),
    '-a android.settings.REQUEST_SCHEDULE_EXACT_ALARM',
  ),
  halaman(
    t('Suhu dan hari pertama', 'Temperature and first day'),
    t('Pilih Celsius atau Fahrenheit, dan awal minggu.', 'Pick Celsius or Fahrenheit, and the first day of the week.'),
    '-a android.settings.REGIONAL_PREFERENCES_SETTINGS',
  ),
  halaman(
    t('Mode performa', 'Performance mode'),
    t('Pilih Performa atau Seimbang.', 'Pick Performance or Balanced.'),
    '-n com.android.settings/.fuelgauge.PowerModeSettings',
    XIAOMI,
  ),
  halaman(
    t('Tes hardware (CIT)', 'Hardware test (CIT)'),
    t('Cek layar, getar, tombol, flash, dan lainnya satu-satu.', 'Test the screen, vibration, buttons, flash, and more one by one.'),
    '-n com.miui.cit/.home.HomeActivity',
    XIAOMI,
  ),
  halaman(
    t('Refresh rate per aplikasi', 'Per-app refresh rate'),
    t('Pilih aplikasi mana yang jalan di refresh rate tinggi.', 'Choose which apps run at a high refresh rate.'),
    '-n com.xiaomi.misettings/.display.RefreshRate.HighRefreshOptionsActivity',
    XIAOMI,
  ),
  halaman(
    t('Video lebih halus (MEMC)', 'Smoother video (MEMC)'),
    t('Nambah frame di video. Baterai sedikit lebih boros.', 'Adds frames to video. Uses a bit more battery.'),
    '-n com.android.settings/.display.ScreenEnhanceEngineMemcActivity',
    XIAOMI,
  ),
  halaman(
    t('Gamut warna layar', 'Screen color gamut'),
    t('Pilih warna asli, sRGB, atau lainnya.', 'Pick original color, sRGB, or others.'),
    '-n com.xiaomi.misettings/.display.ScreenExpertActivity',
    XIAOMI,
  ),
  halaman(
    t('Flash saat ada notifikasi', 'Flash for notifications'),
    t('Flash kamera atau layar berkedip pas ada notifikasi.', 'The camera flash or screen blinks when a notification arrives.'),
    "-n 'com.android.settings/.Settings$FlashNotificationsActivity'",
    { minSdk: 34 },
  ),
  halaman(
    t('Rasio layar per aplikasi', 'Per-app aspect ratio'),
    t('Buat aplikasi yang tampilannya kepotong.', 'For apps that look cut off.'),
    "-n 'com.android.settings/.Settings$UserAspectRatioAppListActivity'",
    { minSdk: 34 },
  ),
  halaman(
    t('Izin menyalakan layar', 'Turn screen on permission'),
    t('Aplikasi mana yang boleh nyalain layar sendiri.', 'Which apps can wake the screen on their own.'),
    "-n 'com.android.settings/.Settings$TurnScreenOnSettingsActivity'",
    { minSdk: 33 },
  ),
  halaman(
    t('Tugas background yang lama', 'Long background tasks'),
    t('Aplikasi mana yang boleh jalan lama di background.', 'Which apps can run for a long time in the background.'),
    "-n 'com.android.settings/.Settings$LongBackgroundTasksActivity'",
    { minSdk: 34 },
  ),
  halaman(
    t('Kontras warna', 'Color contrast'),
    t('Bikin teks dan tombol lebih tegas.', 'Makes text and buttons stand out more.'),
    "-n 'com.android.settings/.Settings$ColorContrastActivity'",
    { minSdk: 34 },
  ),
  halaman(
    t('Kepekaan gestur kembali', 'Back gesture sensitivity'),
    t('Atur seberapa peka tepi kiri dan kanan.', 'Set how sensitive the left and right edges are.'),
    "-n 'com.android.settings/.Settings$GestureNavigationSettingsActivity'",
  ),
  halaman(
    t('Keamanan jaringan seluler', 'Mobile network security'),
    t('Pengaturan pelindung panggilan dan data.', 'Protection settings for calls and data.'),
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

/** Naikkan tiap daftar di atas berubah, lalu `npx vitest run -u` buat memperbarui berkas situs (dua bahasa). */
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

/** Kolom Inggris boleh nggak ada (berkas lama). Kalau ada, syaratnya sama. */
const tulisanEn = (v: unknown): string | undefined => (v === undefined ? undefined : tulisan(v));

/** Null = berkas ditolak seluruhnya. Kolom yang tak dikenal dibuang. Di Inggris kolom `*En` yang dipakai. */
export function bacaSiapPakai(mentah: string): DaftarSiapPakai | null {
  if (new TextEncoder().encode(mentah).length > MAKS_BYTE) return null;
  try {
    const isi = objek(JSON.parse(mentah));
    const grup = larik(isi.grup, 20).map(tulisan);
    const grupEn = isi.grupEn === undefined ? undefined : larik(isi.grupEn, 20).map(tulisan);
    if (grupEn && grupEn.length !== grup.length) tolak();
    const pakai = (id: string, en: string | undefined) => (bahasa === 'en' && en !== undefined ? en : id);
    const daftar = larik(isi.daftar, 300).map((x) => {
      const i = objek(x);
      const nama = tulisan(i.grup);
      const urutan = grup.indexOf(nama);
      if (urutan < 0) tolak();
      const item: SiapPakai = {
        grup: pakai(nama, grupEn?.[urutan]),
        judul: pakai(tulisan(i.judul), tulisanEn(i.judulEn)),
        pilihan: larik(i.pilihan, 20).map((y) => {
          const p = objek(y);
          return { label: pakai(tulisan(p.label), tulisanEn(p.labelEn)), perintah: isian(tulisan(p.perintah)) };
        }),
      };
      const ketEn = tulisanEn(i.ketEn);
      if (i.ket !== undefined) item.ket = pakai(tulisan(i.ket), ketEn);
      if (i.minSdk !== undefined) item.minSdk = bulat(i.minSdk);
      if (i.hanya !== undefined) {
        item.hanya = i.hanya === 'xiaomi' || i.hanya === 'bukanXiaomi' ? i.hanya : tolak();
      }
      return item;
    });
    return { versi: bulat(isi.versi), grup: bahasa === 'en' ? (grupEn ?? grup) : grup, daftar };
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
