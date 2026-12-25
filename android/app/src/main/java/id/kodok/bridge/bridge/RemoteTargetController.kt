package id.kodok.bridge.bridge

import android.content.Context
import id.kodok.bridge.adb.AdbLanScanner
import id.kodok.bridge.adb.AdbState
import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.adb.PairingLogic
import id.kodok.bridge.doze.DozeManager
import id.kodok.bridge.firewall.FirewallManager
import id.kodok.bridge.snapshot.ProfileExecutor
import id.kodok.bridge.snapshot.SnapshotStore
import id.kodok.bridge.t
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

/** HP lain yang pernah dipasangkan (disimpan di SharedPreferences). */
data class KnownTarget(
    val serial: String,
    val brand: String,
    val model: String,
    val lastHost: String,
    val lastPort: Int,
    val lastConnectedAt: Long,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("serial", serial)
        put("brand", brand)
        put("model", model)
        put("lastHost", lastHost)
        put("lastPort", lastPort)
        put("lastConnectedAt", lastConnectedAt)
    }

    companion object {
        fun fromJson(o: JSONObject): KnownTarget? {
            val serial = o.optString("serial", "")
            if (serial.isBlank()) return null
            return KnownTarget(
                serial = serial,
                brand = o.optString("brand", ""),
                model = o.optString("model", ""),
                lastHost = o.optString("lastHost", ""),
                lastPort = o.optInt("lastPort", 0),
                lastConnectedAt = o.optLong("lastConnectedAt", 0L),
            )
        }
    }
}

/**
 * Mode HP Lain: mengendalikan SATU HP lain lewat Wi-Fi dengan instance [KodokAdbManager]
 * TERPISAH. Koneksi HP sendiri (singleton lokal) tidak pernah disentuh di sini.
 */
