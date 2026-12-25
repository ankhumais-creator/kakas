package id.kodok.bridge.safety

import id.kodok.bridge.t
import org.json.JSONObject

sealed class ProfileOp {
    data class DisablePackage(val packageName: String) : ProfileOp()
    data class EnablePackage(val packageName: String) : ProfileOp()
    data class UninstallPackage(val packageName: String) : ProfileOp()
    data class InstallExistingPackage(val packageName: String) : ProfileOp()
    data class SetSetting(val namespace: String, val key: String, val value: String) : ProfileOp()
    data class SetStandbyBucket(val packageName: String, val bucket: String) : ProfileOp()
    data class SetAppOps(val packageName: String, val op: String, val mode: String) : ProfileOp()
    data class CompilePackage(val packageName: String, val mode: String) : ProfileOp()
    data class SetGameMode(
        val packageName: String,
        val mode: String,
        val downscale: String? = null,
    ) : ProfileOp()
    data class SetStayOn(val mode: String) : ProfileOp()
    data class ForceStop(val packageName: String) : ProfileOp()
    data class SetNetworkBlocked(val packageName: String, val blocked: Boolean) : ProfileOp()
    data class SetDozeWhitelist(val packageName: String, val exempt: Boolean) : ProfileOp()
}

data class ValidationResult(
    val allowed: Boolean,
    val reason: String? = null,
)

object SafetyGuard {

    val STATIC_PROTECTED_PACKAGES: Set<String> = setOf(
        "id.kodok.bridge",
        "id.kodok.lite",
        "android",
        "com.android.systemui",
        "com.android.settings",
        "com.android.phone",
        "com.android.providers.settings",
        "com.android.providers.telephony",
        "com.android.server.telecom",
        "com.android.bluetooth",
        "com.android.wifi.resources",
        "com.android.shell",
        "com.android.networkstack",
        "com.android.permissioncontroller",
        "com.google.android.permissioncontroller",
        "com.miui.securitycenter",
        "com.xiaomi.finddevice",
        "com.miui.securitycore",
        "com.lbe.security.miui",
        "com.miui.global.packageinstaller",
        "com.miui.rom",
        "com.miui.core",
        "com.miui.system",
        "com.miui.notification",
        "com.xiaomi.misettings",
        "miui.systemui.plugin",
        "com.miui.miwallpaper",
        "com.miui.home",
        "com.mi.android.globallauncher",
        "com.xiaomi.account",
    )

    /** Extra packages whose network must never be blocked (on top of the static + dynamic protected sets). */
    private val NETWORK_BLOCK_DENYLIST: Set<String> = setOf(
        "id.kodok.bridge",
        "id.kodok.lite",
        "com.android.shell",
        "android",
        "com.android.systemui",
        "com.android.phone",
        "com.google.android.gms",
    )

    private val CRITICAL_PROTECTED_SETTINGS: Set<String> = setOf(
        "adb_enabled",
        "adb_wifi_enabled",
        "development_settings_enabled",
        "usb_mass_storage_enabled",
    )

    private val PACKAGE_REGEX = Regex("^[a-zA-Z][a-zA-Z0-9_]*(\\.[a-zA-Z0-9_]+)+$")
    private val SETTING_KEY_REGEX = Regex("^[a-zA-Z0-9_.-]+$")
    private val APPOPS_OP_REGEX = Regex("^[A-Z0-9_]+$")
    private val ALLOWED_NAMESPACES = setOf("global", "secure", "system")
    private val ALLOWED_BUCKETS = setOf("active", "working_set", "frequent", "rare", "restricted")
    private val ALLOWED_MODES = setOf("allow", "ignore", "deny", "default")
    private val ALLOWED_COMPILE_MODES = setOf("speed-profile", "speed", "quicken")
    private val ALLOWED_GAME_MODES = setOf("standard", "performance", "battery", "reset")
    private val ALLOWED_DOWNSCALES = setOf("0.5", "0.6", "0.7", "0.75", "0.8", "0.85", "0.9", "disable")
    private val ALLOWED_STAY_ON_MODES = setOf("true", "false", "usb", "ac", "wireless")

