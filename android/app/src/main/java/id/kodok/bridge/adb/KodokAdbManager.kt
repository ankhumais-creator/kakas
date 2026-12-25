package id.kodok.bridge.adb

import android.content.Context
import android.net.wifi.WifiManager
import android.os.Build
import android.util.Log
import id.kodok.bridge.diag.DumpsysParser
import id.kodok.bridge.t
import io.github.muntashirakon.adb.AbsAdbConnectionManager
import io.github.muntashirakon.adb.AdbAuthenticationFailedException
import io.github.muntashirakon.adb.AdbPairingRequiredException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.nio.charset.StandardCharsets
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.cert.Certificate
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.ThreadFactory
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference

enum class AdbState {
    DISCONNECTED,
    DISCOVERING,
    PAIRING,
    CONNECTED;

    fun toRpcValue(): String = name.lowercase()
}

data class AdbConnectionStatus(
    val state: AdbState = AdbState.DISCONNECTED,
    val host: String? = null,
    val port: Int? = null,
    val pairingPort: Int? = null,
    val lastError: String? = null,
    val miuiSecurityBlocked: Boolean = false,
    val debugTrace: List<String> = emptyList(),
)

data class ShellResult(
    val exitCode: Int,
    val stdout: String,
    val durationMs: Long,
    val miuiSecurityBlocked: Boolean,
)

