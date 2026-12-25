package id.kodok.bridge.diag

import id.kodok.bridge.safety.SafetyGuard
import id.kodok.bridge.t
import kotlin.math.roundToInt

data class CpuStat(val total: Long, val idle: Long)

data class StorageStats(val totalBytes: Long, val freeBytes: Long)

data class BatteryEntry(
    val uid: String,
    val numericUid: Int,
    val mah: Double?,
    val backgroundMah: Double?,
    val wakelockMs: Long,
    val wakelockTag: String?,
    val wakelockCount: Int,
)

data class BatteryUsage(
    val designMah: Int?,
    val fullMah: Int?,
    val healthPercent: Int?,
    val healthSource: String?,
    val cycleCount: Int?,
    val onBatteryMs: Long?,
    val screenOnMs: Long?,
    val dischargedMah: Double?,
    val drainMah: Double?,
    val entries: List<BatteryEntry>,
)

/** Lama dipakai per paket (ms). */
data class UsageData(
    val today: Map<String, Long>,
    val week: Map<String, Long>,
    val weekStart: Long?,
)

data class NetBytes(val wifi: Long, val mobile: Long) {
    val total: Long get() = wifi + mobile
    operator fun plus(other: NetBytes) = NetBytes(wifi + other.wifi, mobile + other.mobile)
}

