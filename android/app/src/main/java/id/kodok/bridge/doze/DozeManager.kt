package id.kodok.bridge.doze

import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.safety.SafetyGuard
import id.kodok.bridge.t
import org.json.JSONArray
import org.json.JSONObject

data class DozeWhitelist(
    val user: List<String>,
    val system: List<String>,
)

/** Pure parsing helpers (no Android framework) for the Doze / battery-optimization manager. */
object DozeLogic {

    /** Parses `cmd deviceidle whitelist` lines: `user,<pkg>,<uid>`, `system,...`, `system-excidle,...`. */
    fun parseWhitelist(output: String): DozeWhitelist {
        val user = linkedSetOf<String>()
        val system = linkedSetOf<String>()
        for (raw in output.lineSequence()) {
            val parts = raw.trim().split(',')
            if (parts.size < 2) continue
            val pkg = parts[1].trim()
            if (pkg.isEmpty()) continue
            when (parts[0].trim()) {
                "user" -> user.add(pkg)
                "system", "system-excidle" -> system.add(pkg)
            }
        }
        return DozeWhitelist(user.toList(), system.toList())
    }

    /** `RUN_ANY_IN_BACKGROUND: ignore` -> "ignore"; `No operations.` -> "allow"; unknown -> null. */
    fun parseRunAnyInBackground(output: String): String? {
        val t = output.trim()
        if (t.isEmpty()) return null
        if (t.contains("No operations", ignoreCase = true)) return "allow"
        val m = Regex(""":\s*(allow|ignore|deny|default|foreground)\b""", RegexOption.IGNORE_CASE).find(t)
            ?: return null
        return when (m.groupValues[1].lowercase()) {
            "ignore" -> "ignore"
            "deny" -> "deny"
            else -> "allow"
        }
    }

    fun bucketName(code: Int?): String? = when (code) {
        10 -> "active"
        20 -> "working_set"
        30 -> "frequent"
        40 -> "rare"
        45 -> "restricted"
        50 -> "never"
        else -> null
    }

    fun parseBucketCode(output: String): Int? = Regex("""-?\d+""").find(output.trim())?.value?.toIntOrNull()

    fun whitelistCommand(pkg: String, exempt: Boolean): String {
        require(SafetyGuard.isValidPackageName(pkg)) { t("Nama paket nggak valid: $pkg", "Invalid package name: $pkg") }
        return "cmd deviceidle whitelist ${if (exempt) "+" else "-"}$pkg"
    }
}

class DozeManager(private val adb: KodokAdbManager) {

    suspend fun whitelist(): DozeWhitelist =
        DozeLogic.parseWhitelist(adb.exec("cmd deviceidle whitelist", detectMiuiBlock = false).stdout)

    suspend fun userWhitelist(): Set<String> = whitelist().user.toSet()

    suspend fun statusJson(): JSONObject {
        val w = whitelist()
        return JSONObject().apply {
            put("userWhitelist", JSONArray(w.user))
            put("systemWhitelist", JSONArray(w.system))
        }
    }

    suspend fun appStateJson(pkg: String): JSONObject {
        require(SafetyGuard.isValidPackageName(pkg)) { t("Nama paket nggak valid: $pkg", "Invalid package name: $pkg") }
        val w = whitelist()
        val exempt = pkg in w.user || pkg in w.system
        val runAny = runCatching {
            DozeLogic.parseRunAnyInBackground(
                adb.exec("cmd appops get $pkg RUN_ANY_IN_BACKGROUND", detectMiuiBlock = false).stdout,
            )
        }.getOrNull()
        val bucket = runCatching {
            DozeLogic.bucketName(
                DozeLogic.parseBucketCode(adb.exec("am get-standby-bucket $pkg", detectMiuiBlock = false).stdout),
            )
        }.getOrNull()
        return JSONObject().apply {
            put("packageName", pkg)
            put("exempt", exempt)
            put("runAnyInBackground", runAny ?: JSONObject.NULL)
            put("bucket", bucket ?: JSONObject.NULL)
        }
    }
}
