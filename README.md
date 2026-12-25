# Kakas

[Bahasa Indonesia](#bahasa-indonesia)

An Android app that clears ads and preinstalled apps right on the phone. No PC, no root. Free, no ads, in English and Indonesian.

Download and details: https://kodokapp.com/en/kakas

It used to be called Kodok Pro. That’s why the package name is still `id.kodok.bridge` and a lot of the code still says "Kodok": people with the old app can update without losing anything.

## What it does

- Turns off built-in ad services and sets up ad-blocking DNS, without using the VPN slot
- Freezes or uninstalls preinstalled apps, and brings them back any time
- Dumbphone mode: black and white screen, no animations, distracting apps frozen
- Cuts off internet for the apps you pick, without a VPN
- Changes settings by time, battery level, or while charging
- Controls another phone on the same Wi-Fi, with nothing to install on it
- Installs APKS, XAPK, and APKM files
- Stats: CPU, RAM, and temperature, battery health, battery drainers, screen time, and data use per app
- ADB terminal with ready-made commands and saved scripts
- Lends ADB access to other apps that use the Shizuku API, with permission per app (off by default, not every app works)

## How it works

Android 11 and up has Wireless debugging. Kakas uses it to connect to the phone’s own ADB, then runs commands with the same permissions as `adb shell`. Every change is recorded first so it can be undone.

| Folder | What’s in it |
|---|---|
| `android` | The Kotlin app: ADB connection, command runner, restore log, Autopilot |
| `android/akses` | The service behind "App access", see the README inside |
| `web` | The interface (React), loaded in a WebView from inside the APK |
| `shared` | Message types between the two |
| `scripts` | Copies the web build into the app |

`SafetyGuard.kt` protects the system packages that must not be touched. Text in both languages sits side by side in the code, as `t("Indonesian", "English")`.

## Build it yourself

You need Node.js 20 or newer, JDK 17, and Android SDK 35.

```
npm --prefix web ci
npm run build:apk
```

The APK lands in `android/app/build/outputs/apk/full/debug`. Its signature is different from the one on kodokapp.com, so it won’t install over that version.

For a release APK, create `android/keystore.properties` with `storeFile`, `storePassword`, `keyAlias`, and `keyPassword`.

Tests: `npm run test:web` and `npm run test:android`.

## Data

The app sends anonymous counts to api.kodokapp.com: first use, used that day and that month, still used after 7 days, and successful connections, scans, and commands, plus phone brand, Android version, and app version. It never sends your app list or anything on your phone. The code is in `web/src/logic/telemetry.ts`.

## License

GPL-3.0, see [LICENSE](LICENSE). Uses [libadb-android](https://github.com/MuntashirAkon/libadb-android), Conscrypt, Bouncy Castle, AndroidX, React, Motion, Lucide, and the fonts Baloo 2 and Quicksand (SIL OFL 1.1).

The `android/akses` module contains modified code from [Shizuku](https://github.com/RikkaApps/Shizuku) (Apache-2.0) and [Shizuku-API](https://github.com/RikkaApps/Shizuku-API) (MIT). Kakas isn’t Shizuku and isn’t affiliated with it.

Questions and bug reports: support@kodokapp.com

## Bahasa Indonesia

Aplikasi Android buat bersihkan iklan dan aplikasi bawaan langsung dari HP-nya. Nggak perlu komputer, nggak perlu root. Gratis, tanpa iklan, dalam bahasa Indonesia dan Inggris.

Unduhan dan penjelasan lengkap: https://kodokapp.com/kakas

Dulu namanya Kodok Pro. Makanya nama paketnya tetap `id.kodok.bridge` dan banyak nama di kodenya masih "Kodok", supaya pengguna lama tinggal update dan datanya nggak hilang.

### Isinya

- Matikan layanan iklan bawaan dan pasang DNS anti-iklan, tanpa memakai slot VPN
- Bekukan atau hapus aplikasi bawaan, dan pulihkan kapan saja
- Mode dumbphone: layar hitam putih, animasi mati, aplikasi pengganggu dibekukan
- Putuskan internet untuk aplikasi tertentu tanpa VPN
- Jalankan pengaturan menurut jam, baterai, atau saat mengisi daya
- Atur HP lain di Wi-Fi yang sama tanpa memasang apa pun di HP itu
- Pasang APKS, XAPK, dan APKM
- Stats: pantauan CPU, RAM, dan suhu, kesehatan baterai, aplikasi boros, durasi pakai, dan internet per aplikasi
- Terminal ADB dengan daftar perintah siap pakai dan skrip tersimpan
- Kasih akses ADB ke aplikasi lain yang memakai API Shizuku, dengan izin per aplikasi (bawaan mati, tidak semua aplikasi cocok)

### Cara kerjanya

Android 11 ke atas punya Debugging nirkabel. Kakas menyambung ke ADB milik HP itu sendiri lewat fitur tersebut, lalu menjalankan perintah dengan izin yang sama seperti `adb shell`. Setiap perubahan dicatat dulu supaya bisa dikembalikan.

| Folder | Isi |
|---|---|
| `android` | Aplikasi Kotlin: sambungan ADB, pelaksana perintah, catatan pemulihan, autopilot |
| `android/akses` | Layanan di balik "Akses aplikasi", lihat README di dalamnya |
| `web` | Tampilannya (React), dimuat di WebView dari dalam APK |
| `shared` | Bentuk pesan antara keduanya |
| `scripts` | Menyalin hasil bangunan web ke dalam aplikasi |

Paket sistem yang tidak boleh disentuh dijaga oleh `SafetyGuard.kt`.

### Membangun sendiri

Butuh Node.js 20 ke atas, JDK 17, dan Android SDK 35.

```
npm --prefix web ci
npm run build:apk
```

APK-nya ada di `android/app/build/outputs/apk/full/debug`. Tanda tangannya berbeda dari yang di kodokapp.com, jadi tidak bisa dipasang di atasnya.

Untuk APK rilis, buat `android/keystore.properties` berisi `storeFile`, `storePassword`, `keyAlias`, dan `keyPassword`.

Tes: `npm run test:web` dan `npm run test:android`.

### Data

Aplikasi mengirim hitungan tanpa identitas ke api.kodokapp.com: pertama kali dipakai, dipakai pada hari itu dan bulan itu, masih dipakai setelah 7 hari, serta koneksi, pemindaian, dan perintah yang berhasil, beserta merek HP, versi Android, dan versi aplikasi. Daftar aplikasi dan isi HP tidak dikirim. Kodenya di `web/src/logic/telemetry.ts`.

### Lisensi

GPL-3.0, lihat [LICENSE](LICENSE). Memakai [libadb-android](https://github.com/MuntashirAkon/libadb-android), Conscrypt, Bouncy Castle, AndroidX, React, Motion, Lucide, dan huruf Baloo 2 serta Quicksand (SIL OFL 1.1).

Modul `android/akses` berisi kode dari [Shizuku](https://github.com/RikkaApps/Shizuku) (Apache-2.0) dan [Shizuku-API](https://github.com/RikkaApps/Shizuku-API) (MIT) yang sudah diubah. Kakas bukan aplikasi Shizuku dan tidak berafiliasi dengannya.

Pertanyaan dan laporan: support@kodokapp.com
