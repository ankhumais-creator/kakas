package id.kodok.bridge.installer

import org.json.JSONObject

enum class InstallFormat {
    APK, APKS, XAPK, APKM;

    val rpc: String get() = name.lowercase()
}

enum class InstallKind {
    NEW, UPDATE, SAME, DOWNGRADE;

    val rpc: String get() = name.lowercase()
}

data class InstallOutcome(val ok: Boolean, val code: String?, val message: String)

data class ObbEntry(val zipEntry: String, val installPath: String)

data class XapkObbs(val valid: List<ObbEntry>, val rejected: List<String>)

/** Logika murni (tanpa import Android) untuk fitur Installer APK via ADB. */
object InstallerLogic {

    private val ABI_REGEX = Regex("(?:^|[._-])(arm64_v8a|armeabi_v7a|armeabi|x86_64|x86|riscv64|mips64|mips)$")

    fun baseName(entry: String): String = entry.substringAfterLast('/').substringAfterLast('\\')

    fun detectFormat(fileName: String, zipEntryNames: List<String>?): InstallFormat? {
        val lowerName = fileName.lowercase()
        if (zipEntryNames == null) {
            return if (lowerName.endsWith(".apk")) InstallFormat.APK else null
        }
        val entries = zipEntryNames.map { it.lowercase() }
        val hasApkEntries = entries.any { it.endsWith(".apk") }
        if (!hasApkEntries) {
            // APK biasa juga berupa zip: AndroidManifest.xml di akar, tanpa .apk di dalamnya.
            return if ("androidmanifest.xml" in entries) InstallFormat.APK else null
        }
        return when {
            "manifest.json" in entries -> InstallFormat.XAPK
            "info.json" in entries -> InstallFormat.APKM
            else -> InstallFormat.APKS
        }
    }

    /** Nama ABI di nama split memakai `_` sebagai ganti `-`; kembalikan token ABI-nya atau null. */
    fun abiOfSplit(entry: String): String? {
        val stem = baseName(entry).removeSuffix(".apk").removeSuffix(".APK")
        return ABI_REGEX.find(stem)?.groupValues?.get(1)
    }

    private fun normalizeAbi(abi: String): String = abi.lowercase().replace('-', '_')

    private fun isBaseName(name: String): Boolean {
        val b = baseName(name).lowercase()
        return b == "base.apk" || b == "base-master.apk"
    }

    private fun looksLikeSplit(name: String): Boolean {
        val b = baseName(name).lowercase()
        return b.startsWith("split_") || b.startsWith("config.") || b.startsWith("base-") ||
            b.contains(".config.") || b.contains("_config.")
    }

    /**
     * Pilih split yang dipasang: base dulu, lalu semua split non-ABI (density/bahasa/fitur) dan hanya
     * satu split ABI terbaik (urutan [supportedAbis]) kalau ada yang cocok dengan HP ini.
     */
    fun selectSplits(apkEntryNames: List<String>, supportedAbis: List<String>): List<String> {
        if (apkEntryNames.isEmpty()) return emptyList()
        val base = apkEntryNames.firstOrNull { isBaseName(it) }
            ?: apkEntryNames.firstOrNull { !looksLikeSplit(it) }
            ?: apkEntryNames.first()
        val rest = apkEntryNames.filter { it != base }
        val abiSplits = rest.filter { abiOfSplit(it) != null }
        val others = rest.filter { abiOfSplit(it) == null }
        val bestAbi = supportedAbis.map { normalizeAbi(it) }.firstOrNull { abi ->
            abiSplits.any { abiOfSplit(it) == abi }
        }
        val keptAbi = if (bestAbi == null) emptyList() else abiSplits.filter { abiOfSplit(it) == bestAbi }
        // Base sendiri bisa berupa split ABI-only? Tidak; base selalu dipertahankan.
        return listOf(base) + others + keptAbi
    }

    /** True kalau paket punya split ABI tapi tidak satu pun cocok dengan [supportedAbis]. */
    fun abiSplitMissing(apkEntryNames: List<String>, supportedAbis: List<String>): Boolean {
        val abis = apkEntryNames.mapNotNull { abiOfSplit(it) }.toSet()
        if (abis.isEmpty()) return false
        return supportedAbis.none { normalizeAbi(it) in abis }
    }

