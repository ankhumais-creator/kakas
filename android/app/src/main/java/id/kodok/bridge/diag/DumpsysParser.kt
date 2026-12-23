package id.kodok.bridge.diag

data class MemoryStats(
    val totalMb: Int,
    val availableMb: Int,
    val usedMb: Int,
)

data class BatteryStats(
    val level: Int,
    val status: String,
    val tempC: Double,
    val voltageMv: Int,
)

data class ThermalStats(
    val status: String,
    val maxTempC: Double?,
)

data class GfxStats(
    val packageName: String,
    val totalFrames: Int,
    val jankyFrames: Int,
    val jankyPercent: Double,
    val p50Ms: Int?,
    val p90Ms: Int?,
    val p95Ms: Int?,
    val p99Ms: Int?,
    val rawSnippet: String,
)

data class DisplayStats(
    val physicalWidth: Int,
    val physicalHeight: Int,
    val overrideWidth: Int?,
    val overrideHeight: Int?,
    val physicalDensity: Int,
    val overrideDensity: Int?,
)

data class WakelockStats(
    val uid: String,
    val packageName: String?,
    val label: String,
    val tag: String,
    val durationText: String,
    val durationMs: Long,
    val count: Int,
)

data class DiskCacheReport(
    val totalAppCacheBytes: Long,
    val topCaches: List<Pair<String, Long>>,
)

/** Ringkasan `dumpsys package <pkg>` untuk user 0 (dipakai inspeksi paket HP lain). */
data class PackageDump(
    val packageName: String,
    val versionName: String?,
    val versionCode: Long,
    val firstInstallTime: Long,
    val lastUpdateTime: Long,
    val codePath: String?,
    val installerPackage: String?,
    val isSystem: Boolean,
    /** `installed=` pada baris `User 0:`; null bila baris tidak ada. */
    val installed: Boolean?,
    /** `enabled=` pada baris `User 0:` (0 default, 1 enabled, 2/3/4 disabled); null bila tidak ada. */
    val enabledState: Int?,
    val suspended: Boolean,
)

object DumpsysParser {

    fun parseProcMeminfo(raw: String): MemoryStats {
        var totalKb = 0L
        var availableKb = 0L
        var freeKb = 0L

        for (line in raw.lineSequence()) {
            val trimmed = line.trim()
            when {
                trimmed.startsWith("MemTotal:") -> totalKb = extractKb(trimmed)
                trimmed.startsWith("MemAvailable:") -> availableKb = extractKb(trimmed)
                trimmed.startsWith("MemFree:") -> freeKb = extractKb(trimmed)
            }
        }

        val effectiveAvailKb = if (availableKb > 0) availableKb else freeKb
        val totalMb = (totalKb / 1024L).toInt().coerceAtLeast(0)
        val availMb = (effectiveAvailKb / 1024L).toInt().coerceIn(0, totalMb)
        val usedMb = (totalMb - availMb).coerceAtLeast(0)
        return MemoryStats(totalMb = totalMb, availableMb = availMb, usedMb = usedMb)
    }

    private fun extractKb(line: String): Long {
        val parts = line.split(Regex("\\s+"))
        return parts.getOrNull(1)?.toLongOrNull() ?: 0L
    }

    fun parseBatteryDumpsys(raw: String): BatteryStats {
        var level = 0
        var scale = 100
        var statusCode = 1
        var tempTenths = 0
        var voltage = 0

        for (line in raw.lineSequence()) {
            val trimmed = line.trim()
            val idx = trimmed.indexOf(':')
            if (idx <= 0) continue
            val key = trimmed.substring(0, idx).trim()
            val value = trimmed.substring(idx + 1).trim()
            when (key) {
                "level" -> level = value.toIntOrNull() ?: level
                "scale" -> scale = (value.toIntOrNull() ?: 100).coerceAtLeast(1)
                "status" -> statusCode = value.toIntOrNull() ?: statusCode
                "temperature" -> tempTenths = value.toIntOrNull() ?: tempTenths
                "voltage" -> voltage = value.toIntOrNull() ?: voltage
            }
        }

        val pct = ((level * 100.0) / scale).toInt().coerceIn(0, 100)
        val statusText = when (statusCode) {
            2 -> "Charging"
            3 -> "Discharging"
            4 -> "Not charging"
            5 -> "Full"
            else -> "Unknown"
        }
        val voltageMv = if (voltage > 100_000) voltage / 1000 else voltage

        return BatteryStats(
            level = pct,
            status = statusText,
            tempC = tempTenths / 10.0,
            voltageMv = voltageMv,
        )
    }

