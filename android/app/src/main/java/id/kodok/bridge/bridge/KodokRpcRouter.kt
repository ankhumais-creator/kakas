package id.kodok.bridge.bridge

import android.Manifest
import android.content.ContentValues
import android.content.Context
import android.content.pm.PackageManager
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import android.provider.Settings
import android.util.Log
import id.kodok.bridge.Bahasa
import id.kodok.bridge.BuildConfig
import id.kodok.bridge.KodokApp
import id.kodok.bridge.akses.AksesManager
import id.kodok.bridge.adb.AdbPairingService
import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.installer.InstallerController
import id.kodok.bridge.adb.PairingLogic
import id.kodok.bridge.autopilot.ProFeaturesController
import id.kodok.bridge.safety.ProfileOp
import id.kodok.bridge.safety.SafetyGuard
import id.kodok.bridge.snapshot.ProfileExecutor
import id.kodok.bridge.snapshot.ProfileSnapshot
import id.kodok.bridge.snapshot.SettingSnapshotEntry
import id.kodok.bridge.snapshot.SnapshotStore
import id.kodok.bridge.t
import id.kodok.bridge.terminal.TerminalLogic
import id.kodok.bridge.terminal.TerminalSession
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

class KodokRpcRouter(
    private val context: Context,
    private val scope: CoroutineScope,
    private val adb: KodokAdbManager,
    private val snapshotStore: SnapshotStore,
    private val inventoryService: DeviceInventoryService,
    private val profileExecutor: ProfileExecutor,
    private val proFeatures: ProFeaturesController? = null,
    private val installer: InstallerController? = null,
    private val akses: AksesManager? = null,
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

        private val MSG_LOCAL_ONLY
            get() = t("Fitur ini cuma buat HP ini (bukan HP lain).", "This only works on this phone, not the other one.")
    }

    /** Paling banyak satu sesi terminal aktif, dijaga [terminalLock]. */
    private var terminal: TerminalSession? = null
    private val terminalLock = Any()

    /** Menjaga urutan `terminal.write` (pencatatan settings bikin satu tulisan bisa lebih lama). */
    private val terminalWriteMutex = Mutex()

    init {
        remoteTargets?.onSessionInvalidated = { oldSerial ->
            cancelRevertJob("remote:$oldSerial")
            synchronized(terminalLock) {
                if (terminal?.targetId == "remote:$oldSerial") setTerminal(null)
            }
        }
    }

    /** Ganti sesi aktif; sesi lama ditutup. */
    private fun setTerminal(next: TerminalSession?) {
        synchronized(terminalLock) {
            terminal?.close()
            terminal = next
        }
    }

    /** Sesi aktif yang cocok dengan `sessionId` dan milik sasaran [t]. */
    private fun activeTerminal(params: JSONObject, t: Target): TerminalSession {
        val session = synchronized(terminalLock) { terminal }
        if (session == null || session.id != params.optString("sessionId") || session.targetId != t.id) {
            throw IllegalStateException(TerminalSession.MSG_CLOSED)
        }
        return session
    }

    /** Catat nilai lama `settings put|delete` di [data] supaya bisa dibalikin dari tab Snapshot. */
    private suspend fun recordSettings(t: Target, data: String) {
        val targets = TerminalLogic.settingTargets(data)
        if (targets.isEmpty()) return
        val separator = "@@KKS_SEP@@"
        val values = t.adb.exec(
            targets.joinToString("; ") { (ns, key) -> "settings get $ns $key; echo $separator" },
            detectMiuiBlock = false,
            logCommand = false,
        ).stdout.split(separator)
        val settings = targets.mapIndexed { i, (ns, key) ->
            val raw = values.getOrNull(i)?.trim().orEmpty()
            SettingSnapshotEntry(ns, key, raw.takeUnless { it.isEmpty() || it == "null" })
        }
        val active = t.store.getActiveSnapshotId()?.let { runCatching { t.store.load(it) }.getOrNull() }
        val more = if (targets.size > 1) " +${targets.size - 1}" else ""
        t.store.save(
            ProfileSnapshot(
                snapshotId = ProfileExecutor.newSnapshotId(),
                profileId = "terminal",
                profileName = "Terminal: ${targets.first().second}$more",
                createdAt = System.currentTimeMillis(),
                packages = emptyList(),
                settings = settings,
            ),
            activate = ProfileExecutor.shouldActivateSnapshot("terminal", true, active?.profileId),
        )
        emitEvent(
            "snapshot.changed",
            JSONObject().put("snapshotId", t.store.getActiveSnapshotId() ?: JSONObject.NULL).put("target", t.id),
        )
    }

    /** Simpan teks ke folder Download HP ini (MediaStore, tanpa izin). */
    private fun saveToDownloads(text: String): String {
        val name = "kakas-terminal-${SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date())}.txt"
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, name)
            put(MediaStore.Downloads.MIME_TYPE, "text/plain")
        }
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
            ?: throw IllegalStateException(
                t("Nggak bisa bikin file di Download. Cek sisa penyimpanan.", "Couldn't create a file in Downloads. Check free storage."),
            )
        val written = runCatching {
            resolver.openOutputStream(uri)!!.use { it.write(text.toByteArray(Charsets.UTF_8)) }
        }
        if (written.isFailure) {
            runCatching { resolver.delete(uri, null, null) }
            throw IllegalStateException(
                t("Gagal menyimpan. Cek sisa penyimpanan, lalu coba lagi.", "Couldn't save. Check free storage, then try again."),
            )
        }
        // Nama bisa diubah sistem kalau sudah ada yang sama.
        val saved = resolver.query(uri, arrayOf(MediaStore.Downloads.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
        }
        return "Download/${saved ?: name}"
    }

    private fun aksesOrThrow(): AksesManager =
        akses ?: throw IllegalStateException(t("Akses aplikasi nggak bisa dipakai.", "App access isn't available."))

    private fun installerOrThrow(): InstallerController =
        installer ?: throw IllegalArgumentException(t("Fitur ini nggak bisa dipakai.", "This feature isn't available."))

    private fun pro(): ProFeaturesController =
        proFeatures ?: throw IllegalArgumentException(t("Fitur ini nggak bisa dipakai.", "This feature isn't available."))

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
        val rt = remoteTargets ?: throw IllegalArgumentException(t("Fitur ini nggak bisa dipakai.", "This feature isn't available."))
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
            method.startsWith("akses.") ||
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

            "app.setBahasa" -> {
                Bahasa.simpan(context, params.optString("pilihan"))
                KodokApp.createNotificationChannels(context)
                emitEvent("bahasa.changed", JSONObject().put("bahasa", Bahasa.kode))
                JSONObject().put("bahasa", Bahasa.kode)
            }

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
                require(port in 1..65535) { t("Port pairing nggak valid", "Invalid pairing port") }
                require(code.length == 6) { t("Kode pairing harus 6 digit", "The pairing code must be 6 digits") }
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
                require(port in 1..65535) { t("Port nggak valid", "Invalid port") }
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
                require(pkg.isNotEmpty()) { t("packageName wajib diisi", "packageName is missing") }
                resolveTarget(params).inventory.collectGfxInfo(pkg)
            }

            "diag.live" -> resolveTarget(params).inventory.collectLive()

            "diag.battery" -> resolveTarget(params).inventory.collectBattery()

            "diag.memory" -> resolveTarget(params).inventory.collectMemory()

            "diag.usage" -> resolveTarget(params).inventory.collectUsage()

            "diag.network" -> resolveTarget(params).inventory.collectNetwork()

            "display.get" -> resolveTarget(params).inventory.collectDisplayMetrics()

            "display.applyTemp" -> {
                val t = resolveTarget(params)
                val width = if (params.isNull("width")) null else params.optInt("width", 0).takeIf { it > 0 }
                val height = if (params.isNull("height")) null else params.optInt("height", 0).takeIf { it > 0 }
                val density = if (params.isNull("density")) null else params.optInt("density", 0).takeIf { it > 0 }
                val revertSec = params.optInt("revertSec", 15).coerceIn(5, 60)
                require(width != null || density != null) { t("Isi resolusi atau DPI dulu", "Enter a resolution or DPI first") }
                val cmds = mutableListOf<String>()
                val resetCmds = mutableListOf<String>()
                if (width != null || height != null) {
                    val w = width ?: 0
                    val h = height ?: 0
                    require(SafetyGuard.isValidDisplayDimension(w, h)) { t("Resolusi nggak valid (360..4096)", "Invalid resolution (360..4096)") }
                    cmds.add("wm size ${w}x${h}")
                    resetCmds.add("wm size reset")
                }
                if (density != null) {
                    require(SafetyGuard.isValidDensity(density)) { t("DPI nggak valid (120..720)", "Invalid DPI (120..720)") }
                    cmds.add("wm density $density")
                    resetCmds.add("wm density reset")
                }
                cancelRevertJob(t.id)
                val res = t.adb.exec(cmds.joinToString(" && "))
                if (res.exitCode != 0 || res.miuiSecurityBlocked) {
                    throw IllegalArgumentException(t("Gagal menerapkan wm: ${res.stdout}", "Couldn't apply wm: ${res.stdout}"))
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
                    throw IllegalArgumentException(t("Gagal mereset tampilan: ${res.stdout}", "Couldn't reset the display: ${res.stdout}"))
                }
                t.inventory.collectDisplayMetrics()
            }

            "app.extractApk" -> {
                val pkg = params.optString("packageName", "").trim()
                require(pkg.isNotEmpty()) { t("packageName wajib diisi", "packageName is missing") }
                resolveTarget(params).inventory.extractApk(pkg)
            }

            "app.forceStop" -> {
                val pkg = params.optString("packageName", "").trim()
                require(pkg.isNotEmpty()) { t("packageName wajib diisi", "packageName is missing") }
                resolveTarget(params).inventory.forceStopPackage(pkg)
            }

            "app.openDetails" -> {
                val pkg = params.optString("packageName", "").trim()
                require(SafetyGuard.isValidPackageName(pkg)) { t("Nama paket nggak valid: $pkg", "Invalid package name: $pkg") }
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
                    require(res.exitCode == 0) { t("Gagal membuka Info Aplikasi: ${res.stdout}", "Couldn't open App info: ${res.stdout}") }
                }
                JSONObject().apply {
                    put("opened", true)
                    put("packageName", pkg)
                }
            }

            "app.inspect" -> {
                val pkg = params.optString("packageName", "").trim()
                require(pkg.isNotEmpty()) { t("packageName wajib diisi", "packageName is missing") }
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

            "snapshot.list" -> buildSnapshotListJson(resolveTarget(params, requireConnected = false).store)

            "autopilot.get" -> pro().autopilotState()

            "autopilot.saveProfile" -> {
                val c = pro()
                c.saveProfile(params.optJSONObject("profile") ?: throw IllegalArgumentException(t("Profil wajib diisi", "The profile is missing")))
            }

            "autopilot.deleteProfile" -> {
                val c = pro()
                c.deleteProfile(params.optString("id", ""))
            }

            "autopilot.saveRule" -> {
                val c = pro()
                c.saveRule(params.optJSONObject("rule") ?: throw IllegalArgumentException(t("Aturan wajib diisi", "The rule is missing")))
            }

            "autopilot.deleteRule" -> {
                val c = pro()
                c.deleteRule(params.optString("id", ""))
            }

            "autopilot.saveScript" -> {
                val c = pro()
                c.saveScript(params.optJSONObject("script") ?: throw IllegalArgumentException(t("Skrip wajib diisi", "The script is missing")))
            }

            "autopilot.deleteScript" -> {
                val c = pro()
                c.deleteScript(params.optString("id", ""))
            }

            "autopilot.setTile" -> {
                val c = pro()
                val slot = params.optInt("slot", -1)
                val profileId = if (params.isNull("profileId")) null else params.optString("profileId").ifBlank { null }
                val scriptId = if (params.isNull("scriptId")) null else params.optString("scriptId").ifBlank { null }
                c.setTile(slot, profileId, scriptId)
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
                require(stageId.isNotEmpty()) { t("stageId kosong", "stageId is empty") }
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
                require(SafetyGuard.isValidPackageName(pkg)) { t("Nama paket nggak valid: $pkg", "Invalid package name: $pkg") }
                c.dozeAppState(pkg)
            }

            "profile.apply" -> {
                val t = resolveTarget(params)
                val profileId = params.optString("profileId", "custom")
                val profileName = params.optString("profileName", t("Mode Fokus", "Focus mode"))
                val opsArray = params.optJSONArray("operations") ?: JSONArray()
                val ops = buildList {
                    for (i in 0 until opsArray.length()) {
                        val parsed = SafetyGuard.parseOperation(opsArray.getJSONObject(i))
                            ?: throw IllegalArgumentException(t("Operasi ke-$i nggak dikenali", "Unknown operation #$i"))
                        add(parsed)
                    }
                }
                if (proFeatures == null && ops.any { it is ProfileOp.SetNetworkBlocked || it is ProfileOp.SetDozeWhitelist }) {
                    throw IllegalArgumentException(t("Fitur ini nggak bisa dipakai.", "This feature isn't available."))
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

            "akses.status" -> aksesOrThrow().status()

            "akses.setEnabled" -> aksesOrThrow().setEnabled(params.optBoolean("enabled", false))

            "akses.setAllowed" -> aksesOrThrow().setAllowed(params.optInt("uid", -1), params.optBoolean("allowed", false))

            "akses.revokeAll" -> aksesOrThrow().revokeAll()

            "akses.enableUsbDebugging" -> aksesOrThrow().enableUsbDebugging()

            "terminal.open" -> {
                val t = resolveTarget(params)
                setTerminal(null)
                t.verifySession()
                val sessionId = UUID.randomUUID().toString()
                val session = TerminalSession(
                    id = sessionId,
                    targetId = t.id,
                    stream = t.adb.openShell(),
                    scope = scope,
                    onOutput = { data ->
                        emitEvent("terminal.output", JSONObject().put("sessionId", sessionId).put("data", data))
                    },
                    onExit = {
                        synchronized(terminalLock) { if (terminal?.id == sessionId) setTerminal(null) }
                        emitEvent("terminal.exit", JSONObject().put("sessionId", sessionId))
                    },
                )
                setTerminal(session)
                session.write(TerminalLogic.initLine(params.optInt("cols", 80)))
                JSONObject().put("sessionId", sessionId)
            }

            // Perintah diteruskan apa adanya: tidak ada pemblokiran/penyaringan (terminal untuk yang paham ADB).
            "terminal.write" -> {
                val t = resolveTarget(params)
                val data = params.optString("data", "")
                terminalWriteMutex.withLock {
                    val session = activeTerminal(params, t)
                    // Gagal mencatat tidak boleh menghalangi perintah.
                    runCatching { recordSettings(t, data) }
                    t.verifySession()
                    session.write(data)
                }
                JSONObject().put("written", true)
            }

            "terminal.complete" -> {
                val t = resolveTarget(params)
                activeTerminal(params, t)
                t.verifySession()
                val word = params.optString("word", "")
                val command = params.optBoolean("command", false)
                // Gagal = tanpa calon. Pesan galatnya bisa memuat ketikan, jadi tidak diteruskan ke Logcat.
                val output = runCatching {
                    t.adb.exec(
                        TerminalLogic.completionScript(word, params.optString("cwd", "/"), command),
                        timeoutMs = 5_000L,
                        detectMiuiBlock = false,
                        logCommand = false,
                    ).stdout
                }.getOrDefault("")
                JSONObject().put("candidates", JSONArray(TerminalLogic.completionCandidates(output, word, command)))
            }

            // Selalu ke HP ini, juga saat mengatur HP lain.
            "terminal.saveOutput" -> JSONObject().put("path", saveToDownloads(params.optString("text", "")))

            "terminal.interrupt" -> {
                val t = resolveTarget(params)
                val session = activeTerminal(params, t)
                t.verifySession()
                session.write("\u0003")
                JSONObject().put("interrupted", true)
            }

            "terminal.close" -> {
                // Tanpa resolveTarget: menutup sesi harus bisa walau HP lain sudah putus.
                synchronized(terminalLock) {
                    if (terminal?.id == params.optString("sessionId")) setTerminal(null)
                }
                JSONObject().put("closed", true)
            }

            else -> throw IllegalArgumentException(t("Method RPC nggak dikenal: $method", "Unknown RPC method: $method"))
        }
    }

    private suspend fun dispatchTarget(method: String, params: JSONObject): JSONObject {
        val rt = remoteTargets ?: throw IllegalArgumentException(t("Fitur ini nggak bisa dipakai.", "This feature isn't available."))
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
                require(serial.isNotEmpty()) { t("serial wajib diisi", "serial is missing") }
                rt.reconnect(serial)
            }

            "target.disconnect" -> rt.disconnect()

            "target.forget" -> {
                val serial = params.optString("serial", "").trim()
                require(serial.isNotEmpty()) { t("serial wajib diisi", "serial is missing") }
                rt.forget(serial)
            }

            else -> throw IllegalArgumentException(t("Method RPC nggak dikenal: $method", "Unknown RPC method: $method"))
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
