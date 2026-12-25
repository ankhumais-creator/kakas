package id.kodok.bridge.snapshot

import android.content.Context
import id.kodok.bridge.t
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

data class PackageSnapshotEntry(
    val packageName: String,
    val wasEnabled: Boolean,
    val restoreAction: String = "enable", // "enable" | "disable" | "unsuspend" | "install_existing" | "uninstall" | "none"
)

data class SettingSnapshotEntry(
    val namespace: String,
    val key: String,
    val previousValue: String?, // null means unset -> delete on rollback
)

data class BucketSnapshotEntry(
    val packageName: String,
    val previousBucket: String,
)

data class AppOpSnapshotEntry(
    val packageName: String,
    val op: String,
    val previousMode: String,
)

data class FirewallSnapshotEntry(
    val packageName: String,
    val wasBlocked: Boolean,
)

data class DozeSnapshotEntry(
    val packageName: String,
    val wasExempt: Boolean,
)

data class ProfileSnapshot(
    val snapshotId: String,
    val profileId: String,
    val profileName: String,
    val createdAt: Long,
    val packages: List<PackageSnapshotEntry>,
    val settings: List<SettingSnapshotEntry>,
    val buckets: List<BucketSnapshotEntry> = emptyList(),
    val appOps: List<AppOpSnapshotEntry> = emptyList(),
    val firewall: List<FirewallSnapshotEntry> = emptyList(),
    val doze: List<DozeSnapshotEntry> = emptyList(),
)

class SnapshotStore(
    context: Context,
    dirName: String = "snapshots",
    prefsName: String = "kodok_snapshots",
) {

    private val dir = File(context.filesDir, dirName).apply { mkdirs() }
    private val prefs = context.getSharedPreferences(prefsName, Context.MODE_PRIVATE)
    private val lock = Any()

    fun getActiveSnapshotId(): String? = prefs.getString("active_snapshot_id", null)

    fun setActiveSnapshotId(snapshotId: String?) {
        prefs.edit().apply {
            if (snapshotId == null) remove("active_snapshot_id")
            else putString("active_snapshot_id", snapshotId)
        }.apply()
    }

    fun save(snapshot: ProfileSnapshot, activate: Boolean = true) = synchronized(lock) {
        writeSnapshotFile(snapshot)
        if (activate) {
            setActiveSnapshotId(snapshot.snapshotId)
        }
        pruneOldSnapshots(keepId = snapshot.snapshotId)
    }

    fun update(snapshot: ProfileSnapshot) = synchronized(lock) {
        writeSnapshotFile(snapshot)
    }

    private fun writeSnapshotFile(snapshot: ProfileSnapshot) {
        val root = SnapshotJson.toJson(snapshot)
        dir.mkdirs()
        val target = File(dir, "${snapshot.snapshotId}.json")
        val tmp = File(dir, "${snapshot.snapshotId}.json.tmp")
        val bytes = root.toString(2).toByteArray(Charsets.UTF_8)
        FileOutputStream(tmp).use { fos ->
            fos.write(bytes)
            fos.flush()
            runCatching { fos.fd.sync() }
        }
        if (!tmp.renameTo(target)) {
            FileOutputStream(target).use { fos ->
                fos.write(bytes)
                fos.flush()
                runCatching { fos.fd.sync() }
            }
            tmp.delete()
        }
    }

    private fun pruneOldSnapshots(keepId: String) {
        val activeId = getActiveSnapshotId()
        val all = listAll()
        if (all.size <= MAX_SNAPSHOTS) return
        for (old in all.drop(MAX_SNAPSHOTS)) {
            if (old.snapshotId == activeId || old.snapshotId == keepId) continue
            runCatching {
                val safeId = old.snapshotId.replace(Regex("[^a-zA-Z0-9_-]"), "")
                File(dir, "$safeId.json").delete()
            }
        }
    }

    fun load(snapshotId: String): ProfileSnapshot? = synchronized(lock) {
        val safeId = snapshotId.replace(Regex("[^a-zA-Z0-9_-]"), "")
        val file = File(dir, "$safeId.json")
        if (!file.exists()) return null
        return try {
            parseSnapshot(JSONObject(file.readText()))
        } catch (e: JSONException) {
            throw IllegalStateException(t("Snapshot $safeId rusak (${e.message})", "Snapshot $safeId is damaged (${e.message})"), e)
        }
    }

    fun listAll(): List<ProfileSnapshot> = synchronized(lock) {
        val files = dir.listFiles { f -> f.isFile && f.name.endsWith(".json") } ?: return emptyList()
        return files.mapNotNull { file ->
            runCatching { parseSnapshot(JSONObject(file.readText())) }.getOrNull()
        }.sortedByDescending { it.createdAt }
    }

    private fun parseSnapshot(obj: JSONObject): ProfileSnapshot = SnapshotJson.parse(obj)

    companion object {
        private const val MAX_SNAPSHOTS = 30
    }
}