    fun isValidPackageName(pkg: String): Boolean = PACKAGE_REGEX.matches(pkg)

    fun isNetworkBlockProtected(pkg: String, dynamicProtectedPackages: Set<String>): Boolean =
        pkg in STATIC_PROTECTED_PACKAGES ||
            pkg in dynamicProtectedPackages ||
            pkg in NETWORK_BLOCK_DENYLIST ||
            pkg.startsWith("com.android.networkstack")

    fun isValidSettingKey(key: String): Boolean = SETTING_KEY_REGEX.matches(key)

    fun isValidNamespace(ns: String): Boolean = ns in ALLOWED_NAMESPACES

    fun isValidBucket(bucket: String): Boolean = bucket in ALLOWED_BUCKETS

    fun isValidAppOpsOp(op: String): Boolean = APPOPS_OP_REGEX.matches(op)

    fun isValidAppOpsMode(mode: String): Boolean = mode in ALLOWED_MODES

    fun isValidDisplayDimension(width: Int, height: Int): Boolean =
        width in 360..4096 && height in 360..4096

    fun isValidDensity(density: Int): Boolean = density in 120..720

    fun shellQuote(value: String): String {
        return "'" + value.replace("'", "'\\''") + "'"
    }

    private val EXACT_ALLOWED_JUNK_PATHS = setOf(
        "/sdcard/DCIM/.thumbnails",
        "/sdcard/Pictures/.thumbnails",
        "/sdcard/MxPlayerAd",
        "/sdcard/.SHAREit",
        "/sdcard/.estrongs",
        "/sdcard/MIUI/debug_log",
        "/sdcard/MIUI/BugReportCache",
    )

    fun isAllowedJunkPath(path: String): Boolean {
        if (path.isBlank() || path.contains("..") || path.contains("//") || path.endsWith("/.")) return false
        if (path.any {
                it.code < 0x20 ||
                    it.isWhitespace() ||
                    it in setOf(';', '|', '&', '$', '`', '\'', '"', '\\', '*', '?', '[', ']')
            }
        ) {
            return false
        }
        if (path in EXACT_ALLOWED_JUNK_PATHS) return true
        if (path.startsWith("/data/local/tmp/")) {
            val rest = path.removePrefix("/data/local/tmp/").trimEnd('/')
            return rest.isNotEmpty() && rest != "."
        }
        if (path.startsWith("/sdcard/Android/data/")) {
            val rest = path.removePrefix("/sdcard/Android/data/")
            if (rest.endsWith("/cache")) {
                val pkg = rest.removeSuffix("/cache")
                return isValidPackageName(pkg)
            }
            return isValidPackageName(rest)
        }
        if (path.startsWith("/sdcard/Android/obb/")) {
            val pkg = path.removePrefix("/sdcard/Android/obb/")
            return isValidPackageName(pkg)
        }
        return false
    }

    fun parseOperation(obj: JSONObject): ProfileOp? {
        return when (obj.optString("type")) {
            "disable_package" -> ProfileOp.DisablePackage(obj.optString("packageName"))
            "enable_package" -> ProfileOp.EnablePackage(obj.optString("packageName"))
            "uninstall_package" -> ProfileOp.UninstallPackage(obj.optString("packageName"))
            "install_existing_package" -> ProfileOp.InstallExistingPackage(obj.optString("packageName"))
            "set_setting" -> ProfileOp.SetSetting(
                namespace = obj.optString("namespace"),
                key = obj.optString("key"),
                value = obj.optString("value"),
            )
            "set_standby_bucket" -> ProfileOp.SetStandbyBucket(
                packageName = obj.optString("packageName"),
                bucket = obj.optString("bucket"),
            )
            "set_appops" -> ProfileOp.SetAppOps(
                packageName = obj.optString("packageName"),
                op = obj.optString("op"),
                mode = obj.optString("mode"),
            )
            "compile_package" -> ProfileOp.CompilePackage(
                packageName = obj.optString("packageName"),
                mode = obj.optString("mode"),
            )
            "set_game_mode" -> ProfileOp.SetGameMode(
                packageName = obj.optString("packageName"),
                mode = obj.optString("mode"),
                downscale = if (obj.isNull("downscale")) null else obj.optString("downscale").ifBlank { null },
            )
            "set_stay_on" -> ProfileOp.SetStayOn(
                mode = obj.optString("mode"),
            )
            "force_stop" -> ProfileOp.ForceStop(
                packageName = obj.optString("packageName"),
            )
            "set_network_blocked" -> if (obj.has("blocked") && !obj.isNull("blocked")) {
                ProfileOp.SetNetworkBlocked(
                    packageName = obj.optString("packageName"),
                    blocked = obj.optBoolean("blocked"),
                )
            } else {
                null
            }
            "set_doze_whitelist" -> if (obj.has("exempt") && !obj.isNull("exempt")) {
                ProfileOp.SetDozeWhitelist(
                    packageName = obj.optString("packageName"),
                    exempt = obj.optBoolean("exempt"),
                )
            } else {
                null
            }
            else -> null
        }
    }