    fun parseThermalDumpsys(raw: String): ThermalStats {
        var status = "NONE"
        var maxTemp: Double? = null

        val tempPattern = Regex("""mValue=([0-9]+(?:\.[0-9]+)?)""")
        val statusPattern = Regex("""Thermal Status:\s*(\d+)""")

        statusPattern.find(raw)?.groupValues?.getOrNull(1)?.toIntOrNull()?.let { code ->
            status = when (code) {
                0 -> "NONE"
                1 -> "LIGHT"
                2 -> "MODERATE"
                3 -> "SEVERE"
                4 -> "CRITICAL"
                5 -> "EMERGENCY"
                6 -> "SHUTDOWN"
                else -> "STATUS_$code"
            }
        }

        for (match in tempPattern.findAll(raw)) {
            val value = match.groupValues[1].toDoubleOrNull() ?: continue
            if (value in -10.0..120.0) {
                if (maxTemp == null || value > maxTemp) {
                    maxTemp = value
                }
            }
        }

        return ThermalStats(status = status, maxTempC = maxTemp)
    }

    fun detectMiuiSecurityBlock(output: String): Boolean {
        val lower = output.lowercase()
        if (lower.contains("cannot disable system packages")) return false
        if (lower.contains("cannot disable") && lower.contains("no root permission")) return false
        if (lower.contains("cannot suspend") && lower.contains("no root permission")) return false
        return lower.contains("permission denial") ||
            lower.contains("securityexception") ||
            lower.contains("neither user 2000 nor current process") ||
            lower.contains("inject_events") ||
            lower.contains("not allowed to change")
    }

    fun parseGfxInfo(packageName: String, raw: String): GfxStats {
        val totalFrames = Regex("""Total frames rendered:\s*(\d+)""")
            .find(raw)?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 0
        val jankyMatch = Regex("""Janky frames:\s*(\d+)\s*\(([0-9]+(?:\.[0-9]+)?)%\)""")
            .find(raw)
        val jankyFrames = jankyMatch?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 0
        val jankyPercent = jankyMatch?.groupValues?.getOrNull(2)?.toDoubleOrNull()
            ?: if (totalFrames > 0) ((jankyFrames * 1000.0 / totalFrames).toInt() / 10.0) else 0.0

        val p50 = Regex("""50th percentile:\s*(\d+)ms""").find(raw)?.groupValues?.getOrNull(1)?.toIntOrNull()
        val p90 = Regex("""90th percentile:\s*(\d+)ms""").find(raw)?.groupValues?.getOrNull(1)?.toIntOrNull()
        val p95 = Regex("""95th percentile:\s*(\d+)ms""").find(raw)?.groupValues?.getOrNull(1)?.toIntOrNull()
        val p99 = Regex("""99th percentile:\s*(\d+)ms""").find(raw)?.groupValues?.getOrNull(1)?.toIntOrNull()

        val snippet = raw.lineSequence()
            .filter {
                val t = it.trim()
                t.startsWith("Total frames") ||
                    t.startsWith("Janky frames") ||
                    t.contains("percentile:") ||
                    t.startsWith("Number ")
            }
            .take(10)
            .joinToString("\n")
            .ifBlank { "Belum ada frame UI terekam untuk paket ini (buka aplikasinya sebentar lalu ukur lagi)." }

        return GfxStats(
            packageName = packageName,
            totalFrames = totalFrames,
            jankyFrames = jankyFrames,
            jankyPercent = jankyPercent,
            p50Ms = p50,
            p90Ms = p90,
            p95Ms = p95,
            p99Ms = p99,
            rawSnippet = snippet,
        )
    }

