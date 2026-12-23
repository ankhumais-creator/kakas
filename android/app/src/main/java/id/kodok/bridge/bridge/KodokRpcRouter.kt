package id.kodok.bridge.bridge

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.util.Log
import id.kodok.bridge.BuildConfig
import id.kodok.bridge.adb.AdbPairingService
import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.installer.InstallerController
import id.kodok.bridge.adb.PairingLogic
import id.kodok.bridge.autopilot.ProFeaturesController
import id.kodok.bridge.safety.ProfileOp
import id.kodok.bridge.safety.SafetyGuard
import id.kodok.bridge.snapshot.ProfileExecutor
import id.kodok.bridge.snapshot.SnapshotStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

class KodokRpcRouter(
    private val context: Context,
    private val scope: CoroutineScope,
    private val adb: KodokAdbManager,
    private val snapshotStore: SnapshotStore,
    private val inventoryService: DeviceInventoryService,
    private val profileExecutor: ProfileExecutor,
    private val proFeatures: ProFeaturesController? = null,
    private val installer: InstallerController? = null,
    private val remoteTargets: RemoteTargetController? = null,
    private val getWebSourceInfo: () -> String,
    private val onRequestStartPairingService: () -> Unit,
    private val emitEvent: (event: String, params: JSONObject) -> Unit,
) {
    companion object {
        private val revertScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        private val wmLock = Any()

        /** Job revert tampilan sementara per target (`local` / `remote:<serial>`), dijaga [wmLock]. */
        private val wmRevertJobs = HashMap<String, Job>()

        private const val MSG_LOCAL_ONLY = "Fitur ini hanya untuk HP ini (bukan HP lain)."
    }

    init {
        remoteTargets?.onSessionInvalidated = { oldSerial ->
            cancelRevertJob("remote:$oldSerial")
        }
    }

    private fun installerOrThrow(): InstallerController =
        installer ?: throw IllegalArgumentException("Fitur ini tidak tersedia.")

    private fun pro(): ProFeaturesController =
        proFeatures ?: throw IllegalArgumentException("Fitur ini tidak tersedia.")

    /** Sasaran satu panggilan RPC: HP ini (lokal) atau HP lain yang sedang tersambung. */
    private inner class Target(
        val id: String,
        val adb: KodokAdbManager,
        val store: SnapshotStore,
        val inventory: DeviceInventoryService,
        val executor: ProfileExecutor,
        val remote: RemoteTargetController.Bundle?,
        val verifySession: () -> Unit = {},
    ) {
        val isRemote: Boolean get() = remote != null
    }

    private fun localTarget() = Target(
        id = "local",
        adb = adb,
        store = snapshotStore,
        inventory = inventoryService,
        executor = profileExecutor,
        remote = null,
    )

    /** Nilai param `target` (kosong/null/"local" = lokal). */
    private fun targetParam(params: JSONObject): String {
        if (params.isNull("target")) return "local"
        return params.optString("target", "local").trim().ifEmpty { "local" }
    }

    /** Menentukan sasaran RPC; menolak target HP lain yang tidak cocok/tidak tersambung. */
    private fun resolveTarget(params: JSONObject, requireConnected: Boolean = true): Target {
        val raw = targetParam(params)
        if (raw == "local") return localTarget()
        val rt = remoteTargets ?: throw IllegalArgumentException("Fitur ini tidak tersedia.")
        val b = rt.bundleFor(raw, requireConnected)
        val epoch = rt.currentSessionEpoch(b.serial)
        if (requireConnected && epoch == null) {
            throw IllegalStateException(RemoteTargetController.MSG_TARGET_LOST)
        }
        val guard: () -> Unit = if (epoch != null) {
            { rt.assertSessionValid(b.serial, epoch) }
        } else {
            {}
        }
        return Target(
            id = b.targetId,
            adb = b.adb,
            store = b.snapshotStore,
            inventory = b.inventory,
            executor = b.profileExecutor,
            remote = b,
            verifySession = guard,
        )
    }

    /** Metode khusus HP ini: tolak bila `target` menunjuk HP lain. */
    private fun requireLocalTarget(params: JSONObject) {
        if (targetParam(params) != "local") throw IllegalArgumentException(MSG_LOCAL_ONLY)
    }

    private fun cancelRevertJob(targetId: String) {
        synchronized(wmLock) {
            wmRevertJobs.remove(targetId)?.cancel()
        }
    }

    fun handleIncomingMessage(
        raw: String,
        sendReply: (String) -> Unit,
    ) {
        val req = runCatching { JSONObject(raw) }.getOrNull() ?: return
        val id = req.optString("id", "")
        val method = req.optString("method", "")
        val params = req.optJSONObject("params") ?: JSONObject()

        if (id.isEmpty() || method.isEmpty()) return

        scope.launch(Dispatchers.IO) {
            Log.d("KodokTrace", "RPC IN: $method id=$id")
            try {
                val result = dispatch(method, params)
                Log.d("KodokTrace", "RPC OK: $method id=$id")
                val response = JSONObject().apply {
                    put("jsonrpc", "2.0")
                    put("id", id)
                    put("result", result)
                }
                sendReply(response.toString())
            } catch (e: Exception) {
                Log.e("KodokTrace", "RPC ERR: $method id=$id", e)
                val errCode = when (e) {
                    is IllegalAccessException -> -32001
                    else -> -32000
                }
                val response = JSONObject().apply {
                    put("jsonrpc", "2.0")
                    put("id", id)
                    put("error", JSONObject().apply {
                        put("code", errCode)
                        put("message", e.message ?: e.javaClass.simpleName)
                    })
                }
                sendReply(response.toString())
            }
        }
    }

    private suspend fun dispatch(
        method: String,
        params: JSONObject,
    ): JSONObject {
        if (method.startsWith("autopilot.") ||
            method == "system.grantSecureSettings" ||
            method == "firewall.status" ||
            method == "doze.status" ||
            method == "doze.appState"
        ) {
            requireLocalTarget(params)
        }
        if (method.startsWith("target.")) return dispatchTarget(method, params)

        return when (method) {
            // Status HP lain boleh dibaca walau terputus (state "disconnected"); target yang tak cocok tetap ditolak.
            "bridge.status" -> buildStatusJson(resolveTarget(params, requireConnected = false).remote)

            "adb.startPairing" -> {
                requireLocalTarget(params)
                onRequestStartPairingService()
                JSONObject().put("started", true)
            }

            "adb.stopPairing" -> {
                requireLocalTarget(params)
                context.stopService(Intent(context, AdbPairingService::class.java))
                JSONObject().put("stopped", true)
            }

            "adb.pairManual" -> {
                requireLocalTarget(params)
                val host = params.optString("host", "127.0.0.1").ifBlank { "127.0.0.1" }
                val port = params.optInt("port", -1)
                val code = PairingLogic.sanitizePairingCode(params.optString("code", ""))
                require(port in 1..65535) { "Port pairing tidak valid" }
                require(code.length == 6) { "Kode pairing harus 6 digit" }
                adb.pairDevice(
                    host,
                    port,
                    code,
                    preferLoopbackFirst = host == PairingLogic.LOOPBACK_HOST,
                ).getOrThrow()
                val conn = adb.autoConnectLocal(timeoutMs = 6000L)
                if (conn.isSuccess) {
                    runCatching {
                        context.stopService(Intent(context, AdbPairingService::class.java))
                    }
                }
                emitEvent("adb.stateChanged", buildStatusJson())
                JSONObject().apply {
                    put("paired", true)
                    put("connected", conn.isSuccess)
                    conn.exceptionOrNull()?.message?.let { put("connectError", it) }
                }
            }

            "adb.connectManual" -> {
                requireLocalTarget(params)
                val host = params.optString("host", "127.0.0.1").ifBlank { "127.0.0.1" }
                val port = params.optInt("port", -1)
                require(port in 1..65535) { "Port tidak valid" }
                adb.connectManual(host, port).getOrThrow()
                emitEvent("adb.stateChanged", buildStatusJson())
                JSONObject().put("connected", true)
            }

            "adb.reconnect" -> {
                requireLocalTarget(params)
                val (host, port) = adb.autoConnectLocal().getOrThrow()
                emitEvent("adb.stateChanged", buildStatusJson())
                JSONObject().apply {
                    put("connected", true)
                    put("host", host)
                    put("port", port)
                }
            }

            "adb.openDevSettings" -> {
                requireLocalTarget(params)
                val intent = Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT)
                }
                runCatching { context.startActivity(intent) }.onFailure {
                    val fallback = Intent(Settings.ACTION_SETTINGS).apply {
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT)
                    }
                    context.startActivity(fallback)
                }
                JSONObject().put("opened", true)
            }

            "device.inventory" -> resolveTarget(params).inventory.collectInventory()

            "diag.metrics" -> resolveTarget(params).inventory.collectDiagnostics()

            "diag.gfxinfo" -> {
                val pkg = params.optString("packageName", "").trim()
                require(pkg.isNotEmpty()) { "packageName wajib diisi" }
                resolveTarget(params).inventory.collectGfxInfo(pkg)
            }

            "diag.wakelocks" -> resolveTarget(params).inventory.collectWakelocks()

            "display.get" -> resolveTarget(params).inventory.collectDisplayMetrics()

            "display.applyTemp" -> {
                val t = resolveTarget(params)
                val width = if (params.isNull("width")) null else params.optInt("width", 0).takeIf { it > 0 }
                val height = if (params.isNull("height")) null else params.optInt("height", 0).takeIf { it > 0 }
                val density = if (params.isNull("density")) null else params.optInt("density", 0).takeIf { it > 0 }
                val revertSec = params.optInt("revertSec", 15).coerceIn(5, 60)
                require(width != null || density != null) { "Isi resolusi atau DPI terlebih dahulu" }
                val cmds = mutableListOf<String>()
                val resetCmds = mutableListOf<String>()
                if (width != null || height != null) {
                    val w = width ?: 0
                    val h = height ?: 0
                    require(SafetyGuard.isValidDisplayDimension(w, h)) { "Resolusi tidak valid (360..4096)" }
                    cmds.add("wm size ${w}x${h}")
                    resetCmds.add("wm size reset")
                }
                if (density != null) {
                    require(SafetyGuard.isValidDensity(density)) { "DPI tidak valid (120..720)" }
                    cmds.add("wm density $density")
                    resetCmds.add("wm density reset")
                }
                cancelRevertJob(t.id)
                val res = t.adb.exec(cmds.joinToString(" && "))
                if (res.exitCode != 0 || res.miuiSecurityBlocked) {
                    throw IllegalArgumentException("Gagal menerapkan wm: ${res.stdout}")
                }
                val revertScript = resetCmds.joinToString("; ")
                val targetAdb = t.adb
                val checkSession = t.verifySession
                synchronized(wmLock) {
                    wmRevertJobs[t.id] = revertScope.launch {
                        delay(revertSec * 1000L)
                        runCatching {
                            checkSession()
                            targetAdb.exec(revertScript)
                        }
                    }
                }
                val display = t.inventory.collectDisplayMetrics()
                JSONObject().apply {
                    put("applied", true)
                    put("display", display)
                    put("revertInSec", revertSec)
                }
            }

            "display.confirm" -> {
                cancelRevertJob(resolveTarget(params).id)
                JSONObject().put("confirmed", true)
            }

            "display.reset" -> {
                val t = resolveTarget(params)
                cancelRevertJob(t.id)
                val res = t.adb.exec("wm size reset; wm density reset")
                if (res.exitCode != 0 || res.miuiSecurityBlocked) {
                    throw IllegalArgumentException("Gagal mereset tampilan: ${res.stdout}")
                }
                t.inventory.collectDisplayMetrics()
            }

            "app.extractApk" -> {
                val pkg = params.optString("packageName", "").trim()
                require(pkg.isNotEmpty()) { "packageName wajib diisi" }
                resolveTarget(params).inventory.extractApk(pkg)
            }

            "app.forceStop" -> {
                val pkg = params.optString("packageName", "").trim()
                require(pkg.isNotEmpty()) { "packageName wajib diisi" }
                resolveTarget(params).inventory.forceStopPackage(pkg)
            }

            "app.openDetails" -> {
                val pkg = params.optString("packageName", "").trim()
                require(SafetyGuard.isValidPackageName(pkg)) { "Nama paket tidak valid: $pkg" }
                val t = resolveTarget(params)
                // HP lain: SELALU lewat adb HP itu (jangan buka layar Pengaturan HP ini).
                val launchedLocally = if (t.isRemote) {
                    false
                } else {
                    val intent = Intent(
                        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.parse("package:$pkg"),
                    ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    runCatching { context.startActivity(intent) }.isSuccess
                }
                if (!launchedLocally) {
                    val res = t.adb.exec(
                        "am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:$pkg",
                        timeoutMs = 8_000L,
                        detectMiuiBlock = false,
                    )
                    require(res.exitCode == 0) { "Gagal membuka Info Aplikasi: ${res.stdout}" }
                }
                JSONObject().apply {
                    put("opened", true)
                    put("packageName", pkg)
                }
            }

            "app.inspect" -> {
                val pkg = params.optString("packageName", "").trim()
                require(pkg.isNotEmpty()) { "packageName wajib diisi" }
                resolveTarget(params).inventory.inspectPackage(pkg)
            }

            "app.trimCaches" -> {
                resolveTarget(params).inventory.trimCaches()
            }

            "junk.scan" -> resolveTarget(params).inventory.scanSystemJunk()

            "junk.clean" -> {
                val t = resolveTarget(params)
                val arr = params.optJSONArray("paths") ?: JSONArray()
                val paths = buildList {
                    for (i in 0 until arr.length()) {
                        val s = arr.optString(i, "").trim()
                        if (s.isNotEmpty()) add(s)
                    }
                }
                t.inventory.cleanSystemJunk(paths)
            }

            "privacy.audit" -> resolveTarget(params).inventory.auditPrivacyPermissions()

            "dev.logcat" -> {
                val lines = params.optInt("lines", 100)
                val filter = params.optString("filter", "")
                resolveTarget(params).inventory.collectLogcat(lines, filter)
            }

            "snapshot.list" -> buildSnapshotListJson(resolveTarget(params, requireConnected = false).store)

            "autopilot.get" -> pro().autopilotState()

            "autopilot.saveProfile" -> {
                val c = pro()
                c.saveProfile(params.optJSONObject("profile") ?: throw IllegalArgumentException("Profil wajib diisi"))
            }

            "autopilot.deleteProfile" -> {
                val c = pro()
                c.deleteProfile(params.optString("id", ""))
            }

            "autopilot.saveRule" -> {
                val c = pro()
                c.saveRule(params.optJSONObject("rule") ?: throw IllegalArgumentException("Aturan wajib diisi"))
            }

            "autopilot.deleteRule" -> {
                val c = pro()
                c.deleteRule(params.optString("id", ""))
            }

            "autopilot.setTile" -> {
                val c = pro()
                val slot = params.optInt("slot", -1)
                val profileId = if (params.isNull("profileId")) null else params.optString("profileId").ifBlank { null }
                c.setTile(slot, profileId)
            }

            "autopilot.setConfig" -> {
                val c = pro()
                c.setConfig(
                    autoWirelessDebugging = if (params.has("autoWirelessDebugging") && !params.isNull("autoWirelessDebugging")) {
                        params.optBoolean("autoWirelessDebugging")
                    } else {
                        null
                    },
                    startOnBoot = if (params.has("startOnBoot") && !params.isNull("startOnBoot")) {
                        params.optBoolean("startOnBoot")
                    } else {
                        null
                    },
                )
            }

            "autopilot.runNow" -> {
                val c = pro()
                c.runNow(params.optString("ruleId", ""))
            }

            "system.grantSecureSettings" -> {
                val c = pro()
                c.grantSecureSettings()
            }

            "firewall.status" -> pro().firewallStatus()

            "installer.pickFiles" -> installerOrThrow().pickFiles()

            "installer.list" -> installerOrThrow().list()

            "installer.remove" -> {
                val stageId = params.optString("stageId", "").trim()
                require(stageId.isNotEmpty()) { "stageId kosong" }
                installerOrThrow().remove(stageId)
            }

            "installer.install" -> {
                val c = installerOrThrow()
                val t = resolveTarget(params)
                val arr = params.optJSONArray("stageIds") ?: JSONArray()
                val ids = (0 until arr.length()).map { arr.optString(it, "").trim() }.filter { it.isNotEmpty() }
                c.install(
                    stageIds = ids,
                    grantAll = params.optBoolean("grantAll", false),
                    allowDowngrade = params.optBoolean("allowDowngrade", false),
                    targetAdb = t.adb,
                    remote = t.isRemote,
                    remoteSdkInt = t.remote?.sdkInt,
                    verifySession = t.verifySession,
                )
            }

            "doze.status" -> pro().dozeStatus()

            "doze.appState" -> {
                val c = pro()
                val pkg = params.optString("packageName", "").trim()
                require(SafetyGuard.isValidPackageName(pkg)) { "Nama paket tidak valid: $pkg" }
                c.dozeAppState(pkg)
            }

            "profile.apply" -> {
                val t = resolveTarget(params)
                val profileId = params.optString("profileId", "custom")
                val profileName = params.optString("profileName", "Mode Fokus")
                val opsArray = params.optJSONArray("operations") ?: JSONArray()
                val ops = buildList {
                    for (i in 0 until opsArray.length()) {
                        val parsed = SafetyGuard.parseOperation(opsArray.getJSONObject(i))
                            ?: throw IllegalArgumentException("Operasi ke-$i tidak dikenali")
                        add(parsed)
                    }
                }
                if (proFeatures == null && ops.any { it is ProfileOp.SetNetworkBlocked || it is ProfileOp.SetDozeWhitelist }) {
                    throw IllegalArgumentException("Fitur ini tidak tersedia.")
                }
                if (t.isRemote && ops.any { it is ProfileOp.SetNetworkBlocked || it is ProfileOp.SetDozeWhitelist }) {
                    throw IllegalArgumentException(MSG_LOCAL_ONLY)
                }
                val dynamicProtected = t.inventory.getDynamicProtectedPackages()
                val summary = t.executor.apply(
                    profileId = profileId,
                    profileName = profileName,
                    operations = ops,
                    dynamicProtectedPackages = dynamicProtected,
                    verifySession = t.verifySession,
                ) { current, total, label ->
                    emitEvent(
                        "command.progress",
                        JSONObject().apply {
                            put("current", current)
                            put("total", total)
                            put("label", label)
                        },
                    )
                }
                val activeAfterApply = t.store.getActiveSnapshotId()
                emitEvent(
                    "snapshot.changed",
                    JSONObject().put("snapshotId", activeAfterApply ?: JSONObject.NULL).put("target", t.id),
                )
                JSONObject().apply {
                    put("snapshotId", summary.snapshotId)
                    put("appliedCount", summary.appliedCount)
                    put("failedCount", summary.failedCount)
                    put("miuiSecurityBlocked", summary.miuiSecurityBlocked)
                    put("results", t.executor.toJson(summary.results))
                }
            }

            "profile.rollback" -> {
                val t = resolveTarget(params)
                val sid = if (params.isNull("snapshotId")) null else params.optString("snapshotId").ifBlank { null }
                val summary = t.executor.rollback(sid, verifySession = t.verifySession)
                // Autopilot hanya mengenal snapshot HP ini.
                if (summary.failedCount == 0 && !t.isRemote) proFeatures?.onSnapshotRolledBack(summary.snapshotId)
                val activeAfterRollback = t.store.getActiveSnapshotId()
                emitEvent(
                    "snapshot.changed",
                    JSONObject().put("snapshotId", activeAfterRollback ?: JSONObject.NULL).put("target", t.id),
                )
                JSONObject().apply {
                    put("snapshotId", summary.snapshotId)
                    put("restoredCount", summary.restoredCount)
                    put("failedCount", summary.failedCount)
                    put("results", t.executor.toJson(summary.results))
                }
            }

            else -> throw IllegalArgumentException("Method RPC tidak dikenal: $method")
        }
    }

    private suspend fun dispatchTarget(method: String, params: JSONObject): JSONObject {
        val rt = remoteTargets ?: throw IllegalArgumentException("Fitur ini tidak tersedia.")
        return when (method) {
            "target.list" -> rt.list()

            "target.discover" -> {
                val timeout = if (params.isNull("timeoutMs")) 4000L else params.optLong("timeoutMs", 4000L)
                rt.discover(timeout)
            }

            "target.pair" -> {
                val connectPort = if (params.isNull("connectPort")) null else params.optInt("connectPort", 0).takeIf { it > 0 }
                rt.pair(
                    host = params.optString("host", "").trim(),
                    pairPort = params.optInt("pairPort", -1),
                    code = params.optString("code", ""),
                    connectPort = connectPort,
                )
            }

            "target.connect" -> rt.connect(
                host = params.optString("host", "").trim(),
                port = params.optInt("port", -1),
            )

            "target.reconnect" -> {
                val serial = params.optString("serial", "").trim()
                require(serial.isNotEmpty()) { "serial wajib diisi" }
                rt.reconnect(serial)
            }

            "target.disconnect" -> rt.disconnect()

            "target.forget" -> {
                val serial = params.optString("serial", "").trim()
                require(serial.isNotEmpty()) { "serial wajib diisi" }
                rt.forget(serial)
            }

            else -> throw IllegalArgumentException("Method RPC tidak dikenal: $method")
        }
    }

    /**
     * Status koneksi. [remote] = bundle HP lain: state/host/port/error/trace dari manager HP itu,
     * `device` = identitas HP itu, snapshot aktif dari store HP itu, plus field `target`.
     */
    fun buildStatusJson(remote: RemoteTargetController.Bundle? = null): JSONObject {
        val st = (remote?.adb ?: adb).status.value
        val webSource = getWebSourceInfo()
        val store = remote?.snapshotStore ?: snapshotStore
        val activeSid = store.getActiveSnapshotId()
        val activeSnap = activeSid?.let { runCatching { store.load(it) }.getOrNull() }
        return JSONObject().apply {
            put("state", st.state.toRpcValue())
            if (st.host != null) put("host", st.host)
            if (st.port != null) put("port", st.port)
            if (st.pairingPort != null) put("pairingPort", st.pairingPort)
            put("device", (remote?.inventory ?: inventoryService).collectDeviceIdentity())
            put("appVersion", BuildConfig.VERSION_NAME)
            put("appVersionCode", BuildConfig.VERSION_CODE)
            if (activeSid != null) put("activeSnapshotId", activeSid)
            else put("activeSnapshotId", JSONObject.NULL)
            if (activeSnap != null) {
                put("activeProfileId", activeSnap.profileId)
                put("activeProfileName", activeSnap.profileName)
            } else {
                put("activeProfileId", JSONObject.NULL)
                put("activeProfileName", JSONObject.NULL)
            }
            if (st.lastError != null) put("lastError", st.lastError)
            put("keyFingerprint", (remote?.adb ?: adb).getKeyFingerprint())
            put("debugTrace", JSONArray(st.debugTrace))
            put("miuiSecurityBlocked", st.miuiSecurityBlocked)
            put(
                "canWriteSecureSettings",
                remote == null &&
                    context.checkSelfPermission(Manifest.permission.WRITE_SECURE_SETTINGS) == PackageManager.PERMISSION_GRANTED,
            )
            put("webSource", webSource)
            if (remote != null) {
                put("target", remoteTargets?.activeInfoJson() ?: JSONObject.NULL)
            }
        }
    }

    private fun buildSnapshotListJson(store: SnapshotStore): JSONObject {
        val activeId = store.getActiveSnapshotId()
        val list = store.listAll()
        return JSONObject().apply {
            if (activeId != null) put("activeSnapshotId", activeId)
            else put("activeSnapshotId", JSONObject.NULL)
            put("snapshots", JSONArray().apply {
                for (s in list) {
                    put(JSONObject().apply {
                        put("snapshotId", s.snapshotId)
                        put("profileId", s.profileId)
                        put("profileName", s.profileName)
                        put("createdAt", s.createdAt)
                        put("packageCount", s.packages.size)
                        put("settingCount", s.settings.size)
                        put("appOpCount", s.appOps.size)
                        put("isActive", s.snapshotId == activeId)
                    })
                }
            })
        }
    }
}
