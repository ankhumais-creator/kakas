package id.kodok.bridge.autopilot

import id.kodok.bridge.safety.SafetyGuard
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.time.ZoneId
import java.util.UUID

sealed class AutopilotTrigger {
    /** days: ISO 1=Senin..7=Minggu; empty = every day. */
    data class Time(val hour: Int, val minute: Int, val days: List<Int>) : AutopilotTrigger()
    data class BatteryBelow(val percent: Int) : AutopilotTrigger()
    data class Charging(val start: Boolean) : AutopilotTrigger()
}

sealed class AutopilotAction {
    abstract val profileId: String

    data class ApplyProfile(override val profileId: String) : AutopilotAction()
    data class RollbackProfile(override val profileId: String) : AutopilotAction()
}

data class AutopilotProfile(
    val id: String,
    val name: String,
    val operations: List<JSONObject>,
    val createdAt: Long,
)

data class AutopilotRule(
    val id: String,
    val name: String,
    val enabled: Boolean,
    val trigger: AutopilotTrigger,
    val action: AutopilotAction,
    val lastFiredAt: Long? = null,
    val lastResult: String? = null,
)

data class AutopilotConfig(
    val autoWirelessDebugging: Boolean = false,
    val startOnBoot: Boolean = true,
)

data class AutopilotData(
    val profiles: List<AutopilotProfile> = emptyList(),
    val rules: List<AutopilotRule> = emptyList(),
    /** Always 3 entries: profile id assigned to Quick Settings tile slot 1..3. */
    val tiles: List<String?> = listOf(null, null, null),
    val config: AutopilotConfig = AutopilotConfig(),
    /** profileId -> snapshot created when Autopilot/tile applied that profile (still active = not undone). */
    val profileSnapshots: Map<String, String> = emptyMap(),
    /** Packages whose network Kodok blocked (firewall). */
    val blockedPackages: Set<String> = emptySet(),
) {
    fun isProfileActive(profileId: String?): Boolean = profileId != null && profileId in profileSnapshots
}

/** JSON codec + input validation. Pure (org.json only) so it runs in JVM unit tests. */
object AutopilotCodec {
    const val MAX_OPERATIONS = 300
    const val MAX_NAME = 40
    private val ID_REGEX = Regex("^[A-Za-z0-9_-]{1,64}$")

    private fun invalid(msg: String): Nothing = throw IllegalArgumentException(msg)

    // ---- trigger / action ----

    fun triggerToJson(t: AutopilotTrigger): JSONObject = JSONObject().apply {
        when (t) {
            is AutopilotTrigger.Time -> {
                put("type", "time")
                put("hour", t.hour)
                put("minute", t.minute)
                put("days", JSONArray(t.days))
            }
            is AutopilotTrigger.BatteryBelow -> {
                put("type", "battery_below")
                put("percent", t.percent)
            }
            is AutopilotTrigger.Charging -> {
                put("type", "charging")
                put("state", if (t.start) "start" else "stop")
            }
        }
    }

    fun parseTrigger(o: JSONObject): AutopilotTrigger = try {
        when (o.optString("type")) {
            "time" -> {
                val hour = o.optInt("hour", -1)
                val minute = o.optInt("minute", -1)
                if (hour !in 0..23) invalid("Jam harus 0-23")
                if (minute !in 0..59) invalid("Menit harus 0-59")
                val arr = o.optJSONArray("days") ?: JSONArray()
                val days = buildList { for (i in 0 until arr.length()) add(arr.getInt(i)) }
                if (days.any { it !in 1..7 }) invalid("Hari harus 1 (Senin) sampai 7 (Minggu)")
                if (days.toSet().size != days.size) invalid("Hari tidak boleh duplikat")
                AutopilotTrigger.Time(hour, minute, days.sorted())
            }
            "battery_below" -> {
                val percent = o.optInt("percent", -1)
                if (percent !in 5..95) invalid("Persen baterai harus 5-95")
                AutopilotTrigger.BatteryBelow(percent)
            }
            "charging" -> when (o.optString("state")) {
                "start" -> AutopilotTrigger.Charging(true)
                "stop" -> AutopilotTrigger.Charging(false)
                else -> invalid("Status pengisian daya harus 'start' atau 'stop'")
            }
            else -> invalid("Jenis pemicu tidak dikenal")
        }
    } catch (e: JSONException) {
        invalid("Format pemicu tidak valid")
    }