    fun validate(op: ProfileOp, dynamicProtectedPackages: Set<String>): ValidationResult {
        val allProtected = STATIC_PROTECTED_PACKAGES + dynamicProtectedPackages
        return when (op) {
            is ProfileOp.DisablePackage -> {
                if (!isValidPackageName(op.packageName)) {
                    ValidationResult(false, t("Nama paket nggak valid: ${op.packageName}", "Invalid package name: ${op.packageName}"))
                } else if (op.packageName in allProtected) {
                    ValidationResult(false, t("Paket sistem/kritis dilindungi: ${op.packageName}", "Protected system or critical package: ${op.packageName}"))
                } else {
                    ValidationResult(true)
                }
            }
            is ProfileOp.EnablePackage -> {
                if (!isValidPackageName(op.packageName)) {
                    ValidationResult(false, t("Nama paket nggak valid: ${op.packageName}", "Invalid package name: ${op.packageName}"))
                } else {
                    ValidationResult(true)
                }
            }
            is ProfileOp.UninstallPackage -> {
                if (!isValidPackageName(op.packageName)) {
                    ValidationResult(false, t("Nama paket nggak valid: ${op.packageName}", "Invalid package name: ${op.packageName}"))
                } else if (op.packageName in allProtected) {
                    ValidationResult(false, t("Paket sistem/kritis dilindungi: ${op.packageName}", "Protected system or critical package: ${op.packageName}"))
                } else {
                    ValidationResult(true)
                }
            }
            is ProfileOp.InstallExistingPackage -> {
                if (!isValidPackageName(op.packageName)) {
                    ValidationResult(false, t("Nama paket nggak valid: ${op.packageName}", "Invalid package name: ${op.packageName}"))
                } else {
                    ValidationResult(true)
                }
            }
            is ProfileOp.SetSetting -> {
                when {
                    op.namespace !in ALLOWED_NAMESPACES ->
                        ValidationResult(false, t("Namespace setting nggak diizinkan: ${op.namespace}", "Setting namespace not allowed: ${op.namespace}"))
                    !isValidSettingKey(op.key) ->
                        ValidationResult(false, t("Key setting nggak valid: ${op.key}", "Invalid setting key: ${op.key}"))
                    op.key.lowercase() in CRITICAL_PROTECTED_SETTINGS ->
                        ValidationResult(false, t("Setting sistem kritis dilindungi: ${op.key}", "Protected critical system setting: ${op.key}"))
                    op.value.length > 256 || op.value.contains('\n') || op.value.contains('\r') ->
                        ValidationResult(false, t("Nilai setting nggak valid", "Invalid setting value"))
                    else -> ValidationResult(true)
                }
            }
            is ProfileOp.SetStandbyBucket -> {
                when {
                    !isValidPackageName(op.packageName) ->
                        ValidationResult(false, t("Nama paket nggak valid: ${op.packageName}", "Invalid package name: ${op.packageName}"))
                    op.bucket !in ALLOWED_BUCKETS ->
                        ValidationResult(false, t("Standby bucket nggak valid: ${op.bucket}", "Invalid standby bucket: ${op.bucket}"))
                    else -> ValidationResult(true)
                }
            }
            is ProfileOp.SetAppOps -> {
                when {
                    !isValidPackageName(op.packageName) ->
                        ValidationResult(false, t("Nama paket nggak valid: ${op.packageName}", "Invalid package name: ${op.packageName}"))
                    !APPOPS_OP_REGEX.matches(op.op) ->
                        ValidationResult(false, t("AppOps operation nggak valid: ${op.op}", "Invalid AppOps operation: ${op.op}"))
                    op.mode !in ALLOWED_MODES ->
                        ValidationResult(false, t("AppOps mode nggak valid: ${op.mode}", "Invalid AppOps mode: ${op.mode}"))
                    op.mode in setOf("ignore", "deny") && op.packageName in allProtected ->
                        ValidationResult(false, t("Paket sistem/kritis dilindungi: ${op.packageName}", "Protected system or critical package: ${op.packageName}"))
                    else -> ValidationResult(true)
                }
            }
            is ProfileOp.CompilePackage -> {
                when {
                    !isValidPackageName(op.packageName) ->
                        ValidationResult(false, t("Nama paket nggak valid: ${op.packageName}", "Invalid package name: ${op.packageName}"))
                    op.mode !in ALLOWED_COMPILE_MODES ->
                        ValidationResult(false, t("Mode compile ART nggak valid: ${op.mode}", "Invalid ART compile mode: ${op.mode}"))
                    else -> ValidationResult(true)
                }
            }
            is ProfileOp.SetGameMode -> {
                when {
                    !isValidPackageName(op.packageName) ->
                        ValidationResult(false, t("Nama paket nggak valid: ${op.packageName}", "Invalid package name: ${op.packageName}"))
                    op.mode !in ALLOWED_GAME_MODES ->
                        ValidationResult(false, t("Game mode nggak valid: ${op.mode}", "Invalid game mode: ${op.mode}"))
                    op.downscale != null && op.downscale !in ALLOWED_DOWNSCALES ->
                        ValidationResult(false, t("Downscale nggak valid: ${op.downscale}", "Invalid downscale: ${op.downscale}"))
                    else -> ValidationResult(true)
                }
            }
            is ProfileOp.SetStayOn -> {
                if (op.mode !in ALLOWED_STAY_ON_MODES) {
                    ValidationResult(false, t("Mode Stay-On nggak valid: ${op.mode}", "Invalid Stay-On mode: ${op.mode}"))
                } else {
                    ValidationResult(true)
                }
            }
            is ProfileOp.ForceStop -> {
                when {
                    !isValidPackageName(op.packageName) ->
                        ValidationResult(false, t("Nama paket nggak valid: ${op.packageName}", "Invalid package name: ${op.packageName}"))
                    op.packageName in allProtected ->
                        ValidationResult(false, t("Paket sistem/kritis dilindungi: ${op.packageName}", "Protected system or critical package: ${op.packageName}"))
                    else -> ValidationResult(true)
                }
            }
            is ProfileOp.SetNetworkBlocked -> {
                when {
                    !isValidPackageName(op.packageName) ->
                        ValidationResult(false, t("Nama paket nggak valid: ${op.packageName}", "Invalid package name: ${op.packageName}"))
                    op.blocked && isNetworkBlockProtected(op.packageName, dynamicProtectedPackages) ->
                        ValidationResult(false, t(
                            "Paket sistem/kritis nggak boleh diblokir internetnya: ${op.packageName}",
                            "You can't block the internet for a system or critical package: ${op.packageName}",
                        ))
                    else -> ValidationResult(true)
                }
            }
            is ProfileOp.SetDozeWhitelist -> {
                when {
                    !isValidPackageName(op.packageName) ->
                        ValidationResult(false, t("Nama paket nggak valid: ${op.packageName}", "Invalid package name: ${op.packageName}"))
                    !op.exempt && op.packageName in allProtected ->
                        ValidationResult(false, t("Paket sistem/kritis dilindungi: ${op.packageName}", "Protected system or critical package: ${op.packageName}"))
                    else -> ValidationResult(true)
                }
            }
        }
    }
}
