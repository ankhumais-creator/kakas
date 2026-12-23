package id.kodok.bridge.autopilot

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

/**
 * Thread-safe `filesDir/autopilot.json` holder. Atomic temp-file + rename writes, like SnapshotStore.
 * [onStructuralChange] fires after profiles/rules/config/tiles/blocked-packages changes (not for
 * bookkeeping like last-fired or snapshot mappings).
 */
class AutopilotStore(private val file: File) {

    constructor(context: Context) : this(File(context.filesDir, "autopilot.json"))

    private val lock = Any()
    private var cache: AutopilotData? = null

    @Volatile
    var onStructuralChange: (() -> Unit)? = null

    fun snapshot(): AutopilotData = synchronized(lock) {
        cache ?: load().also { cache = it }
    }

    private fun load(): AutopilotData {
        val bak = File(file.parentFile, file.name + ".bak")
        if (file.exists()) {
            val raw = runCatching { file.readText() }.getOrNull()
            if (!raw.isNullOrBlank()) {
                val parsed = runCatching { AutopilotCodec.dataFromJson(JSONObject(raw)) }
                if (parsed.isSuccess) return parsed.getOrThrow()
                // Preserve corrupt primary file so user data isn't silently lost.
                val corrupt = File(file.parentFile, "${file.name}.corrupt.${System.currentTimeMillis()}")
                runCatching { file.copyTo(corrupt, overwrite = true) }
            }
        }
        if (bak.exists()) {
            val bakParsed = runCatching { AutopilotCodec.dataFromJson(JSONObject(bak.readText())) }
            if (bakParsed.isSuccess) return bakParsed.getOrThrow()
        }
        return AutopilotData()
    }

    private fun write(data: AutopilotData) {
        file.parentFile?.mkdirs()
        val tmp = File(file.parentFile, file.name + ".tmp")
        val bak = File(file.parentFile, file.name + ".bak")
        val text = AutopilotCodec.dataToJson(data).toString(2)
        val bytes = text.toByteArray(Charsets.UTF_8)
        FileOutputStream(tmp).use { fos ->
            fos.write(bytes)
            fos.flush()
            runCatching { fos.fd.sync() }
        }
        if (file.exists()) {
            val existingOk = runCatching { AutopilotCodec.dataFromJson(JSONObject(file.readText())) }.isSuccess
            if (existingOk) {
                runCatching { file.copyTo(bak, overwrite = true) }
            }
        }
        if (!tmp.renameTo(file)) {
            FileOutputStream(file).use { fos ->
                fos.write(bytes)
                fos.flush()
                runCatching { fos.fd.sync() }
            }
            tmp.delete()
        }
    }

    private fun mutate(structural: Boolean, block: (AutopilotData) -> AutopilotData): AutopilotData {
        val result = synchronized(lock) {
            val cur = snapshot()
            val next = block(cur)
            if (next != cur) {
                write(next)
                cache = next
            }
            next
        }
        if (structural) runCatching { onStructuralChange?.invoke() }
        return result
    }

    fun saveProfile(input: JSONObject, nowMillis: Long = System.currentTimeMillis()): AutopilotData =
        mutate(true) { d ->
            val inputId = input.optString("id", "").takeIf { it.isNotEmpty() && !input.isNull("id") }
            val existing = d.profiles.firstOrNull { it.id == inputId }
            val p = AutopilotCodec.parseProfileInput(input, existing, nowMillis)
            if (d.profiles.any { it.id == p.id && it !== existing }) {
                throw IllegalArgumentException("ID profil sudah dipakai")
            }
            val list = if (existing != null) d.profiles.map { if (it.id == p.id) p else it } else d.profiles + p
            d.copy(profiles = list)
        }

    fun deleteProfile(id: String): AutopilotData = mutate(true) { d ->
        if (d.profiles.none { it.id == id }) throw IllegalArgumentException("Profil tidak ditemukan")
        d.copy(
            profiles = d.profiles.filter { it.id != id },
            rules = d.rules.map { if (it.action.profileId == id) it.copy(enabled = false) else it },
            tiles = d.tiles.map { if (it == id) null else it },
            profileSnapshots = d.profileSnapshots - id,
        )
    }

    fun saveRule(input: JSONObject): AutopilotData = mutate(true) { d ->
        val inputId = input.optString("id", "").takeIf { it.isNotEmpty() && !input.isNull("id") }
        val existing = d.rules.firstOrNull { it.id == inputId }
        val r = AutopilotCodec.parseRuleInput(input, existing, d.profiles)
        val list = if (existing != null) d.rules.map { if (it.id == r.id) r else it } else d.rules + r
        d.copy(rules = list)
    }

    fun deleteRule(id: String): AutopilotData = mutate(true) { d ->
        if (d.rules.none { it.id == id }) throw IllegalArgumentException("Aturan tidak ditemukan")
        d.copy(rules = d.rules.filter { it.id != id })
    }

    fun setTile(slot: Int, profileId: String?): AutopilotData = mutate(true) { d ->
        if (slot !in 1..3) throw IllegalArgumentException("Slot tile harus 1-3")
        if (profileId != null && d.profiles.none { it.id == profileId }) {
            throw IllegalArgumentException("Profil tidak ditemukan")
        }
        d.copy(tiles = d.tiles.mapIndexed { i, v -> if (i == slot - 1) profileId else v })
    }

    fun setConfig(autoWirelessDebugging: Boolean?, startOnBoot: Boolean?): AutopilotData = mutate(true) { d ->
        d.copy(
            config = d.config.copy(
                autoWirelessDebugging = autoWirelessDebugging ?: d.config.autoWirelessDebugging,
                startOnBoot = startOnBoot ?: d.config.startOnBoot,
            ),
        )
    }

    fun setProfileSnapshot(profileId: String, snapshotId: String?): AutopilotData = mutate(false) { d ->
        d.copy(
            profileSnapshots = if (snapshotId == null) d.profileSnapshots - profileId
            else d.profileSnapshots + (profileId to snapshotId),
        )
    }

    /** Forget every profile mapping that points to [snapshotId] (snapshot was rolled back elsewhere). */
    fun clearSnapshot(snapshotId: String): AutopilotData = mutate(false) { d ->
        d.copy(profileSnapshots = d.profileSnapshots.filterValues { it != snapshotId })
    }

    fun markRuleFired(ruleId: String, firedAt: Long, result: String): AutopilotData = mutate(false) { d ->
        d.copy(rules = d.rules.map { if (it.id == ruleId) it.copy(lastFiredAt = firedAt, lastResult = result) else it })
    }

    fun setBlocked(pkg: String, blocked: Boolean): AutopilotData = mutate(true) { d ->
        d.copy(blockedPackages = if (blocked) d.blockedPackages + pkg else d.blockedPackages - pkg)
    }
}