    fun actionToJson(a: AutopilotAction): JSONObject = JSONObject().apply {
        put("type", if (a is AutopilotAction.ApplyProfile) "apply_profile" else "rollback_profile")
        put("profileId", a.profileId)
    }

    fun parseAction(o: JSONObject): AutopilotAction {
        val pid = o.optString("profileId", "")
        if (pid.isBlank()) invalid("Profil untuk aksi wajib dipilih")
        return when (o.optString("type")) {
            "apply_profile" -> AutopilotAction.ApplyProfile(pid)
            "rollback_profile" -> AutopilotAction.RollbackProfile(pid)
            else -> invalid("Jenis aksi tidak dikenal")
        }
    }

    // ---- inputs from RPC ----

    private fun parseName(o: JSONObject): String {
        val name = o.optString("name", "").trim()
        if (name.isEmpty() || name.length > MAX_NAME) invalid("Nama harus 1-$MAX_NAME karakter")
        return name
    }

    private fun parseId(o: JSONObject): String? {
        if (!o.has("id") || o.isNull("id")) return null
        val id = o.optString("id", "")
        if (id.isEmpty()) return null
        if (!ID_REGEX.matches(id)) invalid("ID tidak valid")
        return id
    }

    fun parseProfileInput(o: JSONObject, existing: AutopilotProfile?, nowMillis: Long): AutopilotProfile {
        try {
            val name = parseName(o)
            val arr = o.optJSONArray("operations") ?: invalid("Operasi profil wajib diisi")
            if (arr.length() == 0) invalid("Profil harus punya minimal 1 operasi")
            if (arr.length() > MAX_OPERATIONS) invalid("Maksimal $MAX_OPERATIONS operasi per profil")
            val ops = buildList {
                for (i in 0 until arr.length()) {
                    val raw = arr.getJSONObject(i)
                    val parsed = SafetyGuard.parseOperation(raw) ?: invalid("Operasi ke-${i + 1} tidak dikenali")
                    val check = SafetyGuard.validate(parsed, emptySet())
                    if (!check.allowed) invalid(check.reason ?: "Operasi ke-${i + 1} ditolak")
                    add(JSONObject(raw.toString()))
                }
            }
            return AutopilotProfile(
                id = existing?.id ?: parseId(o) ?: UUID.randomUUID().toString(),
                name = name,
                operations = ops,
                createdAt = existing?.createdAt ?: nowMillis,
            )
        } catch (e: JSONException) {
            invalid("Format profil tidak valid")
        }
    }

    fun parseRuleInput(o: JSONObject, existing: AutopilotRule?, profiles: List<AutopilotProfile>): AutopilotRule {
        try {
            val name = parseName(o)
            val trigger = parseTrigger(o.optJSONObject("trigger") ?: invalid("Pemicu wajib diisi"))
            val action = parseAction(o.optJSONObject("action") ?: invalid("Aksi wajib diisi"))
            if (profiles.none { it.id == action.profileId }) invalid("Profil untuk aksi tidak ditemukan")
            if (!o.has("enabled")) invalid("Status aktif wajib diisi")
            return AutopilotRule(
                id = existing?.id ?: parseId(o) ?: UUID.randomUUID().toString(),
                name = name,
                enabled = o.getBoolean("enabled"),
                trigger = trigger,
                action = action,
                lastFiredAt = existing?.lastFiredAt,
                lastResult = existing?.lastResult,
            )
        } catch (e: JSONException) {
            invalid("Format aturan tidak valid")
        }
    }

    // ---- persistence (lenient) ----

    private fun ruleToJson(r: AutopilotRule): JSONObject = JSONObject().apply {
        put("id", r.id)
        put("name", r.name)
        put("enabled", r.enabled)
        put("trigger", triggerToJson(r.trigger))
        put("action", actionToJson(r.action))
        put("lastFiredAt", r.lastFiredAt ?: JSONObject.NULL)
        put("lastResult", r.lastResult ?: JSONObject.NULL)
    }

    private fun profileToJson(p: AutopilotProfile): JSONObject = JSONObject().apply {
        put("id", p.id)
        put("name", p.name)
        put("operations", JSONArray().apply { p.operations.forEach { put(it) } })
        put("createdAt", p.createdAt)
    }

