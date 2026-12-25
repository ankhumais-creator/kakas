# Kakas

Aplikasi Android untuk membersihkan iklan dan aplikasi bawaan langsung dari HP itu sendiri. Tidak perlu komputer dan tidak perlu root. Gratis dan tanpa iklan.

Unduhan dan penjelasan lengkap: https://kodokapp.com/kakas

Dulu bernama Kodok Pro. Karena itu nama paketnya tetap `id.kodok.bridge` dan banyak nama di dalam kode masih memakai "Kodok", supaya pengguna lama cukup memperbarui tanpa kehilangan data.

## Yang bisa dikerjakan

- Matikan layanan iklan bawaan dan pasang DNS anti-iklan, tanpa memakai slot VPN
- Bekukan atau hapus aplikasi bawaan, dan pulihkan kapan saja
- Mode dumbphone: layar hitam putih, animasi mati, aplikasi pengganggu dibekukan
- Putuskan internet untuk aplikasi tertentu tanpa VPN
- Jalankan pengaturan menurut jam, baterai, atau saat mengisi daya
- Atur HP lain di Wi-Fi yang sama tanpa memasang apa pun di HP itu
- Pasang APKS, XAPK, dan APKM
- Stats: pantauan CPU, RAM, dan suhu, kesehatan baterai, aplikasi boros, lama dipakai, dan internet per aplikasi
- Terminal ADB dengan daftar perintah siap pakai dan skrip simpanan
- Pinjamkan akses ADB ke aplikasi lain yang memakai API Shizuku, dengan izin per aplikasi (bawaan mati, tidak semua aplikasi cocok)

## Cara kerjanya

Android 11 ke atas punya Debugging nirkabel. Kakas menyambung ke ADB milik HP itu sendiri lewat fitur tersebut, lalu menjalankan perintah dengan izin yang sama seperti `adb shell`. Setiap perubahan dicatat dulu supaya bisa dikembalikan.

| Folder | Isi |
|---|---|
| `android` | Aplikasi Kotlin: sambungan ADB, pelaksana perintah, catatan pemulihan, autopilot |
| `android/akses` | Layanan di balik "Akses aplikasi", lihat README di dalamnya |
| `web` | Tampilannya (React), dimuat di WebView dari dalam APK |
| `shared` | Bentuk pesan antara keduanya |
| `scripts` | Menyalin hasil bangunan web ke dalam aplikasi |

Paket sistem yang tidak boleh disentuh dijaga oleh `SafetyGuard.kt`.

## Membangun sendiri

Butuh Node.js 20 ke atas, JDK 17, dan Android SDK 35.

```
npm --prefix web ci
npm run build:apk
```

APK-nya ada di `android/app/build/outputs/apk/full/debug`. Tanda tangannya berbeda dari yang di kodokapp.com, jadi tidak bisa dipasang di atasnya.

Untuk APK rilis, buat `android/keystore.properties` berisi `storeFile`, `storePassword`, `keyAlias`, dan `keyPassword`.

Tes: `npm run test:web` dan `npm run test:android`.

## Data

Aplikasi mengirim hitungan tanpa identitas ke api.kodokapp.com: pertama kali dipakai, dipakai pada hari itu dan bulan itu, masih dipakai setelah 7 hari, serta koneksi, pemindaian, dan perintah yang berhasil, beserta merek HP, versi Android, dan versi aplikasi. Daftar aplikasi dan isi HP tidak dikirim. Kodenya di `web/src/logic/telemetry.ts`.

## Lisensi

GPL-3.0, lihat [LICENSE](LICENSE). Memakai [libadb-android](https://github.com/MuntashirAkon/libadb-android), Conscrypt, Bouncy Castle, AndroidX, React, Motion, Lucide, dan huruf Baloo 2 serta Quicksand (SIL OFL 1.1).

Modul `android/akses` berisi kode dari [Shizuku](https://github.com/RikkaApps/Shizuku) (Apache-2.0) dan [Shizuku-API](https://github.com/RikkaApps/Shizuku-API) (MIT) yang sudah diubah. Kakas bukan aplikasi Shizuku dan tidak berafiliasi dengannya.

Pertanyaan dan laporan: support@kodokapp.com
