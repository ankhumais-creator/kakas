package id.kodok.bridge.bridge

import android.app.AppOpsManager
import android.app.usage.StorageStatsManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.os.Build
import android.os.Process
import android.os.storage.StorageManager
import android.provider.Settings
import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.diag.DiskCacheReport
import id.kodok.bridge.diag.DumpsysParser
import id.kodok.bridge.safety.ProfileOp
import id.kodok.bridge.safety.SafetyGuard
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

class DeviceInventoryService(
    private val context: Context,
    private val adb: KodokAdbManager,
    /** Non-null = mode HP lain: identitas HP B dari controller; data lain lewat shell HP B. */
    private val remoteIdentity: (() -> JSONObject?)? = null,
) {

    val isRemote: Boolean = remoteIdentity != null

    fun collectDeviceIdentity(): JSONObject {
        if (remoteIdentity != null) {
            return remoteIdentity.invoke() ?: JSONObject().apply {
                put("brand", "Unknown")
                put("model", "Unknown")
                put("manufacturer", "Unknown")
                put("release", "")
                put("sdkInt", 0)
                put("isMiuiOrHyperOs", false)
                put("miuiVersionName", "")
                put("securityAdbInput", "")
            }
        }
        val brand = Build.BRAND ?: "Unknown"
        val model = Build.MODEL ?: "Unknown"
        val manufacturer = Build.MANUFACTURER ?: "Unknown"
        val miuiVer = getSystemProperty("ro.miui.ui.version.name")
        val isMiui = miuiVer.isNotEmpty() ||
            brand.equals("xiaomi", ignoreCase = true) ||
            brand.equals("poco", ignoreCase = true) ||
            brand.equals("redmi", ignoreCase = true)

        return JSONObject().apply {
            put("brand", brand)
            put("model", model)
            put("manufacturer", manufacturer)
            put("release", Build.VERSION.RELEASE ?: "11+")
            put("sdkInt", Build.VERSION.SDK_INT)
            put("isMiuiOrHyperOs", isMiui)
            put("miuiVersionName", miuiVer)
            put("securityAdbInput", getSystemProperty("persist.security.adbinput"))
        }
    }

    suspend fun getDynamicProtectedPackages(): Set<String> {
        if (isRemote) return getRemoteProtectedPackages()
        val set = mutableSetOf<String>()
        set.add(context.packageName)
        val pm = context.packageManager

        // Protect active default launcher so user cannot be locked out of home screen
        val homeIntent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        val homeResolve = pm.resolveActivity(homeIntent, PackageManager.MATCH_DEFAULT_ONLY)
        homeResolve?.activityInfo?.packageName?.let { set.add(it) }

        // Protect active default dialer/IME if determinable
        val defaultIme = runCatching {
            Settings.Secure.getString(context.contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)
        }.getOrNull()
        defaultIme?.substringBefore('/')?.takeIf { it.isNotBlank() }?.let { set.add(it) }

        return set
    }

    /** Paket yang harus dilindungi di HP lain: launcher default, keyboard aktif, dan Kodok sendiri. */
    private suspend fun getRemoteProtectedPackages(): Set<String> {
        val set = mutableSetOf("id.kodok.bridge", "id.kodok.lite")
        val homeRaw = adb.exec(
            "cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME",
            timeoutMs = 10_000L,
            detectMiuiBlock = false,
        ).stdout
        parseResolveActivityPackage(homeRaw)?.let { set.add(it) }
        val imeRaw = adb.exec(
            "settings get secure default_input_method",
            timeoutMs = 10_000L,
            detectMiuiBlock = false,
        ).stdout
        parseImePackage(imeRaw)?.let { set.add(it) }
        return set
    }

    /** Label dari PackageManager HP ini bila paket yang sama terpasang di sini; selain itu nama paket. */
    private fun borrowedLabel(pkg: String): String {
        val pm = context.packageManager
        return runCatching { pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString() }
            .getOrDefault(pkg)
            .ifBlank { pkg }
    }

    suspend fun collectInventory(): JSONObject {
        val remote = isRemote
        if (remote && !adb.isConnected) throw IllegalStateException("HP lain belum tersambung")
        val pm = context.packageManager
        val dynamicProtected = getDynamicProtectedPackages()
        val allProtected = SafetyGuard.STATIC_PROTECTED_PACKAGES + dynamicProtected

        val installedSet = linkedSetOf<String>()
        val allSet = linkedSetOf<String>()
        val userSet = hashSetOf<String>()
        val disabledSet = hashSetOf<String>()

        if (adb.isConnected) {
            val batchCmd = "echo __INSTALLED__; pm list packages; echo __ALL__; pm list packages -u; echo __USER__; pm list packages -3; echo __DISABLED__; pm list packages -d"
            val raw = if (remote) {
                adb.exec(batchCmd, timeoutMs = 20_000L, detectMiuiBlock = false).stdout
            } else {
                runCatching { adb.exec(batchCmd, timeoutMs = 20_000L, detectMiuiBlock = false).stdout }.getOrDefault("")
            }
            var bucket = ""
            for (line in raw.lineSequence()) {
                val trimmed = line.trim()
                when (trimmed) {
                    "__INSTALLED__", "__ALL__", "__USER__", "__DISABLED__" -> bucket = trimmed
                    else -> {
                        if (!trimmed.startsWith("package:")) continue
                        val pkg = trimmed.removePrefix("package:").trim()
                        if (pkg.isEmpty()) continue
                        when (bucket) {
                            "__INSTALLED__" -> installedSet.add(pkg)
                            "__ALL__" -> allSet.add(pkg)
                            "__USER__" -> userSet.add(pkg)
                            "__DISABLED__" -> disabledSet.add(pkg)
                        }
                    }
                }
            }
        }

        if (remote && installedSet.isEmpty()) {
            throw IllegalStateException("Gagal membaca daftar aplikasi HP lain")
        }

        // Mode HP lain: JANGAN pakai PackageManager lokal (data HP ini) untuk flag/daftar paket.
        val pmApps = if (remote) {
            emptyMap()
        } else {
            pm.getInstalledApplications(
                PackageManager.MATCH_DISABLED_COMPONENTS or PackageManager.MATCH_UNINSTALLED_PACKAGES,
            ).associateBy { it.packageName }
        }
        val packagesJson = JSONArray()

        if (installedSet.isNotEmpty()) {
            for (pkg in installedSet) {
                val app = pmApps[pkg]
                val isSystem = if (userSet.isNotEmpty() || remote) {
                    pkg !in userSet
                } else {
                    ((app?.flags ?: 0) and ApplicationInfo.FLAG_SYSTEM) != 0
                }
                val label = if (app != null) {
                    runCatching { pm.getApplicationLabel(app).toString() }.getOrDefault(pkg).ifBlank { pkg }
                } else if (remote) {
                    borrowedLabel(pkg)
                } else {
                    pkg
                }
                val isSuspended = app != null && (app.flags and ApplicationInfo.FLAG_SUSPENDED) != 0
                val isEnabled = (app?.enabled ?: true) && !isSuspended && pkg !in disabledSet
                val isProtected = pkg in allProtected
                val category = inferCategory(pkg, label, isSystem)

                packagesJson.put(JSONObject().apply {
                    put("packageName", pkg)
                    put("label", label)
                    put("isSystem", isSystem)
                    put("isEnabled", isEnabled)
                    put("isUninstalled", false)
                    put("isProtected", isProtected)
                    put("category", category)
                })
            }

            for (pkg in allSet) {
                if (pkg in installedSet) continue
                val app = pmApps[pkg]
                val label = if (app != null) {
                    runCatching { pm.getApplicationLabel(app).toString() }.getOrDefault(pkg).ifBlank { pkg }
                } else if (remote) {
                    borrowedLabel(pkg)
                } else {
                    pkg
                }
                packagesJson.put(JSONObject().apply {
                    put("packageName", pkg)
                    put("label", label)
                    put("isSystem", true)
                    put("isEnabled", false)
                    put("isUninstalled", true)
                    put("isProtected", pkg in allProtected)
                    put("category", inferCategory(pkg, label, isSystem = true))
                })
            }
        } else {
            for (app in pmApps.values) {
                val pkg = app.packageName
                val isSystem = (app.flags and ApplicationInfo.FLAG_SYSTEM) != 0
                // MATCH_UNINSTALLED_PACKAGES juga memuat app yang di-uninstall untuk user ini.
                val isUninstalled = (app.flags and ApplicationInfo.FLAG_INSTALLED) == 0
                val label = runCatching { pm.getApplicationLabel(app).toString() }
                    .getOrDefault(pkg)
                    .ifBlank { pkg }
                val isSuspended = (app.flags and ApplicationInfo.FLAG_SUSPENDED) != 0
                val isEnabled = !isUninstalled && app.enabled && !isSuspended && pkg !in disabledSet
                val isProtected = pkg in allProtected
                val category = inferCategory(pkg, label, isSystem)

                packagesJson.put(JSONObject().apply {
                    put("packageName", pkg)
                    put("label", label)
                    put("isSystem", isSystem)
                    put("isEnabled", isEnabled)
                    put("isUninstalled", isUninstalled)
                    put("isProtected", isProtected)
                    put("category", category)
                })
            }
        }

        val settingsObj = collectSettingsSnapshot()

        return JSONObject().apply {
            put("packages", packagesJson)
            put("settings", settingsObj)
            put("protectedPackages", JSONArray(allProtected.toList()))
        }
    }

    suspend fun collectSettingsSnapshot(): JSONObject {
        if (!adb.isConnected) {
            return JSONObject().apply {
                put("daltonizerEnabled", JSONObject.NULL)
                put("daltonizerMode", JSONObject.NULL)
                put("windowAnimationScale", JSONObject.NULL)
                put("transitionAnimationScale", JSONObject.NULL)
                put("animatorDurationScale", JSONObject.NULL)
                put("privateDnsMode", JSONObject.NULL)
                put("privateDnsSpecifier", JSONObject.NULL)
                put("personalizedAdEnabled", JSONObject.NULL)
                put("networkRecommendationsEnabled", JSONObject.NULL)
            }
        }

        val script = """
            echo "daltonizerEnabled=${'$'}(settings get secure accessibility_display_daltonizer_enabled)"
            echo "daltonizerMode=${'$'}(settings get secure accessibility_display_daltonizer)"
            echo "windowAnimationScale=${'$'}(settings get global window_animation_scale)"
            echo "transitionAnimationScale=${'$'}(settings get global transition_animation_scale)"
            echo "animatorDurationScale=${'$'}(settings get global animator_duration_scale)"
            echo "privateDnsMode=${'$'}(settings get global private_dns_mode)"
            echo "privateDnsSpecifier=${'$'}(settings get global private_dns_specifier)"
            echo "personalizedAdEnabled=${'$'}(settings get global personalized_ad_enabled)"
            echo "networkRecommendationsEnabled=${'$'}(settings get global network_recommendations_enabled)"
        """.trimIndent()

        val lines = runCatching { adb.exec(script, detectMiuiBlock = false).stdout }.getOrDefault("")
        val map = mutableMapOf<String, String?>()
        for (line in lines.lineSequence()) {
            val eq = line.indexOf('=')
            if (eq <= 0) continue
            val k = line.substring(0, eq).trim()
            val v = line.substring(eq + 1).trim()
            map[k] = if (v.isEmpty() || v == "null") null else v
        }

        return JSONObject().apply {
            for (k in listOf(
                "daltonizerEnabled",
                "daltonizerMode",
                "windowAnimationScale",
                "transitionAnimationScale",
                "animatorDurationScale",
                "privateDnsMode",
                "privateDnsSpecifier",
                "personalizedAdEnabled",
                "networkRecommendationsEnabled",
            )) {
                val v = map[k]
                if (v == null) put(k, JSONObject.NULL) else put(k, v)
            }
        }
    }

    suspend fun collectDiagnostics(): JSONObject {
        val memRaw = adb.exec("cat /proc/meminfo", detectMiuiBlock = false).stdout
        val batRaw = adb.exec("dumpsys battery", detectMiuiBlock = false).stdout
        val thermRaw = runCatching { adb.exec("dumpsys thermalservice", detectMiuiBlock = false).stdout }.getOrDefault("")
        val pkgCountsRaw = adb.exec(
            "echo total=${'$'}(pm list packages | wc -l); echo user=${'$'}(pm list packages -3 | wc -l); echo disabled=${'$'}(pm list packages -d | wc -l)",
            detectMiuiBlock = false,
        ).stdout

        val mem = DumpsysParser.parseProcMeminfo(memRaw)
        val bat = DumpsysParser.parseBatteryDumpsys(batRaw)
        val therm = DumpsysParser.parseThermalDumpsys(thermRaw)
        val settings = collectSettingsSnapshot()

        var totalPkg = 0
        var userPkg = 0
        var disabledPkg = 0
        for (line in pkgCountsRaw.lineSequence()) {
            val t = line.trim()
            when {
                t.startsWith("total=") -> totalPkg = t.removePrefix("total=").trim().toIntOrNull() ?: 0
                t.startsWith("user=") -> userPkg = t.removePrefix("user=").trim().toIntOrNull() ?: 0
                t.startsWith("disabled=") -> disabledPkg = t.removePrefix("disabled=").trim().toIntOrNull() ?: 0
            }
        }

        return JSONObject().apply {
            put("timestamp", System.currentTimeMillis())
            put("memory", JSONObject().apply {
                put("totalMb", mem.totalMb)
                put("availableMb", mem.availableMb)
                put("usedMb", mem.usedMb)
            })
            put("battery", JSONObject().apply {
                put("level", bat.level)
                put("status", bat.status)
                put("tempC", bat.tempC)
                put("voltageMv", bat.voltageMv)
            })
            put("thermal", JSONObject().apply {
                put("status", therm.status)
                if (therm.maxTempC == null) put("maxTempC", JSONObject.NULL)
                else put("maxTempC", therm.maxTempC)
            })
            put("packages", JSONObject().apply {
                put("total", totalPkg)
                put("userTotal", userPkg)
                put("disabledCount", disabledPkg)
            })
            put("settings", settings)
        }
    }

    suspend fun collectGfxInfo(packageName: String): JSONObject {
        require(SafetyGuard.isValidPackageName(packageName)) {
            "Nama paket tidak valid: $packageName"
        }
        val raw = adb.exec("dumpsys gfxinfo $packageName", detectMiuiBlock = false).stdout
        val stats = DumpsysParser.parseGfxInfo(packageName, raw)
        return JSONObject().apply {
            put("packageName", stats.packageName)
            put("totalFrames", stats.totalFrames)
            put("jankyFrames", stats.jankyFrames)
            put("jankyPercent", stats.jankyPercent)
            if (stats.p50Ms == null) put("p50Ms", JSONObject.NULL) else put("p50Ms", stats.p50Ms)
            if (stats.p90Ms == null) put("p90Ms", JSONObject.NULL) else put("p90Ms", stats.p90Ms)
            if (stats.p95Ms == null) put("p95Ms", JSONObject.NULL) else put("p95Ms", stats.p95Ms)
            if (stats.p99Ms == null) put("p99Ms", JSONObject.NULL) else put("p99Ms", stats.p99Ms)
            put("rawSnippet", stats.rawSnippet)
        }
    }

    suspend fun collectDisplayMetrics(): JSONObject {
        val sizeRaw = adb.exec("wm size", detectMiuiBlock = false).stdout
        val densRaw = adb.exec("wm density", detectMiuiBlock = false).stdout
        val parsed = DumpsysParser.parseWmDisplay(sizeRaw, densRaw)
        return JSONObject().apply {
            put("physicalWidth", parsed.physicalWidth)
            put("physicalHeight", parsed.physicalHeight)
            if (parsed.overrideWidth == null) put("overrideWidth", JSONObject.NULL) else put("overrideWidth", parsed.overrideWidth)
            if (parsed.overrideHeight == null) put("overrideHeight", JSONObject.NULL) else put("overrideHeight", parsed.overrideHeight)
            put("physicalDensity", parsed.physicalDensity)
            if (parsed.overrideDensity == null) put("overrideDensity", JSONObject.NULL) else put("overrideDensity", parsed.overrideDensity)
        }
    }

    suspend fun collectWakelocks(): JSONObject {
        val raw = adb.exec(
            "dumpsys batterystats | sed -n '/All partial wake locks:/,/^$/p' | head -n 60",
            timeoutMs = 20_000L,
            detectMiuiBlock = false,
        ).stdout
        val pm = context.packageManager
        // HP lain: peta uid -> paket diambil dari HP itu (bukan PackageManager HP ini).
        val remoteUids: Map<Int, String> = if (isRemote) {
            parsePackageUids(adb.exec("pm list packages -U", timeoutMs = 15_000L, detectMiuiBlock = false).stdout)
        } else {
            emptyMap()
        }
        val entries = DumpsysParser.parseWakelocks(raw) { uid ->
            when {
                uid == 1000 -> null to "Android System (1000)"
                uid == 1001 -> null to "Radio / Telephony (1001)"
                uid < 10_000 -> null to "System UID $uid"
                isRemote -> {
                    val pkg = remoteUids[uid]
                    pkg to (if (pkg != null) borrowedLabel(pkg) else "UID $uid")
                }
                else -> {
                    val pkgs = runCatching { pm.getPackagesForUid(uid) }.getOrNull()
                    val pkg = pkgs?.firstOrNull()
                    val label = if (pkg != null) {
                        runCatching {
                            val app = pm.getApplicationInfo(pkg, 0)
                            pm.getApplicationLabel(app).toString()
                        }.getOrDefault(pkg)
                    } else {
                        "UID $uid"
                    }
                    pkg to label
                }
            }
        }
        return JSONObject().apply {
            put("entries", JSONArray().apply {
                for (e in entries) {
                    put(JSONObject().apply {
                        put("uid", e.uid)
                        if (e.packageName == null) put("packageName", JSONObject.NULL) else put("packageName", e.packageName)
                        put("label", e.label)
                        put("tag", e.tag)
                        put("durationText", e.durationText)
                        put("durationMs", e.durationMs)
                        put("count", e.count)
                    })
                }
            })
        }
    }

    suspend fun extractApk(packageName: String): JSONObject {
        require(SafetyGuard.isValidPackageName(packageName)) {
            "Nama paket tidak valid: $packageName"
        }
        val pathsRaw = adb.exec("pm path $packageName", detectMiuiBlock = false).stdout
        val apkPaths = pathsRaw.lineSequence()
            .map { it.removePrefix("package:").trim() }
            .filter { it.isNotEmpty() }
            .toList()
        require(apkPaths.isNotEmpty()) { "Path APK tidak ditemukan untuk $packageName" }

        val outDir = "/sdcard/Download/Kakas/$packageName"
        val copyCmd = buildString {
            append("mkdir -p -- ").append(SafetyGuard.shellQuote(outDir))
            for (p in apkPaths) {
                append(" && cp -- ").append(SafetyGuard.shellQuote(p)).append(' ').append(SafetyGuard.shellQuote("$outDir/"))
            }
            append(" && ls -1 -- ").append(SafetyGuard.shellQuote(outDir))
        }
        val res = adb.exec(copyCmd, timeoutMs = 30_000L)
        require(res.exitCode == 0) { "Gagal menyalin APK: ${res.stdout}" }
        val files = res.stdout.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.toList()
        return JSONObject().apply {
            put("packageName", packageName)
            put("outputDir", outDir)
            put("files", JSONArray(files))
            if (isRemote) put("onRemote", true)
        }
    }

    suspend fun forceStopPackage(packageName: String): JSONObject {
        val check = SafetyGuard.validate(
            ProfileOp.ForceStop(packageName),
            getDynamicProtectedPackages(),
        )
        require(check.allowed) { check.reason ?: "Operasi ditolak SafetyGuard" }

        var res = adb.exec("am force-stop $packageName")
        if (res.exitCode != 0 && !res.miuiSecurityBlocked) {
            res = adb.exec("am force-stop --user 0 $packageName")
        }
        val stopped = res.exitCode == 0 && !res.miuiSecurityBlocked
        return JSONObject().apply {
            put("packageName", packageName)
            put("stopped", stopped)
            put("miuiSecurityBlocked", res.miuiSecurityBlocked)
            put("output", res.stdout)
        }
    }

    private suspend fun ensureUsageStatsAccess(): Boolean {
        val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager ?: return false
        fun allowed() = appOps.unsafeCheckOpNoThrow(
            AppOpsManager.OPSTR_GET_USAGE_STATS,
            Process.myUid(),
            context.packageName,
        ) == AppOpsManager.MODE_ALLOWED
        if (allowed()) return true
        try {
            adb.exec(
                "appops set --user ${Process.myUid() / 100000} ${context.packageName} GET_USAGE_STATS allow",
                timeoutMs = 5_000L,
            )
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
        }
        return allowed()
    }

    /** Ukuran cache per aplikasi secara langsung (bukan snapshot dumpsys diskstats). Null jika tak tersedia. */
    private suspend fun collectLiveAppCaches(): Pair<Long, List<Pair<String, Long>>>? =
        withContext(Dispatchers.IO) {
            try {
                if (isRemote) return@withContext null
                if (!ensureUsageStatsAccess()) return@withContext null
                val ssm = context.getSystemService(Context.STORAGE_STATS_SERVICE) as? StorageStatsManager
                    ?: return@withContext null
                val user = Process.myUserHandle()
                val sizes = mutableListOf<Pair<String, Long>>()
                var total = 0L
                for (app in context.packageManager.getInstalledApplications(0)) {
                    ensureActive()
                    val bytes = try {
                        ssm.queryStatsForPackage(app.storageUuid, app.packageName, user).cacheBytes
                    } catch (_: PackageManager.NameNotFoundException) {
                        continue
                    } catch (_: java.io.IOException) {
                        continue
                    }
                    total += bytes
                    if (bytes > 0L) sizes.add(app.packageName to bytes)
                }
                total to sizes.sortedByDescending { it.second }.take(15)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // termasuk SecurityException: pakai jalur diskstats
                null
            }
        }

    /** Total cache seluruh aplikasi untuk user ini (1 panggilan IPC). Null jika tak tersedia. */
    private suspend fun queryLiveCacheTotal(): Long? =
        withContext(Dispatchers.IO) {
            try {
                if (isRemote) return@withContext null
                if (!ensureUsageStatsAccess()) return@withContext null
                val ssm = context.getSystemService(Context.STORAGE_STATS_SERVICE) as? StorageStatsManager
                    ?: return@withContext null
                ssm.queryStatsForUser(StorageManager.UUID_DEFAULT, Process.myUserHandle()).cacheBytes
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                null
            }
        }

    suspend fun trimCaches(): JSONObject {
        val before = queryLiveCacheTotal()
        val res = adb.exec("pm trim-caches 999999999999", timeoutMs = 25_000L)
        val trimmed = res.exitCode == 0
        val after = if (before != null && trimmed) queryLiveCacheTotal() else null
        return JSONObject().apply {
            put("trimmed", trimmed)
            put("output", res.stdout)
            if (before != null && after != null) {
                put("freedBytes", maxOf(0L, before - after))
                put("remainingBytes", after)
                put("cacheSource", "live")
            }
        }
    }

    suspend fun scanSystemJunk(): JSONObject {
        val pm = context.packageManager
        val live = collectLiveAppCaches()
        val diskReport = if (live != null) {
            DiskCacheReport(live.first, live.second)
        } else {
            val diskRaw = adb.exec("dumpsys diskstats", timeoutMs = 20_000L, detectMiuiBlock = false).stdout
            DumpsysParser.parseDiskstatsCaches(diskRaw)
        }

        val topCachesJson = JSONArray().apply {
            for ((pkg, bytes) in diskReport.topCaches) {
                val label = runCatching {
                    pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
                }.getOrDefault(pkg)
                put(JSONObject().apply {
                    put("packageName", pkg)
                    put("label", label)
                    put("cacheBytes", bytes)
                })
            }
        }

        val scanCmd = """
            echo "__TMP__"
            du -sk /data/local/tmp/* 2>/dev/null || true
            echo "__KNOWN__"
            du -sk /sdcard/DCIM/.thumbnails /sdcard/Pictures/.thumbnails /sdcard/MxPlayerAd /sdcard/.SHAREit /sdcard/.estrongs /sdcard/MIUI/debug_log /sdcard/MIUI/BugReportCache 2>/dev/null || true
            echo "__EXT_CACHE__"
            du -sk /sdcard/Android/data/*/cache 2>/dev/null || true
            echo "__PKGS__"
            pm list packages -u 2>/dev/null || true
            echo "__ANDROID_DATA__"
            ls -1 /sdcard/Android/data 2>/dev/null || true
            echo "__ANDROID_OBB__"
            ls -1 /sdcard/Android/obb 2>/dev/null || true
        """.trimIndent()

        val scanOut = adb.exec(scanCmd, timeoutMs = 25_000L, detectMiuiBlock = false).stdout
        var section = ""
        val installedAll = hashSetOf<String>()
        val rawItems = mutableListOf<JSONObject>()
        val candidateOrphans = mutableListOf<String>()

        fun parseDuLine(line: String): Pair<Long, String>? {
            val parts = line.trim().split(Regex("\\s+"), limit = 2)
            if (parts.size < 2) return null
            val kb = parts[0].toLongOrNull() ?: return null
            val path = parts[1].trim()
            return kb to path
        }

        for (line in scanOut.lineSequence()) {
            val t = line.trim()
            if (t.isEmpty()) continue
            when (t) {
                "__TMP__", "__KNOWN__", "__EXT_CACHE__", "__PKGS__", "__ANDROID_DATA__", "__ANDROID_OBB__" -> section = t
                else -> when (section) {
                    "__TMP__" -> {
                        val (kb, path) = parseDuLine(t) ?: continue
                        if (kb <= 0L || !SafetyGuard.isAllowedJunkPath(path)) continue
                        val name = path.substringAfterLast('/')
                        rawItems.add(JSONObject().apply {
                            put("id", "tmp:$path")
                            put("path", path)
                            put("label", "ADB Temp: $name")
                            put("category", "temp")
                            put("scope", "universal")
                            put("sizeKb", kb)
                            put("description", "File/folder sementara ADB di /data/local/tmp.")
                        })
                    }
                    "__KNOWN__" -> {
                        val (kb, path) = parseDuLine(t) ?: continue
                        if (kb <= 0L || !SafetyGuard.isAllowedJunkPath(path)) continue
                        val isOem = path.startsWith("/sdcard/MIUI/")
                        val category = when {
                            isOem -> "oem_logs"
                            path.contains(".thumbnails") -> "thumbnails"
                            else -> "remnants"
                        }
                        val (label, desc) = when (path) {
                            "/sdcard/DCIM/.thumbnails", "/sdcard/Pictures/.thumbnails" ->
                                "Cache Thumbnail Galeri" to "Cache pratinjau foto (.thumbnails); foto asli tidak tersentuh."
                            "/sdcard/MxPlayerAd" ->
                                "Folder Iklan MX Player" to "Cache aset iklan yang dibuat oleh MX Player."
                            "/sdcard/.SHAREit" ->
                                "Folder Tersembunyi SHAREit" to "Sisa cache tersembunyi SHAREit."
                            "/sdcard/.estrongs" ->
                                "Sisa Cache ES File Explorer" to "Folder konfigurasi/cache lama (.estrongs)."
                            "/sdcard/MIUI/debug_log" ->
                                "Log Debug MIUI / HyperOS" to "Log diagnostik sistem bawaan Xiaomi/POCO."
                            "/sdcard/MIUI/BugReportCache" ->
                                "Cache Bug Report MIUI / HyperOS" to "Arsip cache laporan bug sistem Xiaomi/POCO."
                            else -> path.substringAfterLast('/') to "Folder sampah tersembunyi."
                        }
                        rawItems.add(JSONObject().apply {
                            put("id", "known:$path")
                            put("path", path)
                            put("label", label)
                            put("category", category)
                            put("scope", if (isOem) "xiaomi_hyperos" else "universal")
                            put("sizeKb", kb)
                            put("description", desc)
                        })
                    }
                    "__EXT_CACHE__" -> {
                        val (kb, path) = parseDuLine(t) ?: continue
                        if (!shouldIncludeExternalCache(path, kb)) continue
                        val pkg = path.removePrefix("/sdcard/Android/data/").removeSuffix("/cache")
                        val label = runCatching {
                            pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
                        }.getOrDefault(pkg).ifBlank { pkg }
                        rawItems.add(JSONObject().apply {
                            put("id", "extcache:$path")
                            put("path", path)
                            put("label", "Cache Eksternal: $label")
                            put("category", "app_ext_cache")
                            put("scope", "universal")
                            put("sizeKb", kb)
                            put("description", "Cache eksternal (/sdcard/Android/data/.../cache) yang sering dilewati pm trim-caches.")
                        })
                    }
                    "__PKGS__" -> {
                        if (t.startsWith("package:")) {
                            val pkg = t.removePrefix("package:").trim()
                            if (pkg.isNotEmpty()) installedAll.add(pkg)
                        }
                    }
                    "__ANDROID_DATA__" -> {
                        if (SafetyGuard.isValidPackageName(t)) {
                            candidateOrphans.add("/sdcard/Android/data/$t")
                        }
                    }
                    "__ANDROID_OBB__" -> {
                        if (SafetyGuard.isValidPackageName(t)) {
                            candidateOrphans.add("/sdcard/Android/obb/$t")
                        }
                    }
                }
            }
        }

        if (installedAll.isNotEmpty() && candidateOrphans.isNotEmpty()) {
            val orphans = candidateOrphans.filter { p ->
                val pkg = p.substringAfterLast('/')
                pkg !in installedAll && SafetyGuard.isAllowedJunkPath(p)
            }.take(15)
            if (orphans.isNotEmpty()) {
                val duOrphansCmd = "du -sk -- " + orphans.joinToString(" ") { SafetyGuard.shellQuote(it) } + " 2>/dev/null || true"
                val orphanOut = runCatching { adb.exec(duOrphansCmd, timeoutMs = 15_000L, detectMiuiBlock = false).stdout }.getOrDefault("")
                for (line in orphanOut.lineSequence()) {
                    val (kb, path) = parseDuLine(line) ?: continue
                    if (kb <= 0L || !SafetyGuard.isAllowedJunkPath(path)) continue
                    val pkg = path.substringAfterLast('/')
                    rawItems.add(JSONObject().apply {
                        put("id", "orphan:$path")
                        put("path", path)
                        put("label", "Folder Yatim: $pkg")
                        put("category", "orphans")
                        put("scope", "universal")
                        put("sizeKb", kb)
                        put("description", "Sisa data aplikasi yang sudah tidak terpasang di HP.")
                    })
                }
            }
        }

        val sorted = rawItems.sortedByDescending { it.optLong("sizeKb", 0L) }
        val totalJunkKb = sorted.sumOf { it.optLong("sizeKb", 0L) }
        val itemsJson = JSONArray().apply { sorted.forEach { put(it) } }

        return JSONObject().apply {
            put("totalAppCacheBytes", diskReport.totalAppCacheBytes)
            put("cacheSource", if (live != null) "live" else "diskstats")
            put("topAppCaches", topCachesJson)
            put("items", itemsJson)
            put("totalJunkKb", totalJunkKb)
            put("scannedAt", System.currentTimeMillis())
        }
    }

    suspend fun cleanSystemJunk(paths: List<String>): JSONObject {
        val unique = paths.map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        val needsOrphanCheck = unique.any {
            (it.startsWith("/sdcard/Android/data/") || it.startsWith("/sdcard/Android/obb/")) && !it.endsWith("/cache")
        }
        val installedAll = if (needsOrphanCheck) {
            adb.exec("pm list packages -u", timeoutMs = 15_000L, detectMiuiBlock = false).stdout
                .lineSequence()
                .map { it.removePrefix("package:").trim() }
                .filter { it.isNotEmpty() }
                .toSet()
        } else {
            emptySet()
        }

        val deleted = JSONArray()
        val failed = JSONArray()
        var freedKb = 0L

        for (path in unique) {
            if (!SafetyGuard.isAllowedJunkPath(path)) {
                failed.put(path)
                continue
            }
            if ((path.startsWith("/sdcard/Android/data/") || path.startsWith("/sdcard/Android/obb/")) && !path.endsWith("/cache")) {
                val pkg = path.substringAfterLast('/')
                if (installedAll.isEmpty() || pkg in installedAll) {
                    failed.put(path)
                    continue
                }
            }
            val quoted = SafetyGuard.shellQuote(path)
            val sizeOut = runCatching { adb.exec("du -sk -- $quoted 2>/dev/null || true", detectMiuiBlock = false).stdout }.getOrDefault("")
            val kb = sizeOut.trim().split(Regex("\\s+")).firstOrNull()?.toLongOrNull() ?: 0L
            val rmRes = runCatching { adb.exec("rm -rf -- $quoted") }
            if (rmRes.isSuccess && rmRes.getOrNull()?.exitCode == 0) {
                deleted.put(path)
                freedKb += kb
            } else {
                failed.put(path)
            }
        }

        return JSONObject().apply {
            put("deletedPaths", deleted)
            put("failedPaths", failed)
            put("freedKb", freedKb)
        }
    }

    suspend fun auditPrivacyPermissions(): JSONObject {
        val pm = context.packageManager
        val allProtected = SafetyGuard.STATIC_PROTECTED_PACKAGES + getDynamicProtectedPackages()
        val cmd = """
            echo "__CAMERA__"
            cmd appops query-op --user 0 CAMERA allow 2>/dev/null || true
            echo "__RECORD_AUDIO__"
            cmd appops query-op --user 0 RECORD_AUDIO allow 2>/dev/null || true
            echo "__FINE_LOCATION__"
            cmd appops query-op --user 0 FINE_LOCATION allow 2>/dev/null || true
            echo "__READ_CLIPBOARD__"
            cmd appops query-op --user 0 READ_CLIPBOARD allow 2>/dev/null || true
        """.trimIndent()

        val raw = adb.exec(cmd, timeoutMs = 20_000L, detectMiuiBlock = false).stdout
        // HP lain: status sistem/pengguna dari HP itu, bukan flag PackageManager HP ini.
        val remoteUserPkgs: Set<String>? = if (isRemote) {
            adb.exec("pm list packages -3", timeoutMs = 15_000L, detectMiuiBlock = false).stdout
                .lineSequence()
                .map { it.removePrefix("package:").trim() }
                .filter { it.isNotEmpty() }
                .toSet()
        } else {
            null
        }
        val map = linkedMapOf<String, LinkedHashSet<String>>()
        var currentOp = ""
        for (line in raw.lineSequence()) {
            val t = line.trim()
            if (t.isEmpty()) continue
            when (t) {
                "__CAMERA__" -> currentOp = "CAMERA"
                "__RECORD_AUDIO__" -> currentOp = "RECORD_AUDIO"
                "__FINE_LOCATION__" -> currentOp = "FINE_LOCATION"
                "__READ_CLIPBOARD__" -> currentOp = "READ_CLIPBOARD"
                else -> {
                    if (currentOp.isEmpty() || !SafetyGuard.isValidPackageName(t)) continue
                    if (t in allProtected) continue
                    map.getOrPut(t) { linkedSetOf() }.add(currentOp)
                }
            }
        }

        val entriesList = map.entries.map { (pkg, ops) ->
            val app = runCatching { pm.getApplicationInfo(pkg, 0) }.getOrNull()
            val isSystem = when {
                remoteUserPkgs != null -> pkg !in remoteUserPkgs
                app != null -> (app.flags and ApplicationInfo.FLAG_SYSTEM) != 0
                else -> true
            }
            val label = if (app != null) {
                runCatching { pm.getApplicationLabel(app).toString() }.getOrDefault(pkg).ifBlank { pkg }
            } else {
                pkg
            }
            Triple(isSystem, label, JSONObject().apply {
                put("packageName", pkg)
                put("label", label)
                put("isSystem", isSystem)
                put("ops", JSONArray(ops.toList()))
            })
        }.sortedWith(compareBy<Triple<Boolean, String, JSONObject>> { it.first }.thenBy { it.second.lowercase() })

        val arr = JSONArray().apply { entriesList.forEach { put(it.third) } }
        return JSONObject().put("entries", arr)
    }

    suspend fun inspectPackage(packageName: String): JSONObject = withContext(Dispatchers.IO) {
        val pkg = packageName.trim()
        require(SafetyGuard.isValidPackageName(pkg)) { "Nama paket tidak valid: $pkg" }
        if (isRemote) return@withContext inspectRemotePackage(pkg)

        val pm = context.packageManager
        val flags = PackageManager.MATCH_DISABLED_COMPONENTS or PackageManager.MATCH_UNINSTALLED_PACKAGES
        val pkgInfo = runCatching { pm.getPackageInfo(pkg, flags) }.getOrNull()
        val appInfo = pkgInfo?.applicationInfo
            ?: runCatching { pm.getApplicationInfo(pkg, flags) }.getOrNull()

        val label = if (appInfo != null) {
            runCatching { pm.getApplicationLabel(appInfo).toString() }.getOrDefault(pkg).ifBlank { pkg }
        } else {
            pkg
        }
        val isSystem = appInfo != null && ((appInfo.flags and ApplicationInfo.FLAG_SYSTEM) != 0)
        val isSuspended = appInfo != null && ((appInfo.flags and ApplicationInfo.FLAG_SUSPENDED) != 0)
        val isInstalledNow = runCatching { pm.getApplicationInfo(pkg, 0) }.isSuccess
        val isEnabled = isInstalledNow && (appInfo?.enabled ?: true) && !isSuspended
        val isUninstalled = !isInstalledNow && appInfo != null

        val sourceDir = appInfo?.sourceDir.orEmpty()
        val apkSizeBytes = if (sourceDir.isNotBlank()) {
            runCatching { java.io.File(sourceDir).length() }.getOrDefault(0L)
        } else {
            0L
        }
        val installerPackage = runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                pm.getInstallSourceInfo(pkg).installingPackageName
            } else {
                @Suppress("DEPRECATION")
                pm.getInstallerPackageName(pkg)
            }
        }.getOrNull()

        val allProtected = SafetyGuard.STATIC_PROTECTED_PACKAGES + getDynamicProtectedPackages()
        val versionCode = if (pkgInfo != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) pkgInfo.longVersionCode else @Suppress("DEPRECATION") pkgInfo.versionCode.toLong()
        } else {
            0L
        }

        JSONObject().apply {
            put("packageName", pkg)
            put("label", label)
            put("versionName", pkgInfo?.versionName ?: "-")
            put("versionCode", versionCode)
            put("isSystem", isSystem)
            put("isEnabled", isEnabled)
            put("isUninstalled", isUninstalled)
            put("isProtected", pkg in allProtected)
            put("apkSizeBytes", apkSizeBytes)
            put("sourceDir", sourceDir)
            put("installerPackage", installerPackage ?: JSONObject.NULL)
            put("firstInstallTime", pkgInfo?.firstInstallTime ?: 0L)
            put("lastUpdateTime", pkgInfo?.lastUpdateTime ?: 0L)
        }
    }

    /** Inspeksi paket di HP lain murni dari shell HP itu (`dumpsys package` dst.); label pinjaman dari HP ini. */
    private suspend fun inspectRemotePackage(pkg: String): JSONObject {
        val q = SafetyGuard.shellQuote(pkg)
        // Perintah murah di depan supaya tidak ikut terpotong bila keluaran dumpsys sangat besar.
        val raw = adb.exec(
            "echo __DISABLED__; pm list packages -d $q; echo __TZ__; getprop persist.sys.timezone; " +
                "echo __DUMP__; dumpsys package $q",
            timeoutMs = 20_000L,
            detectMiuiBlock = false,
        ).stdout
        val disabledPart = raw.substringAfter("__DISABLED__", "").substringBefore("__TZ__")
        val tzName = raw.substringAfter("__TZ__", "").substringBefore("__DUMP__").trim()
            .lineSequence().firstOrNull()?.trim().orEmpty()
        val dumpPart = raw.substringAfter("__DUMP__", "")
        val zone = runCatching { java.time.ZoneId.of(tzName) }.getOrDefault(java.time.ZoneId.systemDefault())

        val dump = DumpsysParser.parsePackageDump(dumpPart, zone)
        val isDisabledByList = disabledPart.lineSequence().any { it.trim() == "package:$pkg" }

        var sourceDir = ""
        var apkSizeBytes = 0L
        val codePath = dump?.codePath
        if (!codePath.isNullOrBlank() && codePath.startsWith("/")) {
            val out = runCatching {
                adb.exec(buildApkProbeCommand(codePath), timeoutMs = 8_000L, detectMiuiBlock = false).stdout
            }.getOrDefault("")
            val probe = out.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.toList()
            sourceDir = probe.firstOrNull()?.takeIf { it.startsWith("/") }.orEmpty()
            apkSizeBytes = probe.getOrNull(1)?.toLongOrNull() ?: 0L
        }

        val installedNow = dump?.installed != false
        val enabledOk = (dump?.enabledState ?: 0) in 0..1
        val isEnabled = dump != null && installedNow && enabledOk && !dump.suspended && !isDisabledByList
        val allProtected = SafetyGuard.STATIC_PROTECTED_PACKAGES + getDynamicProtectedPackages()

        return JSONObject().apply {
            put("packageName", pkg)
            put("label", borrowedLabel(pkg))
            put("versionName", dump?.versionName ?: "-")
            put("versionCode", dump?.versionCode ?: 0L)
            put("isSystem", dump?.isSystem ?: false)
            put("isEnabled", isEnabled)
            put("isUninstalled", dump != null && dump.installed == false)
            put("isProtected", pkg in allProtected)
            put("apkSizeBytes", apkSizeBytes)
            put("sourceDir", sourceDir)
            put("installerPackage", dump?.installerPackage ?: JSONObject.NULL)
            put("firstInstallTime", dump?.firstInstallTime ?: 0L)
            put("lastUpdateTime", dump?.lastUpdateTime ?: 0L)
        }
    }

    suspend fun collectLogcat(lines: Int, filter: String): JSONObject {
        val clamped = lines.coerceIn(10, 300)
        val fetchCount = if (filter.isBlank()) clamped else (clamped * 3).coerceAtMost(600)
        val raw = adb.exec("logcat -d -t $fetchCount -v time", timeoutMs = 15_000L, detectMiuiBlock = false).stdout
        val needle = filter.trim().lowercase()
        val matched = raw.lineSequence()
            .filter { it.isNotBlank() }
            .filter { needle.isEmpty() || it.lowercase().contains(needle) }
            .toList()
            .takeLast(clamped)
        return JSONObject().apply {
            put("lines", JSONArray(matched))
            put("filter", filter)
            put("count", matched.size)
        }
    }

    private fun inferCategory(pkg: String, label: String, isSystem: Boolean): String {
        val hay = "$pkg $label".lowercase()
        return when {
            listOf("instagram", "tiktok", "musically", "facebook", "twitter", "threads", "reddit", "snapchat", "x.com").any { it in hay } -> "Sosmed"
            listOf("youtube", "netflix", "video", "twitch", "bilibili", "viu", "vidio", "disney", "spotify").any { it in hay } -> "Video"
            listOf("game", "legends", "pubg", "freefire", "genshin", "roblox", "minecraft", "mihoyo", "hoyoverse", "supercell", "garena").any { it in hay } -> "Game"
            listOf("chrome", "browser", "firefox", "opera", "brave", "edge", "duckduckgo").any { it in hay } -> "Browser"
            listOf("whatsapp", "telegram", "signal", "discord", "line", "messaging", "sms").any { it in hay } -> "Chat"
            listOf("shopee", "tokopedia", "lazada", "blibli", "bukalapak", "amazon", "grab", "gojek").any { it in hay } -> "Belanja"
            isSystem -> "Sistem"
            else -> "Utilitas"
        }
    }

    private fun getSystemProperty(prop: String): String {
        return runCatching {
            val clazz = Class.forName("android.os.SystemProperties")
            val method = clazz.getMethod("get", String::class.java, String::class.java)
            method.invoke(null, prop, "") as? String ?: ""
        }.getOrDefault("")
    }

    companion object {
        private const val MIN_EXT_CACHE_KB = 1024L

        /** Baris terakhir `pkg/cls` dari `cmd package resolve-activity --brief` -> pkg (null bila tak ada). */
        internal fun parseResolveActivityPackage(raw: String): String? {
            val last = raw.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.lastOrNull() ?: return null
            if ('/' !in last) return null
            return last.substringBefore('/').trim().takeIf { PACKAGE_TOKEN.matches(it) }
        }

        /** `settings get secure default_input_method` -> paket IME (null bila kosong/"null"). */
        internal fun parseImePackage(raw: String): String? {
            val first = raw.lineSequence().map { it.trim() }.firstOrNull { it.isNotEmpty() } ?: return null
            return first.substringBefore('/').trim().takeIf { PACKAGE_TOKEN.matches(it) && it != "null" }
        }

        /** `pm list packages -U`: baris `package:<pkg> uid:<uid>` -> peta uid -> paket pertama. */
        internal fun parsePackageUids(raw: String): Map<Int, String> {
            val out = LinkedHashMap<Int, String>()
            val regex = Regex("""^package:(\S+)\s+uid:(\d+)""")
            for (line in raw.lineSequence()) {
                val m = regex.find(line.trim()) ?: continue
                val uid = m.groupValues[2].toIntOrNull() ?: continue
                if (uid !in out) out[uid] = m.groupValues[1]
            }
            return out
        }

        /** Perintah shell: cetak path APK utama (base.apk / apk pertama) lalu ukurannya (`stat -c %s`). */
        internal fun buildApkProbeCommand(codePath: String): String {
            val trimmed = codePath.trimEnd('/')
            val q = SafetyGuard.shellQuote(trimmed)
            return if (trimmed.endsWith(".apk")) {
                "f=$q; if [ -f \"\$f\" ]; then echo \"\$f\"; stat -c %s \"\$f\"; fi"
            } else {
                "f=\$(ls -1 $q/base.apk $q/*.apk 2>/dev/null | head -n 1); " +
                    "if [ -n \"\$f\" ]; then echo \"\$f\"; stat -c %s \"\$f\"; fi"
            }
        }

        private val PACKAGE_TOKEN = Regex("^[A-Za-z0-9_.]+$")

        internal fun shouldIncludeExternalCache(path: String, sizeKb: Long): Boolean {
            return sizeKb >= MIN_EXT_CACHE_KB &&
                path.startsWith("/sdcard/Android/data/") &&
                path.endsWith("/cache") &&
                SafetyGuard.isAllowedJunkPath(path)
        }
    }
}
