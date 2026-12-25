package id.kodok.bridge.autopilot

import android.Manifest
import android.app.AlarmManager
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.provider.Settings
import android.service.quicksettings.TileService
import android.util.Log
import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.bridge.DeviceInventoryService
import id.kodok.bridge.doze.DozeManager
import id.kodok.bridge.firewall.FirewallManager
import id.kodok.bridge.safety.SafetyGuard
import id.kodok.bridge.snapshot.ProfileExecutor
import id.kodok.bridge.snapshot.SnapshotStore
import id.kodok.bridge.t
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONObject
import java.time.ZoneId

class FullProFeatures(
    private val context: Context,
    private val scope: CoroutineScope,
    private val adb: KodokAdbManager,
    private val snapshotStore: SnapshotStore,
    private val inventoryService: DeviceInventoryService,
    private val profileExecutor: ProfileExecutor,
    private val store: AutopilotStore,
    private val firewall: FirewallManager,
    private val doze: DozeManager,
    private val emitEvent: (event: String, params: JSONObject) -> Unit,
) : ProFeaturesController {

    enum class Origin { RULE, TILE, MANUAL }

    data class ExecResult(val ok: Boolean, val message: String)

    data class TileInfo(val name: String?, val assigned: Boolean, val active: Boolean, val script: Boolean = false)

    private val execMutex = Mutex()

    init {
        AutopilotNotifications.ensureChannels(context)
        store.onStructuralChange = {
            AutopilotAlarms.scheduleAll(context, store.snapshot().rules)
            AutopilotService.sync(context, shouldServiceRun())
        }
        // Best-effort restart after the process was killed (e.g. by HyperOS) and the app is opened again.
        scope.launch { AutopilotService.sync(context, shouldServiceRun()) }
    }

    // ---- state / mutations ----

    override fun canWriteSecureSettings(): Boolean =
        context.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED

    private fun exactAlarmAllowed(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        val am = context.getSystemService(AlarmManager::class.java) ?: return false
        return am.canScheduleExactAlarms()
    }

    fun shouldServiceRun(): Boolean {
        val d = store.snapshot()
        return AutopilotLogic.shouldServiceRun(
            enabledRuleCount = d.rules.count { it.enabled },
            blockedCount = d.blockedPackages.size,
            backend = firewall.cachedBackendOrUnknown(),
        )
    }

    private fun stateJson(): JSONObject = AutopilotCodec.stateJson(
        data = store.snapshot(),
        nowMillis = System.currentTimeMillis(),
        zone = ZoneId.systemDefault(),
        serviceRunning = AutopilotService.running,
        canWriteSecureSettings = canWriteSecureSettings(),
        exactAlarmAllowed = exactAlarmAllowed(),
    )

    override fun autopilotState(): JSONObject = stateJson()

    override fun saveProfile(profile: JSONObject): JSONObject {
        store.saveProfile(profile)
        refreshTiles()
        return stateJson()
    }

    override fun deleteProfile(id: String): JSONObject {
        store.deleteProfile(id)
        refreshTiles()
        return stateJson()
    }

    override fun saveRule(rule: JSONObject): JSONObject {
        store.saveRule(rule)
        return stateJson()
    }

    override fun deleteRule(id: String): JSONObject {
        store.deleteRule(id)
        return stateJson()
    }

    override fun saveScript(script: JSONObject): JSONObject {
        store.saveScript(script)
        refreshTiles()
        return stateJson()
    }

    override fun deleteScript(id: String): JSONObject {
        store.deleteScript(id)
        refreshTiles()
        return stateJson()
    }

    override fun setTile(slot: Int, profileId: String?, scriptId: String?): JSONObject {
        store.setTile(slot, profileId, scriptId)
        refreshTiles()
        return stateJson()
    }

    override fun setConfig(autoWirelessDebugging: Boolean?, startOnBoot: Boolean?): JSONObject {
        store.setConfig(autoWirelessDebugging, startOnBoot)
        return stateJson()
    }

    override suspend fun runNow(ruleId: String): JSONObject {
        val rule = store.snapshot().rules.firstOrNull { it.id == ruleId }
            ?: throw IllegalArgumentException(t("Aturan nggak ketemu", "Rule not found"))
        val res = executeAction(rule.action, Origin.MANUAL, rule.id, rule.name)
        return JSONObject().apply {
            put("ok", res.ok)
            put("message", res.message)
        }
    }

    override suspend fun grantSecureSettings(): JSONObject {
        if (canWriteSecureSettings()) {
            return JSONObject().put("granted", true).put("message", t("Izin sudah diberikan.", "Permission already granted."))
        }
        val res = adb.exec("pm grant ${context.packageName} android.permission.WRITE_SECURE_SETTINGS", timeoutMs = 15_000L)
        val granted = canWriteSecureSettings()
        val message = when {
            granted -> t("Izin diberikan.", "Permission granted.")
            res.miuiSecurityBlocked || res.stdout.contains("SecurityException", ignoreCase = true) ->
                t(
                    "Diblokir HyperOS: nyalakan 'USB debugging (Security settings)' di Opsi Pengembang, lalu coba lagi.",
                    "HyperOS blocked it. Turn on 'USB debugging (Security settings)' in Developer options, then try again.",
                )
            else -> res.stdout.ifBlank { "exit ${res.exitCode}" }.let { t("Gagal memberi izin: $it", "Couldn't grant the permission: $it") }
        }
        return JSONObject().put("granted", granted).put("message", message)
    }

    override suspend fun firewallStatus(): JSONObject = firewall.statusJson(store.snapshot().blockedPackages)

    override suspend fun dozeStatus(): JSONObject = doze.statusJson()

    override suspend fun dozeAppState(packageName: String): JSONObject = doze.appStateJson(packageName)

    override fun onSnapshotRolledBack(snapshotId: String) {
        store.clearSnapshot(snapshotId)
        refreshTiles()
    }

    override fun onAdbConnected() {
        scope.launch {
            runCatching { reapplyFirewall() }
                .onFailure { Log.w(TAG, "Firewall re-apply gagal: ${it.message}") }
        }
    }

    // ---- firewall re-apply ----

    suspend fun reapplyFirewall() {
        if (!adb.isConnected) return
        val blocked = store.snapshot().blockedPackages
        if (blocked.isEmpty()) return
        firewall.reapplyBlocked(blocked)
        // Backend is detected now: the service may no longer be needed (netpolicy/unsupported without rules).
        AutopilotService.sync(context, shouldServiceRun())
    }

    // ---- connectivity helpers ----

    fun isWifiConnected(): Boolean {
        val cm = context.getSystemService(ConnectivityManager::class.java) ?: return false
        val caps = cm.getNetworkCapabilities(cm.activeNetwork ?: return false) ?: return false
        return caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
    }

    /** Switches Wireless debugging on (if allowed) and connects the local ADB client. */
    suspend fun connectAdbForAutomation(): Boolean {
        if (adb.isConnected) return true
        val cfg = store.snapshot().config
        if (cfg.autoWirelessDebugging && canWriteSecureSettings() && isWifiConnected()) {
            runCatching { Settings.Global.putInt(context.contentResolver, "adb_wifi_enabled", 1) }
                .onFailure { Log.w(TAG, "Gagal menyalakan Wireless debugging: ${it.message}") }
        }
        runCatching { adb.autoConnectLocal(timeoutMs = 20_000L) }
        return adb.isConnected
    }

    // ---- execution pipeline ----

    suspend fun runRule(rule: AutopilotRule) {
        executeAction(rule.action, Origin.RULE, rule.id, rule.name)
    }

    suspend fun fireRule(ruleId: String) {
        val rule = store.snapshot().rules.firstOrNull { it.id == ruleId && it.enabled } ?: return
        runRule(rule)
    }

    fun fireRuleAsync(ruleId: String) {
        scope.launch { fireRule(ruleId) }
    }

    suspend fun executeAction(
        action: AutopilotAction,
        origin: Origin,
        ruleId: String?,
        label: String,
    ): ExecResult = execMutex.withLock {
        executeActionLocked(action, origin, ruleId, label)
    }

    private suspend fun executeActionLocked(
        action: AutopilotAction,
        origin: Origin,
        ruleId: String?,
        label: String,
    ): ExecResult {
        val result = try {
            doExecute(action)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "Eksekusi aksi gagal", e)
            (e.message ?: e.javaClass.simpleName).let { ExecResult(false, t("Gagal: $it", "Failed: $it")) }
        }
        if (ruleId != null) {
            runCatching { store.markRuleFired(ruleId, System.currentTimeMillis(), result.message) }
        }
        if (origin != Origin.MANUAL) {
            runCatching {
                AutopilotNotifications.postResult(
                    context,
                    id = AutopilotNotifications.RESULT_ID_BASE + (ruleId ?: label).hashCode().mod(1000),
                    title = label,
                    text = result.message,
                )
            }
        }
        refreshTiles()
        return result
    }

    private fun fail(msg: String) = ExecResult(false, msg)

    /** Skrip tidak dicatat di Snapshot. Isinya tidak ditulis ke log. */
    private suspend fun runScript(scriptId: String): ExecResult {
        val script = store.snapshot().scripts.firstOrNull { it.id == scriptId } ?: return fail(t("Skrip sudah dihapus", "That script was deleted"))
        // Skrip bisa diubah setelah dipasang ke aturan atau tile.
        if (AutopilotCodec.hasPlaceholder(script.body)) return fail(t("${script.name} masih ada bagian yang kosong. Isi dulu.", "${script.name} still has blanks. Fill them in first."))
        if (!connectAdbForAutomation()) return fail(t("Debugging nirkabel belum tersambung (cek Wi-Fi)", "Wireless debugging isn't connected (check Wi-Fi)"))
        val res = try {
            // Baris baru di akhir: komentar di baris terakhir jangan sampai memakan kurung penutup exec.
            adb.exec(script.body + "\n", timeoutMs = SCRIPT_TIMEOUT_MS, detectMiuiBlock = false, logCommand = false, retry = false)
        } catch (e: KodokAdbManager.AdbTimeoutException) {
            return fail(t("${script.name} dihentikan setelah 2 menit", "${script.name} was stopped after 2 minutes"))
        }
        if (res.exitCode == 0) return ExecResult(true, t("${script.name} selesai", "${script.name} finished"))
        val last = res.stdout.trim().substringAfterLast('\n').trim().take(80)
        val detail = if (last.isEmpty()) "" else ": $last"
        return fail(t("${script.name} gagal (kode ${res.exitCode})$detail", "${script.name} failed (code ${res.exitCode})$detail"))
    }

    private suspend fun doExecute(action: AutopilotAction): ExecResult {
        if (action is AutopilotAction.RunScript) return runScript(action.scriptId)
        val data = store.snapshot()
        val profile = data.profiles.firstOrNull { it.id == action.profileId }
            ?: return fail(t("Profil sudah dihapus", "That profile was deleted"))

        val apply = action is AutopilotAction.ApplyProfile
        if (apply && data.profileSnapshots.containsKey(profile.id)) {
            return ExecResult(true, t("${profile.name} sudah aktif", "${profile.name} is already on"))
        }
        if (!apply && !data.profileSnapshots.containsKey(profile.id)) {
            return fail(t("Nggak ada perubahan dari profil ini yang bisa dibatalkan", "This profile has no changes to undo"))
        }

        if (!connectAdbForAutomation()) return fail(t("Debugging nirkabel belum tersambung (cek Wi-Fi)", "Wireless debugging isn't connected (check Wi-Fi)"))

        return if (apply) {
            val ops = profile.operations.mapIndexed { i, o ->
                SafetyGuard.parseOperation(o)
                    ?: throw IllegalArgumentException(t("Operasi ke-${i + 1} nggak dikenali", "Unknown operation #${i + 1}"))
            }
            val summary = profileExecutor.apply(
                profileId = "autopilot:${profile.id}",
                profileName = profile.name,
                operations = ops,
                dynamicProtectedPackages = inventoryService.getDynamicProtectedPackages(),
            )
            if (summary.appliedCount > 0 && snapshotStore.load(summary.snapshotId) != null) {
                store.setProfileSnapshot(profile.id, summary.snapshotId)
            }
            emitSnapshotChanged()
            ExecResult(
                summary.appliedCount > 0,
                t(
                    "${profile.name} diterapkan (${summary.appliedCount} ok, ${summary.failedCount} gagal)",
                    "${profile.name} applied (${summary.appliedCount} ok, ${summary.failedCount} failed)",
                ),
            )
        } else {
            val sid = data.profileSnapshots.getValue(profile.id)
            if (snapshotStore.load(sid) == null) {
                store.setProfileSnapshot(profile.id, null)
                return fail(t("Snapshot ${profile.name} sudah nggak ada", "The ${profile.name} snapshot no longer exists"))
            }
            val summary = profileExecutor.rollback(sid)
            if (summary.failedCount == 0) store.setProfileSnapshot(profile.id, null)
            emitSnapshotChanged()
            ExecResult(
                summary.failedCount == 0,
                t(
                    "${profile.name} dibatalkan (${summary.restoredCount} ok, ${summary.failedCount} gagal)",
                    "${profile.name} undone (${summary.restoredCount} ok, ${summary.failedCount} failed)",
                ),
            )
        }
    }

    private fun emitSnapshotChanged() {
        emitEvent("snapshot.changed", JSONObject().put("snapshotId", snapshotStore.getActiveSnapshotId() ?: JSONObject.NULL))
    }

    // ---- tiles ----

    fun tileInfo(slot: Int): TileInfo {
        val d = store.snapshot()
        val pid = d.tiles.getOrNull(slot - 1)
        tileScript(d, pid)?.let { return TileInfo(it.name, assigned = true, active = false, script = true) }
        val profile = d.profiles.firstOrNull { it.id == pid }
        return TileInfo(profile?.name, profile != null, profile != null && d.isProfileActive(profile.id))
    }

    private fun tileScript(d: AutopilotData, tile: String?): AutopilotScript? {
        val id = AutopilotCodec.tileScriptId(tile) ?: return null
        return d.scripts.firstOrNull { it.id == id }
    }

    suspend fun toggleTile(slot: Int): ExecResult = execMutex.withLock {
        val d = store.snapshot()
        val pid = d.tiles.getOrNull(slot - 1)
        tileScript(d, pid)?.let {
            return@withLock executeActionLocked(AutopilotAction.RunScript(it.id), Origin.TILE, null, "Kakas $slot · ${it.name}")
        }
        val profile = d.profiles.firstOrNull { it.id == pid }
            ?: return@withLock fail(t("Tile belum diatur", "This tile isn't set up yet"))
        val action = if (d.isProfileActive(profile.id)) {
            AutopilotAction.RollbackProfile(profile.id)
        } else {
            AutopilotAction.ApplyProfile(profile.id)
        }
        executeActionLocked(action, Origin.TILE, null, "Kakas $slot · ${profile.name}")
    }

    fun refreshTiles() {
        runCatching {
            for (cls in listOf(KodokTile1Service::class.java, KodokTile2Service::class.java, KodokTile3Service::class.java)) {
                TileService.requestListeningState(context, ComponentName(context, cls))
            }
        }
    }

    companion object {
        const val TAG = "KodokAutopilot"
        private const val SCRIPT_TIMEOUT_MS = 120_000L
    }
}