    fun dataToJson(d: AutopilotData): JSONObject = JSONObject().apply {
        put("version", 1)
        put("profiles", JSONArray().apply { d.profiles.forEach { put(profileToJson(it)) } })
        put("rules", JSONArray().apply { d.rules.forEach { put(ruleToJson(it)) } })
        put("tiles", JSONArray().apply { d.tiles.forEach { put(it ?: JSONObject.NULL) } })
        put("config", JSONObject().apply {
            put("autoWirelessDebugging", d.config.autoWirelessDebugging)
            put("startOnBoot", d.config.startOnBoot)
        })
        put("profileSnapshots", JSONObject().apply { d.profileSnapshots.forEach { (k, v) -> put(k, v) } })
        put("blockedPackages", JSONArray(d.blockedPackages.sorted()))
    }

    fun dataFromJson(o: JSONObject): AutopilotData {
        val profiles = buildList {
            val arr = o.optJSONArray("profiles") ?: JSONArray()
            for (i in 0 until arr.length()) {
                runCatching {
                    val p = arr.getJSONObject(i)
                    val opsArr = p.getJSONArray("operations")
                    add(
                        AutopilotProfile(
                            id = p.getString("id"),
                            name = p.getString("name"),
                            operations = buildList { for (j in 0 until opsArr.length()) add(opsArr.getJSONObject(j)) },
                            createdAt = p.optLong("createdAt", 0L),
                        ),
                    )
                }
            }
        }
        val rules = buildList {
            val arr = o.optJSONArray("rules") ?: JSONArray()
            for (i in 0 until arr.length()) {
                runCatching {
                    val r = arr.getJSONObject(i)
                    add(
                        AutopilotRule(
                            id = r.getString("id"),
                            name = r.getString("name"),
                            enabled = r.optBoolean("enabled", false),
                            trigger = parseTrigger(r.getJSONObject("trigger")),
                            action = parseAction(r.getJSONObject("action")),
                            lastFiredAt = if (r.isNull("lastFiredAt")) null else r.optLong("lastFiredAt"),
                            lastResult = if (r.isNull("lastResult")) null else r.optString("lastResult"),
                        ),
                    )
                }
            }
        }
        val tilesArr = o.optJSONArray("tiles") ?: JSONArray()
        val tiles = List(3) { i ->
            if (i < tilesArr.length() && !tilesArr.isNull(i)) tilesArr.optString(i).ifBlank { null } else null
        }
        val cfg = o.optJSONObject("config")
        val config = AutopilotConfig(
            autoWirelessDebugging = cfg?.optBoolean("autoWirelessDebugging", false) ?: false,
            startOnBoot = cfg?.optBoolean("startOnBoot", true) ?: true,
        )
        val snaps = linkedMapOf<String, String>()
        o.optJSONObject("profileSnapshots")?.let { so ->
            for (k in so.keys()) snaps[k] = so.optString(k)
        }
        val blocked = linkedSetOf<String>()
        o.optJSONArray("blockedPackages")?.let { ba ->
            for (i in 0 until ba.length()) {
                val pkg = ba.optString(i).trim()
                if (SafetyGuard.isValidPackageName(pkg)) blocked.add(pkg)
            }
        }
        return AutopilotData(profiles, rules, tiles, config, snaps, blocked)
    }

    // ---- RPC state ----

    fun stateJson(
        data: AutopilotData,
        nowMillis: Long,
        zone: ZoneId,
        serviceRunning: Boolean,
        canWriteSecureSettings: Boolean,
        exactAlarmAllowed: Boolean,
    ): JSONObject = JSONObject().apply {
        put("profiles", JSONArray().apply { data.profiles.forEach { put(profileToJson(it)) } })
        put("rules", JSONArray().apply {
            for (r in data.rules) {
                put(ruleToJson(r).apply {
                    val t = r.trigger
                    if (r.enabled && t is AutopilotTrigger.Time) {
                        put("nextFireAt", AutopilotLogic.nextFireAt(t, nowMillis, zone))
                    } else {
                        put("nextFireAt", JSONObject.NULL)
                    }
                })
            }
        })
        put("tiles", JSONArray().apply {
            for (i in 0 until 3) {
                val pid = data.tiles.getOrNull(i)
                put(JSONObject().apply {
                    put("slot", i + 1)
                    put("profileId", pid ?: JSONObject.NULL)
                    put("active", data.isProfileActive(pid))
                })
            }
        })
        put("config", JSONObject().apply {
            put("autoWirelessDebugging", data.config.autoWirelessDebugging)
            put("startOnBoot", data.config.startOnBoot)
        })
        put("serviceRunning", serviceRunning)
        put("canWriteSecureSettings", canWriteSecureSettings)
        put("exactAlarmAllowed", exactAlarmAllowed)
    }
}