    fun needsLowSdkBypass(sdkInt: Int, targetSdk: Int): Boolean =
        (sdkInt >= 35 && targetSdk < 24) || (sdkInt == 34 && targetSdk < 23)

    fun installKind(versionCode: Long, installedVersionCode: Long?): InstallKind = when {
        installedVersionCode == null -> InstallKind.NEW
        versionCode > installedVersionCode -> InstallKind.UPDATE
        versionCode < installedVersionCode -> InstallKind.DOWNGRADE
        else -> InstallKind.SAME
    }

    /** Beda tanda tangan hanya kalau kedua sisi punya sertifikat dan tidak ada yang sama. */
    fun signaturesMismatch(archive: Set<String>, installed: Set<String>): Boolean =
        archive.isNotEmpty() && installed.isNotEmpty() && archive.intersect(installed).isEmpty()

    // --- Perintah ---

    fun buildInstallCreateCommand(
        totalSize: Long,
        grantAll: Boolean,
        allowDowngrade: Boolean,
        needsLowSdkBypass: Boolean,
    ): String = buildString {
        append("cmd package install-create -r -S ").append(totalSize)
        if (grantAll) append(" -g")
        if (allowDowngrade) append(" -d")
        if (needsLowSdkBypass) append(" --bypass-low-target-sdk-block")
    }

    fun buildInstallWriteCommand(session: Int, size: Long, name: String): String =
        "cmd package install-write -S $size $session ${shellQuote(name)} -"

    fun buildInstallCommitCommand(session: Int): String = "cmd package install-commit $session"

    fun buildInstallAbandonCommand(session: Int): String = "cmd package install-abandon $session"

    /** Nama berkas di dalam sesi: hanya karakter aman, selalu berakhiran .apk. */
    fun safeSplitName(entry: String, index: Int): String {
        val cleaned = baseName(entry).replace(Regex("[^A-Za-z0-9._-]"), "_").ifEmpty { "split" }
        val withExt = if (cleaned.lowercase().endsWith(".apk")) cleaned else "$cleaned.apk"
        return "${index}_$withExt"
    }

    const val OBB_END_MARKER = "KODOK_OBB_END"
    const val OBB_FAIL_MARKER = "KODOK_OBB_FAIL"

    /** Perintah exec untuk menulis tepat [size] byte dari stdin ke [file] (path absolut). */
    fun buildObbWriteCommand(dir: String, file: String, size: Long): String =
        "sh -c " + shellQuote(
            "mkdir -p ${shellQuote(dir)} && head -c $size > ${shellQuote(file)} && echo $OBB_END_MARKER || echo $OBB_FAIL_MARKER",
        )

    fun buildObbStatCommand(file: String): String = "stat -c %s ${shellQuote(file)}"

    fun shellQuote(value: String): String = "'" + value.replace("'", "'\\''") + "'"

    // --- Parsing output ---

    private val SESSION_REGEX = Regex("created install session \\[(\\d+)]", RegexOption.IGNORE_CASE)
    private val FAILURE_REGEX = Regex("^Failure\\s*\\[([A-Za-z0-9_]+)(?::\\s*(.*?))?]\\s*$")

    fun parseCreatedSession(out: String): Int? =
        SESSION_REGEX.find(out)?.groupValues?.get(1)?.toIntOrNull()

    fun parseInstallResult(out: String): InstallOutcome {
        val lines = out.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.toList()
        if (lines.any { it.startsWith("Success") }) return InstallOutcome(true, null, "Terpasang")
        for (line in lines) {
            val m = FAILURE_REGEX.find(line)
            if (m != null) {
                val code = m.groupValues[1]
                val detail = m.groupValues[2]
                return InstallOutcome(false, code, installErrorMessage(code, detail.ifEmpty { line }))
            }
        }
        val loose = lines.firstOrNull { it.startsWith("Failure") }
        if (loose != null) {
            val code = Regex("INSTALL_[A-Z0-9_]+").find(loose)?.value
            return InstallOutcome(false, code, installErrorMessage(code, loose))
        }
        val err = lines.firstOrNull { it.startsWith("Error:") || it.startsWith("Exception") }
        if (err != null) {
            return InstallOutcome(false, null, installErrorMessage(null, err.removePrefix("Error:").trim()))
        }
        val raw = lines.joinToString(" ").take(300)
        return InstallOutcome(false, null, if (raw.isEmpty()) "Tidak ada respons dari perintah pemasangan" else raw)
    }