    fun parseWmDisplay(sizeRaw: String, densityRaw: String): DisplayStats {
        val physSize = Regex("""Physical size:\s*(\d+)x(\d+)""").find(sizeRaw)
        val ovSize = Regex("""Override size:\s*(\d+)x(\d+)""").find(sizeRaw)
        val physDens = Regex("""Physical density:\s*(\d+)""").find(densityRaw)
        val ovDens = Regex("""Override density:\s*(\d+)""").find(densityRaw)

        return DisplayStats(
            physicalWidth = physSize?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 0,
            physicalHeight = physSize?.groupValues?.getOrNull(2)?.toIntOrNull() ?: 0,
            overrideWidth = ovSize?.groupValues?.getOrNull(1)?.toIntOrNull(),
            overrideHeight = ovSize?.groupValues?.getOrNull(2)?.toIntOrNull(),
            physicalDensity = physDens?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 0,
            overrideDensity = ovDens?.groupValues?.getOrNull(1)?.toIntOrNull(),
        )
    }

    fun parseWakelocks(
        raw: String,
        uidResolver: (Int) -> Pair<String?, String>,
    ): List<WakelockStats> {
        val lineRegex = Regex(
            """Wake lock\s+(\S+)\s+(.+?):\s+(.+?)\s+\((\d+)\s+times\)""",
        )
        val out = mutableListOf<WakelockStats>()

        for (line in raw.lineSequence()) {
            val match = lineRegex.find(line.trim()) ?: continue
            val uidToken = match.groupValues[1]
            val tag = match.groupValues[2].trim()
            val durText = match.groupValues[3].trim()
            val count = match.groupValues[4].toIntOrNull() ?: 0

            val numericUid = parseAndroidUid(uidToken)
            val (pkgName, label) = if (numericUid != null) {
                uidResolver(numericUid)
            } else {
                null to uidToken
            }

            out.add(
                WakelockStats(
                    uid = uidToken,
                    packageName = pkgName,
                    label = label,
                    tag = tag,
                    durationText = durText,
                    durationMs = parseDurationMs(durText),
                    count = count,
                ),
            )
        }

        return out.sortedByDescending { it.durationMs }.take(25)
    }

    fun parseAndroidUid(token: String): Int? {
        token.toIntOrNull()?.let { return it }
        val appMatch = Regex("""^u0a(\d+)$""").find(token) ?: return null
        val appId = appMatch.groupValues[1].toIntOrNull() ?: return null
        return 10_000 + appId
    }

    fun parseDurationMs(text: String): Long {
        var total = 0L
        Regex("""(\d+)\s*d""").find(text)?.groupValues?.get(1)?.toLongOrNull()?.let { total += it * 86_400_000L }
        Regex("""(\d+)\s*h""").find(text)?.groupValues?.get(1)?.toLongOrNull()?.let { total += it * 3_600_000L }
        Regex("""(\d+)\s*m(?!s)""").find(text)?.groupValues?.get(1)?.toLongOrNull()?.let { total += it * 60_000L }
        Regex("""(\d+)\s*s\b""").find(text)?.groupValues?.get(1)?.toLongOrNull()?.let { total += it * 1_000L }
        Regex("""(\d+)\s*ms""").find(text)?.groupValues?.get(1)?.toLongOrNull()?.let { total += it }
        return total
    }

    fun parseDiskstatsCaches(raw: String): DiskCacheReport {
        val totalAppCacheBytes = Regex("""App Cache Size:\s*(\d+)""")
            .find(raw)?.groupValues?.getOrNull(1)?.toLongOrNull() ?: 0L

        val pkgRaw = Regex("""Package Names:\s*\[([^\]]*)]""")
            .find(raw)?.groupValues?.getOrNull(1) ?: ""
        val sizeRaw = Regex("""Cache Sizes:\s*\[([^\]]*)]""")
            .find(raw)?.groupValues?.getOrNull(1) ?: ""

        val packages = if (pkgRaw.isBlank()) {
            emptyList()
        } else {
            pkgRaw.split(',').map { it.trim().trim('"') }
        }
        val sizes = if (sizeRaw.isBlank()) {
            emptyList()
        } else {
            sizeRaw.split(',').map { it.trim().toLongOrNull() ?: 0L }
        }

        val count = minOf(packages.size, sizes.size)
        val topCaches = buildList {
            for (i in 0 until count) {
                val pkg = packages[i]
                val bytes = sizes[i]
                if (pkg.isNotBlank() && bytes > 0L) {
                    add(pkg to bytes)
                }
            }
        }.sortedByDescending { it.second }.take(15)

        return DiskCacheReport(
            totalAppCacheBytes = totalAppCacheBytes,
            topCaches = topCaches,
        )
    }