class RemoteTargetController(
    context: Context,
    scope: CoroutineScope,
    private val emitEvent: (event: String, params: JSONObject) -> Unit,
) {
    /** Semua yang dibutuhkan router untuk melayani RPC ke satu HP lain. */
    class Bundle(
        val serial: String,
        val adb: KodokAdbManager,
        val snapshotStore: SnapshotStore,
        val inventory: DeviceInventoryService,
        val profileExecutor: ProfileExecutor,
        private val sdkProvider: () -> Int?,
    ) {
        val targetId: String get() = "remote:$serial"
        val sdkInt: Int? get() = sdkProvider()
    }

    private class Identity(
        val serial: String,
        val brand: String,
        val model: String,
        val manufacturer: String,
        val release: String,
        val sdkInt: Int,
        val isMiuiOrHyperOs: Boolean,
        val miuiVersionName: String,
        val securityAdbInput: String,
        val isSelf: Boolean,
    ) {
        /** Bentuk sama dengan `DeviceInventoryService.collectDeviceIdentity()` lokal. */
        fun toIdentityJson(): JSONObject = JSONObject().apply {
            put("brand", brand)
            put("model", model)
            put("manufacturer", manufacturer)
            put("release", release)
            put("sdkInt", sdkInt)
            put("isMiuiOrHyperOs", isMiuiOrHyperOs)
            put("miuiVersionName", miuiVersionName)
            put("securityAdbInput", securityAdbInput)
        }
    }

    private val appContext = context.applicationContext
    private val remoteAdb = KodokAdbManager.createRemote(appContext)
    private val prefs = appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val opMutex = Mutex()
    private val bundles = ConcurrentHashMap<String, Bundle>()
    private val sessionEpoch = AtomicLong(0L)

    @Volatile
    private var active: Identity? = null

    /** Dipanggil saat sesi HP lain dilepas/diganti supaya timer revert dll bisa langsung dibatalkan. */
    @Volatile
    var onSessionInvalidated: ((oldSerial: String) -> Unit)? = null

    init {
        scope.launch {
            var lastConnected = false
            remoteAdb.status.collect { st ->
                val nowConnected = st.state == AdbState.CONNECTED
                val act = active
                if (nowConnected != lastConnected) {
                    lastConnected = nowConnected
                    if (act != null) {
                        if (nowConnected) touchKnown(act, st.host, st.port)
                        emitEvent("target.stateChanged", infoJson(act))
                    }
                }
            }
        }
    }

    // --- RPC ---

    /** Info HP lain aktif (RemoteTargetInfo) atau null bila belum ada. */
    fun activeInfoJson(): JSONObject? = active?.let { infoJson(it) }

    fun list(): JSONObject = JSONObject().apply {
        val act = active
        put("active", if (act != null) infoJson(act) else JSONObject.NULL)
        put("known", JSONArray().apply { loadKnown().forEach { put(it.toJson()) } })
    }

    suspend fun discover(timeoutMs: Long): JSONObject {
        val services = AdbLanScanner.scan(appContext, timeoutMs.coerceIn(500L, 10_000L))
        return JSONObject().put(
            "services",
            JSONArray().apply {
                for (s in services) {
                    put(JSONObject().apply {
                        put("name", s.name)
                        put("kind", s.kind)
                        put("host", s.host)
                        put("port", s.port)
                        put("isSelf", s.isSelf)
                    })
                }
            },
        )
    }

    suspend fun pair(host: String, pairPort: Int, code: String, connectPort: Int?): JSONObject = opMutex.withLock {
        val h = requireRemoteHost(host)
        require(pairPort in 1..65535) { t("Port pairing nggak valid", "Invalid pairing port") }
        val cleanCode = PairingLogic.sanitizePairingCode(code)
        require(cleanCode.length == 6) { t("Kode pairing harus 6 digit", "The pairing code must be 6 digits") }
        if (connectPort != null) require(connectPort in 1..65535) { t("Port koneksi nggak valid", "Invalid connection port") }

        dropActive()
        remoteAdb.pairDevice(h, pairPort, cleanCode).getOrThrow()

        val port = connectPort ?: AdbLanScanner.findConnectService(appContext, 6_000L) {
            PairingLogic.normalizeIp(it.host) == h
        }?.port

        JSONObject().apply {
            put("paired", true)
            if (port == null) {
                put("target", JSONObject.NULL)
                put("needConnectPort", true)
            } else {
                remoteAdb.connectManual(h, port).onFailure { e ->
                    throw IllegalStateException(
                        t(
                            "Pairing berhasil, tapi gagal tersambung ke $h:$port (${e.message}). " +
                                "Pakai \"Sambung langsung\" dengan port koneksi dari layar Debugging nirkabel.",
                            "Paired, but couldn't connect to $h:$port (${e.message}). " +
                                "Use \"Connect directly\" with the connection port from the Wireless debugging screen.",
                        ),
                    )
                }
                put("target", identifyAndActivate(h, port, expectedSerial = null))
                put("needConnectPort", false)
            }
        }
    }

    suspend fun connect(host: String, port: Int): JSONObject = opMutex.withLock {
        val h = requireRemoteHost(host)
        require(port in 1..65535) { t("Port koneksi nggak valid", "Invalid connection port") }
        dropActive()
        remoteAdb.connectManual(h, port).getOrThrow()
        JSONObject().put("target", identifyAndActivate(h, port, expectedSerial = null))
    }

    suspend fun reconnect(serial: String): JSONObject = opMutex.withLock {
        val known = loadKnown().firstOrNull { it.serial == serial }
            ?: throw IllegalArgumentException(
                t("HP ini belum pernah dipasangkan. Pasangkan dulu dari tab Koneksi.", "This phone hasn't been paired yet. Pair it from the Connection tab first."),
            )
        val act = active
        if (act != null && act.serial == serial && remoteAdb.isConnected) {
            return@withLock JSONObject().put("target", infoJson(act))
        }
        dropActive()
        remoteAdb.disconnectRemote()
        remoteAdb.remoteEndpoint = known.lastHost to known.lastPort
        remoteAdb.remoteSerial = serial
        val (host, port) = remoteAdb.reconnectRemote(6_000L).getOrThrow()
        JSONObject().put("target", identifyAndActivate(host, port, expectedSerial = serial))
    }

    suspend fun disconnect(): JSONObject = opMutex.withLock {
        doDisconnect()
        JSONObject().put("disconnected", true)
    }

    /** Hapus dari daftar dikenal (putuskan bila sedang aktif). Snapshot HP itu TIDAK dihapus. */
    suspend fun forget(serial: String): JSONObject = opMutex.withLock {
        if (active?.serial == serial) doDisconnect()
        saveKnown(loadKnown().filter { it.serial != serial })
        list()
    }

    /**
     * Bundle untuk [targetId] (`remote:<serial>`). Menolak bila HP itu bukan HP lain yang aktif atau
     * (bila [requireConnected]) sedang tidak tersambung (Prinsip keamanan #3). [requireConnected] = false
     * hanya untuk pembacaan yang tidak menyentuh HP itu (status, daftar snapshot).
     */
    fun bundleFor(targetId: String, requireConnected: Boolean = true): Bundle {
        val serial = parseTargetId(targetId)
            ?: throw IllegalArgumentException(t("Target nggak valid: $targetId", "Invalid target: $targetId"))
        val act = active
        if (act == null || act.serial != serial || (requireConnected && !remoteAdb.isConnected)) {
            throw IllegalStateException(MSG_TARGET_LOST)
        }
        return bundles.getOrPut(serial) { createBundle(serial) }
    }

    /** Epoch sesi HP aktif saat ini, atau null bila [serial] tidak aktif/terputus. */
    fun currentSessionEpoch(serial: String): Long? =
        if (active?.serial == serial && remoteAdb.isConnected) sessionEpoch.get() else null

    /** True bila target [serial] masih aktif, terhubung, dan berada di [epoch] yang sama. */
    fun isSessionValid(serial: String, epoch: Long): Boolean =
        active?.serial == serial && sessionEpoch.get() == epoch && remoteAdb.isConnected

    /** Menolak eksekusi lanjutan bila target sudah putus atau diganti di tengah proses. */
    fun assertSessionValid(serial: String, epoch: Long) {
        if (!isSessionValid(serial, epoch)) {
            throw IllegalStateException(MSG_TARGET_LOST)
        }
    }

    // --- Internal ---

    private suspend fun doDisconnect() {
        remoteAdb.disconnectRemote()
        dropActive()
    }

    /**
     * Lepas HP aktif sebelum menyambung HP lain, supaya status sambungan baru tidak pernah
     * dicatat/disiarkan atas nama HP lama.
     */
    private fun dropActive() {
        val prev = active
        active = null
        sessionEpoch.incrementAndGet()
        if (prev != null) {
            emitEvent("target.stateChanged", JSONObject().put("state", "disconnected"))
            runCatching { onSessionInvalidated?.invoke(prev.serial) }
        }
    }

    private fun requireRemoteHost(host: String): String {
        val h = PairingLogic.buildRemoteHostCandidates(host).firstOrNull()
            ?: throw IllegalArgumentException(t("Alamat IP HP lain nggak valid.", "Invalid IP address for the other phone."))
        if (isSelfHost(h, AdbLanScanner.localInterfaceIps())) {
            throw IllegalArgumentException(MSG_SELF_HOST_BLOCKED)
        }
        return h
    }

    private fun createBundle(serial: String): Bundle {
        val safe = sanitizeSerial(serial)
        val store = SnapshotStore(appContext, "snapshots-remote/$safe", "kodok_snapshots_remote_$safe")
        val inventory = DeviceInventoryService(
            appContext,
            remoteAdb,
            remoteIdentity = { active?.takeIf { it.serial == serial }?.toIdentityJson() },
        )
        val sdkProvider: () -> Int = { active?.takeIf { it.serial == serial }?.sdkInt ?: 0 }
        val executor = ProfileExecutor(
            adb = remoteAdb,
            store = store,
            firewall = FirewallManager(remoteAdb, sdkProvider),
            doze = DozeManager(remoteAdb),
            autopilotStore = null,
        )
        return Bundle(serial, remoteAdb, store, inventory, executor) { active?.takeIf { it.serial == serial }?.sdkInt }
    }

    /** Baca identitas HP lain lewat shell-nya, jadikan aktif, simpan ke daftar dikenal. */
    private suspend fun identifyAndActivate(host: String, port: Int, expectedSerial: String?): JSONObject {
        val id = try {
            identify(host)
        } catch (e: Exception) {
            runCatching { remoteAdb.disconnectRemote() }
            throw e
        }
        if (id.isSelf) {
            runCatching { remoteAdb.disconnectRemote() }
            throw IllegalStateException(MSG_SELF_HOST_BLOCKED)
        }
        if (expectedSerial != null && id.serial != expectedSerial) {
            remoteAdb.disconnectRemote()
            throw IllegalStateException(
                t("HP yang tersambung berbeda dari HP yang dipilih.", "The connected phone isn't the one you picked."),
            )
        }
        remoteAdb.remoteSerial = id.serial
        remoteAdb.remoteEndpoint = host to port
        active = id
        sessionEpoch.incrementAndGet()
        saveKnown(
            upsertKnown(
                loadKnown(),
                KnownTarget(id.serial, id.brand, id.model, host, port, System.currentTimeMillis()),
            ),
        )
        val info = infoJson(id)
        emitEvent("target.stateChanged", info)
        return info
    }

    private suspend fun identify(host: String): Identity {
        val keys = listOf(
            "serial" to "ro.serialno",
            "brand" to "ro.product.brand",
            "model" to "ro.product.model",
            "manufacturer" to "ro.product.manufacturer",
            "release" to "ro.build.version.release",
            "sdk" to "ro.build.version.sdk",
            "miui" to "ro.miui.ui.version.name",
            "adbinput" to "persist.security.adbinput",
        )
        val cmd = keys.joinToString("; ") { (k, prop) -> "echo \"$k=\$(getprop $prop)\"" }
        val props = parseKeyValueLines(
            remoteAdb.exec(cmd, timeoutMs = 10_000L, detectMiuiBlock = false).stdout,
        )

        val brand = props["brand"].orEmpty().ifBlank { "Unknown" }
        val model = props["model"].orEmpty().ifBlank { "Unknown" }
        val miuiVer = props["miui"].orEmpty()
        var serial = sanitizeSerial(props["serial"].orEmpty())
        if (serial.isEmpty() || serial.equals("unknown", ignoreCase = true)) {
            val androidId = remoteAdb.exec(
                "settings get secure android_id",
                timeoutMs = 8_000L,
                detectMiuiBlock = false,
            ).stdout.trim()
            serial = deriveFallbackSerial(model, androidId)
        }

        return Identity(
            serial = serial,
            brand = brand,
            model = model,
            manufacturer = props["manufacturer"].orEmpty().ifBlank { "Unknown" },
            release = props["release"].orEmpty().ifBlank { "11+" },
            sdkInt = props["sdk"]?.trim()?.toIntOrNull() ?: 0,
            isMiuiOrHyperOs = miuiVer.isNotEmpty() ||
                brand.equals("xiaomi", ignoreCase = true) ||
                brand.equals("poco", ignoreCase = true) ||
                brand.equals("redmi", ignoreCase = true),
            miuiVersionName = miuiVer,
            securityAdbInput = props["adbinput"].orEmpty(),
            isSelf = isSelfHost(host, AdbLanScanner.localInterfaceIps()),
        )
    }

    private fun infoJson(id: Identity): JSONObject {
        val st = remoteAdb.status.value
        val connected = st.state == AdbState.CONNECTED && remoteAdb.isConnected
        val endpoint = remoteAdb.remoteEndpoint
        val host = if (connected) st.host ?: endpoint?.first else endpoint?.first ?: st.host
        val port = if (connected) st.port ?: endpoint?.second else endpoint?.second ?: st.port
        return JSONObject().apply {
            put("id", "remote:${id.serial}")
            put("serial", id.serial)
            put("brand", id.brand)
            put("model", id.model)
            put("manufacturer", id.manufacturer)
            put("release", id.release)
            put("sdkInt", id.sdkInt)
            put("isMiuiOrHyperOs", id.isMiuiOrHyperOs)
            put("host", host ?: "")
            put("port", port ?: 0)
            put("state", if (connected) "connected" else "disconnected")
            put("isSelf", id.isSelf)
            if (!connected && st.lastError != null) put("lastError", st.lastError)
        }
    }

    // --- Daftar HP dikenal ---

    private fun loadKnown(): List<KnownTarget> {
        val raw = prefs.getString(KEY_KNOWN, null) ?: return emptyList()
        return runCatching {
            val arr = JSONArray(raw)
            (0 until arr.length()).mapNotNull { KnownTarget.fromJson(arr.getJSONObject(it)) }
        }.getOrDefault(emptyList()).sortedByDescending { it.lastConnectedAt }
    }

    private fun saveKnown(list: List<KnownTarget>) {
        val arr = JSONArray()
        list.take(MAX_KNOWN).forEach { arr.put(it.toJson()) }
        prefs.edit().putString(KEY_KNOWN, arr.toString()).apply()
    }

    /** Perbarui IP/port terakhir HP aktif setelah sambung ulang otomatis. */
    private fun touchKnown(id: Identity, host: String?, port: Int?) {
        if (host.isNullOrBlank() || port == null || port <= 0) return
        saveKnown(
            upsertKnown(
                loadKnown(),
                KnownTarget(id.serial, id.brand, id.model, host, port, System.currentTimeMillis()),
            ),
        )
    }

    companion object {
        val MSG_TARGET_LOST
            get() = t(
                "HP lain terputus atau berbeda. Sambungkan ulang dari tab Koneksi.",
                "The other phone disconnected or changed. Reconnect from the Connection tab.",
            )
        val MSG_SELF_HOST_BLOCKED
            get() = t(
                "Alamat IP ini milik HP sendiri. Pakai tab Koneksi biasa buat ngatur HP ini.",
                "That IP address belongs to this phone. Use the regular Connection tab to manage this phone.",
            )
        private const val PREFS_NAME = "kodok_remote_targets"
        private const val KEY_KNOWN = "known"
        private const val MAX_KNOWN = 20
        private val SERIAL_REGEX = Regex("^[A-Za-z0-9_-]{1,64}$")

        /** `remote:<serial>` -> serial; null bila bukan target HP lain yang valid (mis. `local`). */
        fun parseTargetId(id: String?): String? {
            val raw = id?.trim() ?: return null
            if (!raw.startsWith("remote:")) return null
            return raw.removePrefix("remote:").takeIf { SERIAL_REGEX.matches(it) }
        }

        /** Hanya [A-Za-z0-9_-], maksimal 64 karakter (aman untuk nama file/prefs). */
        fun sanitizeSerial(raw: String): String =
            raw.filter { it.isLetterOrDigit() && it.code < 128 || it == '_' || it == '-' }.take(64)

        /** Serial cadangan (HP tanpa serial): 16 hex pertama SHA-256(model + android_id). */
        fun deriveFallbackSerial(model: String, androidId: String): String {
            val digest = MessageDigest.getInstance("SHA-256").digest((model + androidId).toByteArray(Charsets.UTF_8))
            return digest.joinToString("") { "%02x".format(it) }.take(16)
        }

        /** True bila [host] adalah loopback atau salah satu IP interface HP ini. */
        fun isSelfHost(host: String, localIps: Set<String>): Boolean {
            if (PairingLogic.isLoopbackLike(host)) return true
            val h = PairingLogic.normalizeIp(host) ?: return false
            return localIps.mapNotNull(PairingLogic::normalizeIp).contains(h)
        }

        /** Baris `kunci=nilai` -> peta (nilai boleh kosong). */
        fun parseKeyValueLines(raw: String): Map<String, String> {
            val out = LinkedHashMap<String, String>()
            for (line in raw.lineSequence()) {
                val eq = line.indexOf('=')
                if (eq <= 0) continue
                out[line.substring(0, eq).trim()] = line.substring(eq + 1).trim()
            }
            return out
        }

        /** Ganti/tambah entri per serial, urut terbaru dulu, maksimal [max]. */
        fun upsertKnown(list: List<KnownTarget>, entry: KnownTarget, max: Int = MAX_KNOWN): List<KnownTarget> =
            (list.filter { it.serial != entry.serial } + entry)
                .sortedByDescending { it.lastConnectedAt }
                .take(max)
    }
}