    fun installErrorMessage(code: String?, raw: String): String {
        val c = code ?: ""
        return when {
            c == "INSTALL_FAILED_USER_RESTRICTED" ->
                "HyperOS memblokir pemasangan lewat ADB. Nyalakan 'Instal via USB' di Opsi Pengembang (perlu akun Mi), lalu coba lagi."
            c == "INSTALL_FAILED_VERSION_DOWNGRADE" ->
                "Versi lebih lama dari yang terpasang. Aktifkan 'Izinkan downgrade' (biasanya hanya berhasil untuk app debuggable)."
            c == "INSTALL_FAILED_UPDATE_INCOMPATIBLE" || c == "INSTALL_FAILED_SHARED_USER_INCOMPATIBLE" ->
                "Tanda tangan berbeda dengan app yang terpasang. Uninstall app lama dulu (data app akan hilang), lalu pasang lagi."
            c == "INSTALL_FAILED_DEPRECATED_SDK_VERSION" ->
                "App terlalu lama untuk Android ini (targetSdk lama). Kakas sudah mencoba bypass; kalau tetap gagal, ROM memblokirnya."
            c == "INSTALL_FAILED_NO_MATCHING_ABIS" ->
                "Arsitektur CPU app tidak cocok dengan HP ini (ABI tidak didukung)."
            c == "INSTALL_FAILED_INSUFFICIENT_STORAGE" ->
                "Penyimpanan HP tidak cukup untuk memasang app ini."
            c == "INSTALL_FAILED_MISSING_SPLIT" ->
                "Split yang dibutuhkan app tidak lengkap di paket ini."
            c == "INSTALL_FAILED_INVALID_APK" || c.startsWith("INSTALL_PARSE_FAILED") ->
                "File APK tidak valid atau rusak ($c)."
            c == "INSTALL_FAILED_ABORTED" || c.contains("VERIFICATION") ->
                "Dibatalkan atau ditolak Play Protect / konfirmasi HyperOS."
            raw.isNotBlank() -> raw.trim().take(300)
            c.isNotEmpty() -> c
            else -> "Pemasangan gagal"
        }
    }

    // --- XAPK ---

    /**
     * Baca `expansions[]` dari manifest.json XAPK. Hanya path persis di bawah `Android/obb/<packageName>/`
     * (setelah normalisasi) yang diterima; path absolut, `..`, atau paket lain ditolak.
     */
    fun parseXapkObbs(manifestJson: String, packageName: String): XapkObbs {
        val valid = ArrayList<ObbEntry>()
        val rejected = ArrayList<String>()
        val arr = runCatching { JSONObject(manifestJson).optJSONArray("expansions") }.getOrNull()
            ?: return XapkObbs(emptyList(), emptyList())
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val installPath = o.optString("install_path", "")
            val zipEntry = o.optString("file", "").ifEmpty { installPath }
            val normalized = normalizeObbPath(installPath, packageName)
            if (normalized == null || zipEntry.isEmpty()) {
                rejected.add(installPath.ifEmpty { zipEntry })
            } else {
                valid.add(ObbEntry(zipEntry, normalized))
            }
        }
        return XapkObbs(valid, rejected)
    }

    /** Kembalikan path relatif ternormalisasi `Android/obb/<pkg>/<file>` atau null kalau tidak aman. */
    fun normalizeObbPath(installPath: String, packageName: String): String? {
        if (installPath.isEmpty() || installPath.contains('\u0000')) return null
        val p = installPath.replace('\\', '/')
        if (p.startsWith("/")) return null
        val parts = p.split('/')
        if (parts.any { it.isEmpty() || it == "." || it == ".." }) return null
        if (parts.size < 4) return null
        if (parts[0] != "Android" || parts[1] != "obb" || parts[2] != packageName) return null
        return parts.joinToString("/")
    }
}