class KodokAdbManager private constructor(
    context: Context,
    /** True untuk instance HP lain (Mode HP Lain): tidak pernah auto-connect ke loopback/HP sendiri. */
    val isRemote: Boolean = false,
) : AbsAdbConnectionManager() {

    private val appContext = context.applicationContext
    private val keyManager = AdbKeyManager(appContext)
    private val connectionMutex = Mutex()
    private val traceLock = Any()
    private val traceLines = ArrayDeque<String>(MAX_TRACE_LINES)
    private val timeFormat = SimpleDateFormat("HH:mm:ss", Locale.US)

    private val _status = MutableStateFlow(AdbConnectionStatus())
    val status: StateFlow<AdbConnectionStatus> = _status.asStateFlow()

    /** Alamat HP lain terakhir yang tersambung (hanya instance remote). */
    @Volatile
    var remoteEndpoint: Pair<String, Int>? = null

    /** Serial HP lain (untuk mencari ulang lewat mDNS bila IP/port berubah). Hanya instance remote. */
    @Volatile
    var remoteSerial: String? = null

    init {
        setApi(Build.VERSION.SDK_INT)
        setTimeout(4, TimeUnit.SECONDS)
        setThrowOnUnauthorised(true)
    }

    override fun getPrivateKey(): PrivateKey = keyManager.ensureKeys().first

    override fun getCertificate(): Certificate = keyManager.ensureKeys().second

    override fun getDeviceName(): String = "Kakas-${keyManager.shortFingerprint()}"

    fun getKeyFingerprint(): String = keyManager.shortFingerprint()

    private fun trace(msg: String) {
        val stamp = synchronized(traceLock) { timeFormat.format(Date()) }
        val entry = "[$stamp] $msg"
        synchronized(traceLock) {
            if (traceLines.size >= MAX_TRACE_LINES) {
                traceLines.removeFirst()
            }
            traceLines.addLast(entry)
        }
        Log.d("KodokAdb", entry)
    }

    private fun snapshotTrace(): List<String> = synchronized(traceLock) { traceLines.toList() }

    private fun isAuthOrPairingError(t: Throwable): Boolean {
        if (t is AdbPairingRequiredException || t is AdbAuthenticationFailedException) return true
        val cause = t.cause
        if (cause is AdbPairingRequiredException || cause is AdbAuthenticationFailedException) return true
        val msg = t.message.orEmpty()
        return msg.contains("pairing is required", ignoreCase = true) ||
            msg.contains("authentication failed", ignoreCase = true)
    }

    fun updatePairingState(
        state: AdbState,
        pairingPort: Int? = null,
        error: String? = null,
        clearPairingPort: Boolean = false,
    ) {
        val current = _status.value
        if (current.state == AdbState.CONNECTED && isConnected) return
        val nextPairingPort = if (clearPairingPort) null else (pairingPort ?: current.pairingPort)
        if (state == AdbState.PAIRING && pairingPort != null) {
            trace("mDNS pairing port: $pairingPort")
        } else if (clearPairingPort) {
            trace(t("Port pairing mDNS ditutup", "mDNS pairing port closed"))
        }
        _status.value = current.copy(
            state = state,
            pairingPort = nextPairingPort,
            lastError = error,
            debugTrace = snapshotTrace(),
        )
    }

    fun markMiuiSecurityBlocked() {
        _status.value = _status.value.copy(
            miuiSecurityBlocked = true,
            debugTrace = snapshotTrace(),
        )
    }

    suspend fun pairDevice(
        host: String,
        port: Int,
        code: String,
        preferLoopbackFirst: Boolean = false,
    ): Result<Unit> = withContext(Dispatchers.IO) {
        val cleanCode = PairingLogic.sanitizePairingCode(code)
        if (port !in 1..65535) {
            return@withContext Result.failure(IllegalArgumentException(t("Port pairing nggak valid ($port).", "Invalid pairing port ($port).")))
        }
        if (cleanCode.length != 6) {
            return@withContext Result.failure(IllegalArgumentException(t("Kode pairing harus tepat 6 angka.", "The pairing code must be exactly 6 digits.")))
        }

        connectionMutex.withLock {
            runCatching {
                _status.value = _status.value.copy(
                    state = AdbState.PAIRING,
                    pairingPort = port,
                    lastError = null,
                    debugTrace = snapshotTrace(),
                )
                runCatching { disconnect() }

                val candidates = if (isRemote) {
                    PairingLogic.buildRemoteHostCandidates(host)
                } else {
                    PairingLogic.buildHostCandidates(host, preferLoopbackFirst)
                }
                if (candidates.isEmpty()) {
                    error(t("Alamat IP HP lain nggak valid.", "Invalid IP address for the other phone."))
                }
                var lastFailure: Throwable? = null
                for (candidate in candidates) {
                    trace("pair -> $candidate:$port")
                    val attempt = runCatching {
                        withTimeout(6500L) {
                            pair(candidate, port, cleanCode)
                        }
                    }
                    if (attempt.getOrNull() == true) {
                        trace("pair OK ($candidate:$port)")
                        _status.value = _status.value.copy(debugTrace = snapshotTrace())
                        return@runCatching
                    }
                    val err = attempt.exceptionOrNull()
                    if (err != null) {
                        lastFailure = err
                        trace("pair FAIL $candidate:$port: ${err.javaClass.simpleName}: ${err.message}")
                    } else {
                        trace("pair REJECTED $candidate:$port")
                    }
                }

                val triedText = candidates.joinToString(", ")
                val detail = lastFailure?.message?.let { " ($it)" } ?: ""
                error(
                    t(
                        "Pairing ditolak adbd di $triedText port $port$detail. " +
                            "Jangan tutup pop-up 'Sambungkan perangkat dengan kode penyambungan'. Android ganti port dan kode tiap pop-up ditutup.",
                        "adbd rejected pairing at $triedText on port $port$detail. " +
                            "Keep the 'Pair device with pairing code' pop-up open. Android changes the port and code each time it closes.",
                    ),
                )
            }.onFailure { err ->
                _status.value = _status.value.copy(
                    state = AdbState.DISCONNECTED,
                    lastError = err.message ?: t("Gagal pairing", "Pairing failed"),
                    debugTrace = snapshotTrace(),
                )
            }
        }
    }

    suspend fun connectManual(host: String, port: Int): Result<Unit> =
        withContext(Dispatchers.IO) {
            connectionMutex.withLock {
                runCatching {
                    runCatching { disconnect() }
                    trace("connectManual -> $host:$port")
                    val ok = withTimeout(6500L) {
                        connect(host, port)
                    }
                    if (!ok || !isConnected) {
                        error(t("Gagal tersambung ke $host:$port", "Couldn't connect to $host:$port"))
                    }
                    trace("connected $host:$port")
                    if (isRemote) remoteEndpoint = host to port
                    _status.value = AdbConnectionStatus(
                        state = AdbState.CONNECTED,
                        host = host,
                        port = port,
                        debugTrace = snapshotTrace(),
                    )
                }.recoverCatching { err ->
                    trace("connectManual fail: ${err.javaClass.simpleName}: ${err.message}")
                    if (isAuthOrPairingError(err)) {
                        error(
                            t(
                                "Kunci RSA Kakas (${getKeyFingerprint()}) ditolak adbd. " +
                                    "Hapus Kakas atau Kodok yang lama di Proses debug nirkabel (Wireless debugging) → Perangkat disambungkan, lalu pairing ulang.",
                                "adbd rejected the Kakas RSA key (${getKeyFingerprint()}). " +
                                    "Remove the old entry (Kakas or Kodok) under Wireless debugging → Paired devices, then pair again.",
                            ),
                        )
                    }
                    throw err
                }.onFailure { err ->
                    _status.value = AdbConnectionStatus(
                        state = AdbState.DISCONNECTED,
                        lastError = err.message ?: t("Koneksi gagal", "Connection failed"),
                        debugTrace = snapshotTrace(),
                    )
                }
            }
        }

    suspend fun autoConnectLocal(
        timeoutMs: Long = 6000L,
        skipIfBusy: Boolean = false,
    ): Result<Pair<String, Int>> = withContext(Dispatchers.IO) {
        if (isRemote) {
            return@withContext Result.failure(
                IllegalStateException(t("Instance HP lain nggak pakai auto-connect lokal", "The other-phone instance doesn't use local auto-connect")),
            )
        }
        if (skipIfBusy && connectionMutex.isLocked) {
            trace(t("autoConnect dilewati (operasi ADB lain aktif)", "autoConnect skipped (another ADB operation is running)"))
            return@withContext Result.failure(
                IllegalStateException(
                    t("Auto-connect dilewati karena operasi ADB lain lagi berjalan", "Auto-connect skipped because another ADB operation is running"),
                ),
            )
        }

        connectionMutex.withLock {
            runCatching {
                if (isConnected) {
                    val h = hostAddress ?: PairingLogic.LOOPBACK_HOST
                    val p = _status.value.port ?: 0
                    _status.value = AdbConnectionStatus(
                        state = AdbState.CONNECTED,
                        host = h,
                        port = p.takeIf { it > 0 },
                        debugTrace = snapshotTrace(),
                    )
                    return@runCatching h to p
                }

                val wifi = appContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
                val multicastLock = wifi?.createMulticastLock("kodok_adb_connect")?.apply {
                    setReferenceCounted(false)
                    runCatching { acquire() }
                }

                try {
                    val scanTimeout = minOf(timeoutMs, 5000L)
                    val discovered = discoverLocalEndpoint(scanTimeout)
                    if (discovered == null || discovered.second <= 0) {
                        trace("mDNS timeout (${scanTimeout}ms)")
                        error(
                            t(
                                "Layanan Debugging nirkabel nggak ketemu di mDNS. " +
                                    "Nyalakan Wi-Fi dan Debugging nirkabel, atau sambungkan manual pakai port yang tampil di layar Debugging nirkabel.",
                                "No Wireless debugging service found over mDNS. " +
                                    "Turn on Wi-Fi and Wireless debugging, or connect manually with the port shown on the Wireless debugging screen.",
                            ),
                        )
                    }

                    val (resolvedHost, port) = discovered
                    trace("mDNS found ${resolvedHost ?: "?"}:$port")
                    val candidates = PairingLogic.buildHostCandidates(
                        resolvedHost,
                        preferLoopbackFirst = true,
                    )
                    var lastFailure: Throwable? = null
                    for (candidate in candidates) {
                        runCatching { disconnect() }
                        trace("connect -> $candidate:$port")
                        val attempt = runCatching {
                            withTimeout(5000L) {
                                connect(candidate, port)
                            }
                        }
                        if (attempt.getOrNull() == true && isConnected) {
                            trace("connected $candidate:$port")
                            _status.value = AdbConnectionStatus(
                                state = AdbState.CONNECTED,
                                host = candidate,
                                port = port,
                                debugTrace = snapshotTrace(),
                            )
                            return@runCatching candidate to port
                        }
                        val err = attempt.exceptionOrNull()
                        if (err != null) {
                            if (isAuthOrPairingError(err)) {
                                trace("auth/pairing rejected ($candidate)")
                                error(
                                    t(
                                        "Kunci RSA Kakas (${getKeyFingerprint()}) ditolak adbd. " +
                                            "Hapus Kakas atau Kodok yang lama di Proses debug nirkabel (Wireless debugging) → Perangkat disambungkan, lalu pairing ulang.",
                                        "adbd rejected the Kakas RSA key (${getKeyFingerprint()}). " +
                                            "Remove the old entry (Kakas or Kodok) under Wireless debugging → Paired devices, then pair again.",
                                    ),
                                )
                            }
                            lastFailure = err
                            trace("connect fail $candidate: ${err.javaClass.simpleName}: ${err.message}")
                        } else {
                            trace("connect returned false ($candidate:$port)")
                        }
                    }

                    val detail = lastFailure?.message?.let { " ($it)" } ?: ""
                    error(
                        t(
                            "Gagal tersambung ke port $port$detail. Cek Debugging nirkabel atau coba sambungkan manual.",
                            "Couldn't connect to port $port$detail. Check Wireless debugging or connect manually.",
                        ),
                    )
                } finally {
                    runCatching {
                        if (multicastLock?.isHeld == true) {
                            multicastLock.release()
                        }
                    }
                }
            }.onFailure { err ->
                _status.value = AdbConnectionStatus(
                    state = AdbState.DISCONNECTED,
                    lastError = err.message ?: t("Auto-connect gagal", "Auto-connect failed"),
                    debugTrace = snapshotTrace(),
                )
            }
        }
    }

    private fun acceptsConnection(host: String, port: Int): Boolean =
        runCatching {
            java.net.Socket().use { it.connect(java.net.InetSocketAddress(host, port), 500) }
        }.isSuccess

    private suspend fun discoverLocalEndpoint(timeoutMs: Long): Pair<String?, Int>? {
        val discovered = CompletableDeferred<Pair<String?, Int>>()
        // Sehabis jaringan putus mendadak, port lama masih tersiar di mDNS dan masih terlihat terpakai
        // oleh sisa sambungan. Hanya port yang benar-benar menerima sambungan yang dipakai.
        val onFound = { host: String?, port: Int ->
            if (port > 0 && !discovered.isCompleted) {
                if (PairingLogic.buildHostCandidates(host, preferLoopbackFirst = true).any { acceptsConnection(it, port) }) {
                    discovered.complete(host to port)
                } else {
                    trace(t("mDNS port lama dilewati ($port)", "mDNS stale port skipped ($port)"))
                }
            }
        }
        var tlsMdns: LocalAdbMdns? = null
        var tcpMdns: LocalAdbMdns? = null
        return try {
            tlsMdns = LocalAdbMdns(
                appContext,
                "_adb-tls-connect._tcp",
                onTrace = ::trace,
                onPortChanged = onFound,
            ).also { it.start() }

            tcpMdns = LocalAdbMdns(
                appContext,
                "_adb._tcp",
                onTrace = ::trace,
                onPortChanged = onFound,
            ).also { it.start() }

            withTimeoutOrNull(timeoutMs) {
                discovered.await()
            }
        } finally {
            runCatching { tlsMdns?.stop() }
            runCatching { tcpMdns?.stop() }
        }
    }

    suspend fun exec(
        command: String,
        timeoutMs: Long = 15_000L,
        maxBytes: Int = 512 * 1024,
        detectMiuiBlock: Boolean = true,
        /** false = perintah tidak ditulis ke Logcat (turunan dari ketikan pengguna di Terminal). */
        logCommand: Boolean = true,
        /** false = jangan diulang setelah sambung ulang: perintahnya bisa saja sudah jalan sebagian. */
        retry: Boolean = true,
    ): ShellResult =
        withContext(Dispatchers.IO) {
            if (!isConnected) {
                ensureConnected(timeoutMs = 3000L)
            }
            if (!isConnected) {
                throw IllegalStateException(t("ADB belum terhubung", "ADB isn't connected"))
            }
            try {
                execOnce(command, timeoutMs, maxBytes, detectMiuiBlock, logCommand)
            } catch (e: CancellationException) {
                throw e
            } catch (e: AdbTimeoutException) {
                throw e
            } catch (firstErr: Exception) {
                if (!retry) throw firstErr
                Log.w("KodokTrace", "exec retrying after reconnect (${firstErr.message})")
                val reconnected = reconnectFresh(timeoutMs = 3000L)
                if (reconnected.isFailure || !isConnected) {
                    throw firstErr
                }
                execOnce(command, timeoutMs, maxBytes, detectMiuiBlock, logCommand)
            }
        }

    /** Shell interaktif (PTY) buat tab Terminal. Pemanggil yang menutup stream-nya. */
    suspend fun openShell(): io.github.muntashirakon.adb.AdbStream = withContext(Dispatchers.IO) {
        if (!isConnected) {
            ensureConnected(timeoutMs = 3000L)
        }
        if (!isConnected) {
            throw IllegalStateException(t("ADB belum terhubung", "ADB isn't connected"))
        }
        openStream("shell:")
    }

    private suspend fun reconnectFresh(timeoutMs: Long = 3000L): Result<Pair<String, Int>> {
        connectionMutex.withLock {
            runCatching { disconnect() }
        }
        return ensureConnected(timeoutMs)
    }

    /** Sambung ulang: lokal lewat mDNS HP ini, HP lain lewat [reconnectRemote] (tidak pernah loopback). */
    private suspend fun ensureConnected(timeoutMs: Long): Result<Pair<String, Int>> =
        if (isRemote) reconnectRemote(timeoutMs) else autoConnectLocal(timeoutMs = timeoutMs)

    /**
     * Sambung ulang ke HP lain: coba [remoteEndpoint] dulu (timeout 5 dtk); bila gagal dan [remoteSerial]
     * diketahui, cari layanan `adb-<serial>-*` di mDNS lalu sambung ke alamat barunya. Tidak pernah ke loopback.
     */
    suspend fun reconnectRemote(timeoutMs: Long = 6000L): Result<Pair<String, Int>> =
        withContext(Dispatchers.IO) {
            if (!isRemote) {
                return@withContext Result.failure(
                    IllegalStateException(t("reconnectRemote cuma buat instance HP lain", "reconnectRemote is only for the other-phone instance")),
                )
            }
            connectionMutex.withLock {
                runCatching {
                    if (isConnected) {
                        val ep = remoteEndpoint
                        val h = ep?.first ?: hostAddress ?: error(t("Alamat HP lain nggak diketahui", "The other phone's address is unknown"))
                        val p = ep?.second ?: _status.value.port ?: 0
                        _status.value = AdbConnectionStatus(
                            state = AdbState.CONNECTED,
                            host = h,
                            port = p.takeIf { it > 0 },
                            debugTrace = snapshotTrace(),
                        )
                        return@runCatching h to p
                    }

                    var lastFailure: Throwable? = null

                    suspend fun tryConnect(host: String, port: Int): Boolean {
                        if (PairingLogic.buildRemoteHostCandidates(host).isEmpty()) {
                            trace(t("reconnectRemote menolak host $host", "reconnectRemote rejected host $host"))
                            return false
                        }
                        runCatching { disconnect() }
                        trace("reconnectRemote -> $host:$port")
                        val attempt = runCatching {
                            withTimeout(5000L) { connect(host, port) }
                        }
                        if (attempt.getOrNull() == true && isConnected) {
                            trace("connected $host:$port")
                            remoteEndpoint = host to port
                            _status.value = AdbConnectionStatus(
                                state = AdbState.CONNECTED,
                                host = host,
                                port = port,
                                debugTrace = snapshotTrace(),
                            )
                            return true
                        }
                        val err = attempt.exceptionOrNull()
                        if (err != null) {
                            if (isAuthOrPairingError(err)) {
                                trace("auth/pairing rejected ($host)")
                                error(
                                    t(
                                        "Kunci RSA Kakas (${getKeyFingerprint()}) ditolak HP lain. " +
                                            "Pasangkan ulang HP itu dari tab Koneksi.",
                                        "The other phone rejected the Kakas RSA key (${getKeyFingerprint()}). " +
                                            "Pair that phone again from the Connection tab.",
                                    ),
                                )
                            }
                            lastFailure = err
                            trace("reconnectRemote fail $host:$port: ${err.javaClass.simpleName}: ${err.message}")
                        }
                        return false
                    }

                    val endpoint = remoteEndpoint
                    if (endpoint != null && tryConnect(endpoint.first, endpoint.second)) {
                        return@runCatching endpoint
                    }

                    val serial = remoteSerial
                    if (serial != null) {
                        val svc = AdbLanScanner.findConnectService(
                            appContext,
                            minOf(timeoutMs, 5000L),
                        ) { AdbLanScanner.serialFromServiceName(it.name) == serial }
                        if (svc != null) {
                            trace(
                                t(
                                    "mDNS menemukan HP lain ${svc.name} di ${svc.host}:${svc.port}",
                                    "mDNS found the other phone ${svc.name} at ${svc.host}:${svc.port}",
                                ),
                            )
                            if (tryConnect(svc.host, svc.port)) {
                                return@runCatching svc.host to svc.port
                            }
                        } else {
                            trace(t("mDNS nggak menemukan HP lain (serial $serial)", "mDNS couldn't find the other phone (serial $serial)"))
                        }
                    }

                    val detail = lastFailure?.message?.let { " ($it)" } ?: ""
                    error(
                        t(
                            "Nggak bisa nyambung ke HP lain$detail. " +
                                "Pastikan Debugging nirkabel di HP itu nyala dan kedua HP pakai Wi-Fi yang sama.",
                            "Can't connect to the other phone$detail. " +
                                "Turn on Wireless debugging on that phone and use the same Wi-Fi as this one.",
                        ),
                    )
                }.onFailure { err ->
                    _status.value = AdbConnectionStatus(
                        state = AdbState.DISCONNECTED,
                        lastError = err.message ?: t("Gagal sambung ulang ke HP lain", "Couldn't reconnect to the other phone"),
                        debugTrace = snapshotTrace(),
                    )
                }
            }
        }

    /** Putuskan HP lain dan lupakan alamatnya supaya exec() tidak menyambung ulang diam-diam. */
    suspend fun disconnectRemote() {
        if (!isRemote) return
        remoteEndpoint = null
        remoteSerial = null
        connectionMutex.withLock {
            runCatching { disconnect() }
            _status.value = AdbConnectionStatus(
                state = AdbState.DISCONNECTED,
                debugTrace = snapshotTrace(),
            )
        }
    }

    private class SourceException(message: String) : RuntimeException(message)

    /** Timeout perintah ADB. Tidak boleh di-retry: perintah bisa saja sudah/sedang berjalan. */
    internal class AdbTimeoutException(timeoutMs: Long, label: String) :
        IllegalStateException("Timeout ${timeoutMs}ms: ${label.take(80)}")

    private fun markAdbUnresponsive() {
        trace(t("ADB nggak merespons, koneksi ditutup", "ADB isn't responding, connection closed"))
        _status.value = AdbConnectionStatus(
            state = AdbState.DISCONNECTED,
            lastError = t("ADB nggak merespons (timeout)", "ADB isn't responding (timeout)"),
            debugTrace = snapshotTrace(),
        )
    }

    /**
     * Membuka stream ADB dan menjalankan [body] (blocking read) dengan watchdog timeout sungguhan.
     * Watchdog menutup stream (atau, kalau openStream() masih macet, koneksi ADB-nya langsung, tanpa
     * mengambil mLock manager) pada thread terpisah supaya tidak pernah menunggu close() yang blocking.
     */
    private suspend fun <T> withAdbStream(
        service: String,
        timeoutMs: Long,
        label: String,
        body: (java.io.InputStream) -> T,
    ): T = withAdbStreamIo(service, timeoutMs, label) { input, _ -> body(input) }

    /** Sama seperti [withAdbStream], tapi [body] juga mendapat sisi tulis (stdin) stream. */
    private suspend fun <T> withAdbStreamIo(
        service: String,
        timeoutMs: Long,
        label: String,
        body: (java.io.InputStream, java.io.OutputStream) -> T,
    ): T = coroutineScope {
        val streamRef = AtomicReference<io.github.muntashirakon.adb.AdbStream?>(null)
        val completed = AtomicBoolean(false)
        val timedOut = AtomicBoolean(false)
        val conn = getAdbConnection()
        val watchdog = launch {
            delay(timeoutMs)
            if (completed.compareAndSet(false, true)) {
                timedOut.set(true)
                val s = streamRef.get()
                if (s != null) {
                    closeAsync { s.close() }
                } else {
                    closeAsync { conn?.close() }
                    markAdbUnresponsive()
                }
            }
        }
        try {
            val stream = openStream(service)
            streamRef.set(stream)
            val result = body(stream.openInputStream(), stream.openOutputStream())
            if (!completed.compareAndSet(false, true)) {
                throw AdbTimeoutException(timeoutMs, label)
            }
            result
        } catch (e: Throwable) {
            if (e is CancellationException && streamRef.get() == null) {
                closeAsync { conn?.close() }
            }
            if (timedOut.get() && e !is CancellationException) {
                throw AdbTimeoutException(timeoutMs, label)
            }
            throw e
        } finally {
            watchdog.cancel()
            streamRef.get()?.let { s -> closeAsync { s.close() } }
        }
    }

    private suspend fun execOnce(
        command: String,
        timeoutMs: Long,
        maxBytes: Int = 512 * 1024,
        detectMiuiBlock: Boolean = true,
        logCommand: Boolean = true,
    ): ShellResult {
        val start = System.currentTimeMillis()
        val sentinel = generateSentinel()
        val sentinelRegex = buildSentinelRegex(sentinel)
        val wrapped = "($command) 2>&1; printf '\\n${sentinel}%d\\n' \$?"

        val out = ByteArrayOutputStream()
        val tailBuf = ByteArray(256)
        var tailLen = 0
        var tailText = ""
        withAdbStream("shell:$wrapped", timeoutMs, command) { input ->
            val buf = ByteArray(4096)
            while (true) {
                val read = input.read(buf)
                if (read <= 0) break
                val remaining = maxBytes - out.size()
                if (remaining > 0) {
                    out.write(buf, 0, minOf(read, remaining))
                }
                // Fixed 256-byte sliding tail buffer without per-chunk array allocations.
                if (read >= tailBuf.size) {
                    System.arraycopy(buf, read - tailBuf.size, tailBuf, 0, tailBuf.size)
                    tailLen = tailBuf.size
                } else {
                    val overflow = (tailLen + read) - tailBuf.size
                    if (overflow > 0) {
                        System.arraycopy(tailBuf, overflow, tailBuf, 0, tailLen - overflow)
                        tailLen -= overflow
                    }
                    System.arraycopy(buf, 0, tailBuf, tailLen, read)
                    tailLen += read
                }
                tailText = String(tailBuf, 0, tailLen, StandardCharsets.UTF_8)
                if (sentinelRegex.containsMatchIn(tailText)) break
            }
        }
        if (logCommand) Log.d("KodokTrace", "exec DONE (${System.currentTimeMillis() - start}ms): $command")

        val elapsed = System.currentTimeMillis() - start
        val rawText = out.toString(StandardCharsets.UTF_8.name())
        val (exitCode, cleaned) = parseSentinelOutput(rawText, tailText, sentinel)
        val miuiBlocked = detectMiuiBlock && DumpsysParser.detectMiuiSecurityBlock(cleaned)
        if (miuiBlocked) {
            markMiuiSecurityBlocked()
        }

        return ShellResult(
            exitCode = exitCode,
            stdout = cleaned,
            durationMs = elapsed,
            miuiSecurityBlocked = miuiBlocked,
        )
    }

    /**
     * Menjalankan `exec:<command>` (raw, binary-safe, tanpa sentinel) sambil menyuplai tepat [sizeBytes]
     * byte dari [input] ke stdin (potongan 64 KiB), lalu membaca stdout sampai EOF / stream ditutup.
     * Tidak di-retry (input tidak bisa diulang). Perintah harus berhenti sendiri setelah [sizeBytes]
     * (mis. `cmd package install-write -S <size>` atau `head -c <size>`).
     * [isComplete] (opsional) menghentikan pembacaan lebih awal begitu output sudah lengkap, supaya
     * tidak bergantung pada EOF libadb. [ShellResult.exitCode] selalu 0 (raw exec tidak punya exit code).
     */
    suspend fun execStreaming(
        command: String,
        sizeBytes: Long,
        input: java.io.InputStream,
        timeoutMs: Long = maxOf(60_000L, sizeBytes / (1024L * 1024L) * 1000L + 60_000L),
        onProgress: (Long) -> Unit = {},
        maxOutputBytes: Int = 64 * 1024,
        isComplete: ((String) -> Boolean)? = null,
    ): ShellResult = withContext(Dispatchers.IO) {
        if (!isConnected) {
            ensureConnected(timeoutMs = 3000L)
        }
        if (!isConnected) {
            throw IllegalStateException(t("ADB belum terhubung", "ADB isn't connected"))
        }
        val start = System.currentTimeMillis()
        val out = ByteArrayOutputStream()
        try {
            withAdbStreamIo("exec:$command", timeoutMs, command) { adbIn, adbOut ->
                val buf = ByteArray(64 * 1024)
                var sent = 0L
                var writeError: IOException? = null
                try {
                    while (sent < sizeBytes) {
                        val want = minOf(buf.size.toLong(), sizeBytes - sent).toInt()
                        val n = try {
                            input.read(buf, 0, want)
                        } catch (e: IOException) {
                            throw SourceException(t("Gagal membaca file sumber: ${e.message}", "Couldn't read the source file: ${e.message}"))
                        }
                        if (n < 0) throw SourceException(t("Data sumber lebih pendek dari ukuran yang tercatat", "The source data is shorter than the declared size"))
                        if (n == 0) continue
                        adbOut.write(buf, 0, n)
                        sent += n
                        onProgress(sent)
                    }
                    adbOut.flush()
                } catch (e: SourceException) {
                    throw IOException(e.message)
                } catch (e: IOException) {
                    // Perintah di HP bisa berhenti lebih awal (mis. install-write gagal): baca pesan galatnya.
                    writeError = e
                }
                val rbuf = ByteArray(4096)
                try {
                    while (true) {
                        val read = adbIn.read(rbuf)
                        if (read <= 0) break
                        val remaining = maxOutputBytes - out.size()
                        if (remaining > 0) out.write(rbuf, 0, minOf(read, remaining))
                        if (isComplete != null && isComplete(out.toString(StandardCharsets.UTF_8.name()))) break
                    }
                } catch (e: IOException) {
                    // libadb melempar "Stream closed." saat adbd menutup stream (CLSE) setelah perintah selesai.
                    if (e.message?.contains("Stream closed", ignoreCase = true) != true) throw e
                }
                if (writeError != null && out.size() == 0) throw writeError
            }
        } catch (e: IOException) {
            if (!isConnected) {
                _status.value = AdbConnectionStatus(
                    state = AdbState.DISCONNECTED,
                    lastError = e.message ?: t("Koneksi ADB terputus saat mengirim data", "ADB disconnected while sending data"),
                    debugTrace = snapshotTrace(),
                )
            }
            throw e
        }
        ShellResult(
            exitCode = 0,
            stdout = out.toString(StandardCharsets.UTF_8.name()).trim(),
            durationMs = System.currentTimeMillis() - start,
            miuiSecurityBlocked = false,
        )
    }

    companion object {
        private const val MAX_TRACE_LINES = 12
        private val closeThreadSeq = AtomicInteger(1)
        private val closeExecutor = Executors.newFixedThreadPool(
            2,
            ThreadFactory { r ->
                Thread(r, "kodok-adb-close-${closeThreadSeq.getAndIncrement()}").apply {
                    isDaemon = true
                }
            },
        )
        private val sentinelRandom = SecureRandom()

        /** close() stream/koneksi ADB bisa macet: jalankan di latar. */
        internal fun closeAsync(block: () -> Unit) {
            closeExecutor.execute {
                runCatching { block() }
            }
        }

        internal fun generateSentinel(): String {
            val v = sentinelRandom.nextInt()
            return "__KODOK_RC_${"%08x".format(v)}__"
        }

        internal fun buildSentinelRegex(sentinel: String): Regex {
            return Regex("""(?:^|\n)${Regex.escape(sentinel)}(\d+)\r?\n$""")
        }

        internal fun parseSentinelOutput(
            rawText: String,
            tailText: String,
            sentinel: String,
        ): Pair<Int, String> {
            val regex = buildSentinelRegex(sentinel)
            val match = regex.find(tailText) ?: regex.find(rawText)
                ?: throw IOException(
                    t("Stream ADB shell terputus sebelum exit code diterima", "The ADB shell stream ended before the exit code arrived"),
                )
            val exitCode = match.groupValues.getOrNull(1)?.toIntOrNull()
                ?: throw IOException(t("Exit code ADB nggak valid", "Invalid ADB exit code"))

            var text = rawText
            val marker = "\n$sentinel"
            val markerIdx = text.lastIndexOf(marker)
            if (markerIdx >= 0) {
                text = text.substring(0, markerIdx)
            } else if (text.startsWith(sentinel)) {
                text = ""
            } else {
                for (k in marker.length - 1 downTo 1) {
                    if (text.endsWith(marker.substring(0, k))) {
                        text = text.dropLast(k)
                        break
                    }
                }
            }
            return exitCode to text.trim()
        }

        @Volatile
        private var instance: KodokAdbManager? = null

        fun getInstance(context: Context): KodokAdbManager {
            return instance ?: synchronized(this) {
                instance ?: KodokAdbManager(context).also { instance = it }
            }
        }

        /** Instance BARU (bukan singleton) khusus HP lain; tidak menyentuh koneksi HP sendiri. */
        fun createRemote(context: Context): KodokAdbManager = KodokAdbManager(context, isRemote = true)
    }
}