    fun parseAppOpsMode(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.isEmpty() || trimmed.contains("No operations", ignoreCase = true)) {
            return "default"
        }
        val match = Regex("""\b(allow|ignore|deny|default|foreground)\b""", RegexOption.IGNORE_CASE)
            .find(trimmed)
        val mode = match?.groupValues?.getOrNull(1)?.lowercase()
        return when (mode) {
            "allow", "ignore", "deny", "default" -> mode
            "foreground" -> "allow"
            else -> "default"
        }
    }

    /**
     * Mengurai `dumpsys package <pkg>`: blok `Package [<pkg>] (...)` pertama di bagian "Packages:".
     * Waktu `yyyy-MM-dd HH:mm:ss` dibaca memakai [zone] (zona waktu HP). Null bila blok tidak ditemukan.
     */
    fun parsePackageDump(raw: String, zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): PackageDump? {
        val lines = raw.lineSequence().toList()
        val headerRegex = Regex("""^(\s*)Package \[([^\]]+)]""")
        var start = -1
        var indent = 0
        var pkgName = ""
        for ((i, line) in lines.withIndex()) {
            val m = headerRegex.find(line) ?: continue
            start = i
            indent = m.groupValues[1].length
            pkgName = m.groupValues[2]
            break
        }
        if (start < 0) return null

        var versionName: String? = null
        var versionCode = 0L
        var firstInstall = 0L
        var lastUpdate = 0L
        var codePath: String? = null
        var installer: String? = null
        var isSystem = false
        var installed: Boolean? = null
        var enabledState: Int? = null
        var suspended = false

        for (i in start + 1 until lines.size) {
            val line = lines[i]
            if (line.isBlank()) continue
            val lineIndent = line.length - line.trimStart().length
            if (lineIndent <= indent) break
            val t = line.trim()
            when {
                t.startsWith("versionCode=") && versionCode == 0L ->
                    versionCode = Regex("""^versionCode=(\d+)""").find(t)?.groupValues?.get(1)?.toLongOrNull() ?: 0L
                t.startsWith("versionName=") && versionName == null ->
                    versionName = t.removePrefix("versionName=").trim().takeIf { it.isNotEmpty() && it != "null" }
                t.startsWith("codePath=") && codePath == null ->
                    codePath = t.removePrefix("codePath=").trim().takeIf { it.isNotEmpty() && it != "null" }
                t.startsWith("installerPackageName=") && installer == null ->
                    installer = t.removePrefix("installerPackageName=").trim().takeIf { it.isNotEmpty() && it != "null" }
                t.startsWith("lastUpdateTime=") && lastUpdate == 0L ->
                    lastUpdate = parseDumpTime(t.removePrefix("lastUpdateTime="), zone)
                t.startsWith("firstInstallTime=") && firstInstall == 0L ->
                    firstInstall = parseDumpTime(t.removePrefix("firstInstallTime="), zone)
                t.startsWith("flags=[") || t.startsWith("pkgFlags=[") -> {
                    val tokens = t.substringAfter('[').substringBeforeLast(']').trim().split(Regex("\\s+"))
                    if ("SYSTEM" in tokens) isSystem = true
                }
                t.startsWith("User 0:") -> {
                    Regex("""\binstalled=(true|false)""").find(t)?.groupValues?.get(1)?.let { installed = it == "true" }
                    Regex("""\benabled=(\d+)""").find(t)?.groupValues?.get(1)?.toIntOrNull()?.let { enabledState = it }
                    suspended = Regex("""\bsuspended=true""").containsMatchIn(t)
                }
            }
        }

        return PackageDump(
            packageName = pkgName,
            versionName = versionName,
            versionCode = versionCode,
            firstInstallTime = firstInstall,
            lastUpdateTime = lastUpdate,
            codePath = codePath,
            installerPackage = installer,
            isSystem = isSystem,
            installed = installed,
            enabledState = enabledState,
            suspended = suspended,
        )
    }

    /** `2026-12-01 08:09:10` -> epoch ms (0 bila formatnya lain). */
    fun parseDumpTime(text: String, zone: java.time.ZoneId = java.time.ZoneId.systemDefault()): Long {
        val t = text.trim()
        return runCatching {
            java.time.LocalDateTime
                .parse(t, java.time.format.DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss"))
                .atZone(zone)
                .toInstant()
                .toEpochMilli()
        }.getOrDefault(0L)
    }
}
