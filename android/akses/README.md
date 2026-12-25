# Modul `akses`

Layanan di balik fitur "Akses aplikasi": aplikasi yang memakai API Shizuku bisa minta akses ADB lewat Kakas.
Ini bukan aplikasi Shizuku dan tidak berafiliasi dengannya.

## Asal kode

- `rikka/shizuku/server/*`, `moe/shizuku/*`: dari [RikkaApps/Shizuku](https://github.com/RikkaApps/Shizuku) `b844bc4` (2025-06-18), Apache-2.0, lihat `LICENSE`.
- `ConfigManager`, `ClientManager`, `Service`, `UserServiceManager`, dan kawan-kawannya: dari [RikkaApps/Shizuku-API](https://github.com/RikkaApps/Shizuku-API) `a27f6e4` (2025-05-29), MIT, Copyright (c) 2021 RikkaW.
- `dev.rikka.shizuku:api` dipakai lewat Maven (MIT).

## Yang diubah dari aslinya

- Pengelolanya Kakas (`id.kodok.bridge`), dikenali dari nama paket.
- Izin Android `moe.shizuku.manager.permission.API_V23` **hanya dibaca namanya**, tidak pernah dipercaya. Kakas tidak
  mendeklarasikan izin itu, jadi aplikasi lain bisa mendeklarasikannya sendiri dan otomatis "diberi" oleh Android.
  Satu-satunya sumber kebenaran adalah `ShizukuConfigManager`.
- Izin tersimpan di `/data/user_de/0/com.android.shell/kakas-akses.json` (0600), tidak direset saat layanan dinyalakan ulang.
- Tiap 15 detik dicek: Kakas dicopot, layanan berhenti dan izinnya dihapus; Kakas diperbarui, layanan diganti yang baru; aplikasi pemakai
  dicopot, izin dan layanannya dibuang.
- Tanpa `rish`, tanpa kode native, tanpa mode root.

## Larangan dari pemilik Shizuku

Jangan memakai nama "Shizuku" sebagai nama aplikasi, ikonnya, id paket `moe.shizuku.privileged.api`, atau mendeklarasikan
izin `moe.shizuku.manager.permission.*`.