/** Internet per uid. */
data class NetUsage(
    val today: Map<Int, NetBytes>,
    val week: Map<Int, NetBytes>,
)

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

    /**
     * Pola sed buat baris `ident=` di `dumpsys netstats detail` (grup: tipe, uid). `ratType=` nggak ikut
     * ketangkap karena T-nya besar.
     */
    const val NETSTATS_IDENT_PATTERN = """^.*type=([A-Z0-9]+).* uid=(-?[0-9]+) .*$"""

    private const val DECIMAL = """([0-9]+(?:[.,][0-9]+)?)"""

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

        // Cuma Temperature{...}: CoolingDevice{ dan TemperatureThreshold{ juga punya mValue.
        val tempPattern = Regex("""\bTemperature\{mValue=([0-9]+(?:\.[0-9]+)?)""")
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

        val marker = "Current temperatures from HAL:"
        val current = if (marker in raw) raw.substringAfter(marker) else raw
        for (match in tempPattern.findAll(current)) {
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
            .ifBlank {
                t(
                    "Belum ada frame UI terekam buat paket ini (buka aplikasinya sebentar lalu ukur lagi).",
                    "No UI frames recorded for this package yet (open the app for a moment, then measure again).",
                )
            }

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

    /** `1000`, `u0a123` (10123), `u999a254`, `u999s1001`; selain itu null. */
    fun parseAndroidUid(token: String): Int? {
        token.toIntOrNull()?.let { return it }
        val match = Regex("""^u(\d+)([as])(\d+)$""").find(token) ?: return null
        val (user, kind, id) = match.destructured
        val userId = user.toIntOrNull() ?: return null
        val appId = id.toIntOrNull() ?: return null
        return userId * 100_000 + (if (kind == "a") 10_000 else 0) + appId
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

    /** Baris `cpu ...` dari /proc/stat: user nice system idle iowait irq softirq steal. */
    fun parseCpuStat(raw: String): CpuStat? {
        val parts = raw.trim().split(Regex("\\s+"))
        if (parts.firstOrNull() != "cpu") return null
        val nums = parts.drop(1).take(8).map { it.toLongOrNull() ?: return null }
        if (nums.size < 5) return null
        return CpuStat(total = nums.sum(), idle = nums[3] + nums[4])
    }

    /** Baris terakhir `df -k <path>`: filesystem, total, terpakai, sisa (KB). */
    fun parseDf(raw: String): StorageStats? {
        val last = raw.lineSequence().map { it.trim() }.lastOrNull { it.isNotEmpty() } ?: return null
        val parts = last.split(Regex("\\s+"))
        val total = parts.getOrNull(1)?.toLongOrNull() ?: return null
        val free = parts.getOrNull(3)?.toLongOrNull() ?: return null
        if (total <= 0) return null
        return StorageStats(totalBytes = total * 1024, freeBytes = free * 1024)
    }

    private fun decimal(text: String): Double = text.replace(',', '.').toDouble()

    private fun numberAfter(raw: String, label: String): Double? =
        Regex("$label\\s*$DECIMAL").find(raw)?.groupValues?.get(1)?.let { decimal(it) }

    /**
     * Gabungan `dumpsys batterystats` (tersaring), `__BAT__` + `dumpsys battery`,
     * dan `__CYCLE__` + `CYCLE_COUNT=n`.
     */
    fun parseBatteryUsage(raw: String): BatteryUsage {
        val stats = raw.substringBefore("__BAT__")
        val rest = raw.substringAfter("__BAT__", "")
        val battery = rest.substringBefore("__CYCLE__")
        val cycle = Regex("""CYCLE_COUNT=(\d+)""").find(rest.substringAfter("__CYCLE__", ""))
            ?.groupValues?.get(1)?.toIntOrNull()?.takeIf { it > 0 }

        fun duration(label: String): Long? =
            Regex("""(?m)^\s*$label:\s*([^(\r\n]+)""").find(stats)?.groupValues?.get(1)?.let { parseDurationMs(it) }

        // Kesehatan: kapasitas hasil belajar sistem; kalau nggak ada, ditaksir dari charge counter.
        val design = numberAfter(stats, "Estimated battery capacity:")?.toInt()?.takeIf { it > 0 }
        val learned = numberAfter(stats, "Last learned battery capacity:")?.toInt()?.takeIf { it > 0 }
        val level = parseBatteryDumpsys(battery).level
        val counterUah = numberAfter(battery, "Charge counter:")?.takeIf { it > 0 }
        val fromCounter = if (level >= 50 && counterUah != null) {
            (counterUah / 1000.0 / (level / 100.0)).roundToInt()
        } else {
            null
        }
        var full = learned ?: fromCounter
        var percent = if (design != null) full?.let { (it * 100.0 / design).roundToInt() } else null
        if (percent != null && percent !in 30..110) {
            percent = null
            full = null
        }
        val source = when {
            full == null -> null
            learned != null -> "learned"
            else -> "counter"
        }

        val power = stats.substringAfter("Estimated power use", "")
        val uidLine = Regex("""^(?:UID|Uid)\s+(\S+):\s+$DECIMAL(.*)$""")
        val backgroundToken = Regex("""\b(?:bg|fgs|cached):\s*$DECIMAL""")
        val merged = LinkedHashMap<Int, BatteryEntry>()
        for (line in power.lineSequence()) {
            val m = uidLine.find(line.trim()) ?: continue
            val uid = parseAndroidUid(m.groupValues[1]) ?: continue
            val parts = backgroundToken.findAll(m.groupValues[3]).map { decimal(it.groupValues[1]) }.toList()
            // UID sistem nggak punya pembagian depan/belakang yang berarti.
            val background = if (parts.isEmpty() || uid % 100_000 < 10_000) null else parts.sum()
            merged[uid] = BatteryEntry(m.groupValues[1], uid, decimal(m.groupValues[2]), background, 0L, null, 0)
        }
        for ((uid, locks) in parseWakelocks(stats) { null to "" }.groupBy { parseAndroidUid(it.uid) }) {
            if (uid == null) continue
            val base = merged[uid] ?: BatteryEntry(locks.first().uid, uid, null, null, 0L, null, 0)
            merged[uid] = base.copy(
                wakelockMs = locks.sumOf { it.durationMs },
                wakelockTag = locks.maxByOrNull { it.durationMs }?.tag,
                wakelockCount = locks.sumOf { it.count },
            )
        }

        return BatteryUsage(
            designMah = design,
            fullMah = full,
            healthPercent = percent?.coerceAtMost(100),
            healthSource = source,
            cycleCount = cycle,
            onBatteryMs = duration("Time on battery"),
            screenOnMs = duration("Screen on"),
            dischargedMah = numberAfter(stats, "(?m)^\\s*Discharge:"),
            drainMah = numberAfter(power, "Computed drain:"),
            entries = merged.values
                .filter { (it.mah ?: 0.0) >= 0.5 || it.wakelockMs >= 60_000L }
                .sortedWith(compareByDescending<BatteryEntry> { it.mah ?: -1.0 }.thenByDescending { it.wakelockMs })
                .take(25),
        )
    }

    /** Baris pertama `date '+%s %H %M %S'` -> (sekarang, tengah malam) dalam detik. */
    private fun parseClock(raw: String): Pair<Long, Long>? {
        val head = raw.trimStart().substringBefore('\n').trim().split(Regex("\\s+")).map { it.toLongOrNull() }
        if (head.size != 4) return null
        val (now, hour, minute, second) = head.map { it ?: return null }
        return now to now - (hour * 3600 + minute * 60 + second)
    }

    /**
     * `date` + `dumpsys usagestats -c` tersaring. Hari ini dihitung dari event (aktif selama ada
     * instance yang RESUMED), minggu ini dari totalTimeUsed bagian weekly.
     */
    fun parseUsageStats(raw: String): UsageData {
        val clock = parseClock(raw) ?: return UsageData(emptyMap(), emptyMap(), null)
        val now = clock.first * 1000
        val midnight = clock.second * 1000

        val today = LinkedHashMap<String, Long>()
        val week = LinkedHashMap<String, Long>()
        var weekStart: Long? = null
        var weekly = false
        val active = HashMap<String, MutableSet<String>>()
        val startedAt = HashMap<String, Long>()

        fun close(pkg: String, end: Long) {
            val from = maxOf(startedAt[pkg] ?: return, midnight)
            val to = minOf(end, now)
            if (to > from) today.merge(pkg, to - from, Long::plus)
        }

        fun closeAll(end: Long) {
            for ((pkg, instances) in active) {
                if (instances.isNotEmpty()) close(pkg, end)
                instances.clear()
            }
        }

        val timeRegex = Regex("""\btime=(\d+)""")
        val typeRegex = Regex("""\btype=(\S+)""")
        val packageRegex = Regex("""\bpackage=(\S+)""")
        val instanceRegex = Regex("""\binstanceId=(\d+)""")
        val totalRegex = Regex("""\btotalTimeUsed=(\d+)(?:\s|$)""")
        val beginRegex = Regex("""^beginTime=(\d+)""")

        fun Regex.value(line: String): String? = find(line)?.groupValues?.get(1)

        for (line in raw.lineSequence()) {
            val t = line.trim()
            if ("weekly stats" in t) {
                weekly = true
                continue
            }
            if (weekly) {
                if (weekStart == null) weekStart = beginRegex.value(t)?.toLongOrNull()
                val pkg = packageRegex.value(t) ?: continue
                val ms = totalRegex.value(t)?.toLongOrNull() ?: continue
                week.merge(pkg, ms, Long::plus)
                continue
            }
            val time = timeRegex.value(t)?.toLongOrNull() ?: continue
            val type = typeRegex.value(t) ?: continue
            if (type == "SCREEN_NON_INTERACTIVE" || type == "DEVICE_SHUTDOWN") {
                closeAll(time)
                continue
            }
            val pkg = packageRegex.value(t) ?: continue
            val instance = instanceRegex.value(t).orEmpty()
            when (type) {
                "ACTIVITY_RESUMED" -> {
                    val instances = active.getOrPut(pkg) { mutableSetOf() }
                    if (instances.isEmpty()) startedAt[pkg] = time
                    instances.add(instance)
                }
                "ACTIVITY_PAUSED", "ACTIVITY_STOPPED" -> {
                    val instances = active[pkg] ?: continue
                    if (instances.remove(instance) && instances.isEmpty()) close(pkg, time)
                }
            }
        }
        closeAll(now)

        return UsageData(today = today, week = week, weekStart = weekStart)
    }

    /** `date` + `dumpsys netstats detail` tersaring: baris `I <tipe> <uid>` lalu `st=.. rb=.. tb=..`. */
    fun parseNetstats(raw: String): NetUsage {
        val midnight = parseClock(raw)?.second ?: return NetUsage(emptyMap(), emptyMap())
        val weekStart = midnight - 6 * 86_400L

        val today = LinkedHashMap<Int, NetBytes>()
        val week = LinkedHashMap<Int, NetBytes>()
        var uid: Int? = null
        var wifi = false
        val bucket = Regex("""^st=(\d+).*?\brb=(\d+).*?\btb=(\d+)""")

        for (line in raw.lineSequence()) {
            val t = line.trim()
            when {
                t.startsWith("I ") -> {
                    val parts = t.split(' ')
                    val type = parts.getOrNull(1)
                    wifi = type == "1" || type == "WIFI"
                    val known = wifi || type == "0" || type == "MOBILE"
                    uid = if (known) parts.getOrNull(2)?.toIntOrNull() else null
                }
                // Baris ident yang nggak kena sed: jangan numpang ke uid sebelumnya.
                t.startsWith("ident=") -> uid = null
                else -> {
                    val id = uid ?: continue
                    val m = bucket.find(t) ?: continue
                    val (st, rb, tb) = m.destructured
                    val start = st.toLong()
                    if (start < weekStart) continue
                    val total = rb.toLong() + tb.toLong()
                    val bytes = if (wifi) NetBytes(total, 0) else NetBytes(0, total)
                    week.merge(id, bytes, NetBytes::plus)
                    if (start >= midnight) today.merge(id, bytes, NetBytes::plus)
                }
            }
        }
        return NetUsage(today = today, week = week)
    }

    /** `ps -A -o RSS,NAME`: KB dijumlah per nama sebelum ':'; cuma nama paket dan system_server. */
    fun parsePsRss(raw: String): Map<String, Long> {
        val out = LinkedHashMap<String, Long>()
        for (line in raw.lineSequence()) {
            val parts = line.trim().split(Regex("\\s+"), limit = 2)
            val kb = parts[0].toLongOrNull() ?: continue
            val name = parts.getOrNull(1)?.substringBefore(':') ?: continue
            if (name != "system_server" && !SafetyGuard.isValidPackageName(name)) continue
            out.merge(name, kb, Long::plus)
        }
        return out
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