/** Pure (Android-free) snapshot JSON codec, kept separate so it is unit-testable on the JVM. */
internal object SnapshotJson {
    fun toJson(snapshot: ProfileSnapshot): JSONObject = JSONObject().apply {

        put("snapshotId", snapshot.snapshotId)
        put("profileId", snapshot.profileId)
        put("profileName", snapshot.profileName)
        put("createdAt", snapshot.createdAt)
        put("packages", JSONArray().apply {
            for (p in snapshot.packages) {
                put(JSONObject().apply {
                    put("packageName", p.packageName)
                    put("wasEnabled", p.wasEnabled)
                    put("restoreAction", p.restoreAction)
                })
            }
        })
        put("settings", JSONArray().apply {
            for (s in snapshot.settings) {
                put(JSONObject().apply {
                    put("namespace", s.namespace)
                    put("key", s.key)
                    if (s.previousValue != null) put("previousValue", s.previousValue)
                    else put("previousValue", JSONObject.NULL)
                })
            }
        })
        put("buckets", JSONArray().apply {
            for (b in snapshot.buckets) {
                put(JSONObject().apply {
                    put("packageName", b.packageName)
                    put("previousBucket", b.previousBucket)
                })
            }
        })
        put("appOps", JSONArray().apply {
            for (a in snapshot.appOps) {
                put(JSONObject().apply {
                    put("packageName", a.packageName)
                    put("op", a.op)
                    put("previousMode", a.previousMode)
                })
            }
        })
        put("firewall", JSONArray().apply {
            for (f in snapshot.firewall) {
                put(JSONObject().apply {
                    put("packageName", f.packageName)
                    put("wasBlocked", f.wasBlocked)
                })
            }
        })
        put("doze", JSONArray().apply {
            for (d in snapshot.doze) {
                put(JSONObject().apply {
                    put("packageName", d.packageName)
                    put("wasExempt", d.wasExempt)
                })
            }
        })
    }

    fun parse(obj: JSONObject): ProfileSnapshot {
        val pkgsJson = obj.optJSONArray("packages") ?: JSONArray()
        val pkgs = buildList {
            for (i in 0 until pkgsJson.length()) {
                val p = pkgsJson.getJSONObject(i)
                val wasEnabled = p.getBoolean("wasEnabled")
                val defaultAction = if (wasEnabled) "enable" else "disable"
                add(
                    PackageSnapshotEntry(
                        packageName = p.getString("packageName"),
                        wasEnabled = wasEnabled,
                        restoreAction = p.optString("restoreAction", defaultAction).ifBlank { defaultAction },
                    ),
                )
            }
        }

        val setsJson = obj.optJSONArray("settings") ?: JSONArray()
        val sets = buildList {
            for (i in 0 until setsJson.length()) {
                val s = setsJson.getJSONObject(i)
                val prev = if (s.isNull("previousValue")) null else s.optString("previousValue")
                add(
                    SettingSnapshotEntry(
                        namespace = s.getString("namespace"),
                        key = s.getString("key"),
                        previousValue = prev,
                    ),
                )
            }
        }

        val bucketsJson = obj.optJSONArray("buckets") ?: JSONArray()
        val buckets = buildList {
            for (i in 0 until bucketsJson.length()) {
                val b = bucketsJson.getJSONObject(i)
                add(
                    BucketSnapshotEntry(
                        packageName = b.getString("packageName"),
                        previousBucket = b.optString("previousBucket", "active"),
                    ),
                )
            }
        }

        val appOpsJson = obj.optJSONArray("appOps") ?: JSONArray()
        val appOps = buildList {
            for (i in 0 until appOpsJson.length()) {
                val a = appOpsJson.getJSONObject(i)
                add(
                    AppOpSnapshotEntry(
                        packageName = a.getString("packageName"),
                        op = a.getString("op"),
                        previousMode = a.optString("previousMode", "default"),
                    ),
                )
            }
        }

        val firewallJson = obj.optJSONArray("firewall") ?: JSONArray()
        val firewall = buildList {
            for (i in 0 until firewallJson.length()) {
                val f = firewallJson.getJSONObject(i)
                add(
                    FirewallSnapshotEntry(
                        packageName = f.getString("packageName"),
                        wasBlocked = f.optBoolean("wasBlocked", false),
                    ),
                )
            }
        }

        val dozeJson = obj.optJSONArray("doze") ?: JSONArray()
        val doze = buildList {
            for (i in 0 until dozeJson.length()) {
                val d = dozeJson.getJSONObject(i)
                add(
                    DozeSnapshotEntry(
                        packageName = d.getString("packageName"),
                        wasExempt = d.optBoolean("wasExempt", false),
                    ),
                )
            }
        }

        return ProfileSnapshot(
            snapshotId = obj.getString("snapshotId"),
            profileId = obj.getString("profileId"),
            profileName = obj.getString("profileName"),
            createdAt = obj.getLong("createdAt"),
            packages = pkgs,
            settings = sets,
            buckets = buckets,
            appOps = appOps,
            firewall = firewall,
            doze = doze,
        )
    }
}
