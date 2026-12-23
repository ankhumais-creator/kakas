package id.kodok.bridge.adb

import android.content.Context
import android.net.wifi.WifiManager
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.net.NetworkInterface

/** Layanan ADB nirkabel yang terlihat di jaringan (mDNS), termasuk milik HP lain. */
data class AdbLanService(
    val name: String,
    /** "pairing" | "connect" */
    val kind: String,
    val host: String,
    val port: Int,
    /** True bila layanan ini milik HP ini sendiri. */
    val isSelf: Boolean,
)

/** Pemindai mDNS `_adb-tls-pairing._tcp` / `_adb-tls-connect._tcp` untuk Mode HP Lain. */
object AdbLanScanner {

    const val KIND_PAIRING = "pairing"
    const val KIND_CONNECT = "connect"

    private fun serviceTypeOf(kind: String): String = when (kind) {
        KIND_PAIRING -> "_adb-tls-pairing._tcp"
        else -> "_adb-tls-connect._tcp"
    }

    /** Memindai [timeoutMs] penuh lalu mengembalikan semua layanan yang ketemu (dedupe nama+jenis). */
    suspend fun scan(
        context: Context,
        timeoutMs: Long,
        kinds: Set<String> = setOf(KIND_PAIRING, KIND_CONNECT),
    ): List<AdbLanService> = collect(context, timeoutMs, kinds, stopWhen = null)

    /** Berhenti begitu ada layanan connect yang cocok dengan [predicate]; null bila timeout. */
    suspend fun findConnectService(
        context: Context,
        timeoutMs: Long,
        predicate: (AdbLanService) -> Boolean,
    ): AdbLanService? {
        val all = collect(context, timeoutMs, setOf(KIND_CONNECT), stopWhen = predicate)
        return all.firstOrNull(predicate)
    }

    private suspend fun collect(
        context: Context,
        timeoutMs: Long,
        kinds: Set<String>,
        stopWhen: ((AdbLanService) -> Boolean)?,
    ): List<AdbLanService> = withContext(Dispatchers.IO) {
        val appContext = context.applicationContext
        val found = LinkedHashMap<String, AdbLanService>()
        val hit = CompletableDeferred<Unit>()
        val started = mutableListOf<LocalAdbMdns>()

        val wifi = appContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        val multicastLock = wifi?.createMulticastLock("kodok_adb_scan")?.apply {
            setReferenceCounted(false)
            runCatching { acquire() }
        }

        try {
            for (kind in kinds) {
                val mdns = LocalAdbMdns(
                    appContext,
                    serviceTypeOf(kind),
                    onAnyResolved = { name, hosts, port, isLocal ->
                        if (port in 1..65535 && name.isNotBlank()) {
                            val host = pickPreferredHost(hosts)
                            if (host != null) {
                                val svc = AdbLanService(name, kind, host, port, isLocal)
                                val matched: Boolean
                                synchronized(found) {
                                    val key = "$kind|$name"
                                    val old = found[key]
                                    if (old == null || hostRank(host) < hostRank(old.host) || old.port != port) {
                                        found[key] = svc
                                    }
                                    matched = stopWhen?.invoke(found.getValue(key)) == true
                                }
                                if (matched) hit.complete(Unit)
                            }
                        }
                    },
                ) { _, _ -> }
                started.add(mdns)
                mdns.start()
            }

            if (stopWhen != null) {
                withTimeoutOrNull(timeoutMs) { hit.await() }
            } else {
                delay(timeoutMs)
            }
        } finally {
            for (m in started) runCatching { m.stop() }
            runCatching {
                if (multicastLock?.isHeld == true) multicastLock.release()
            }
        }

        synchronized(found) { sortForDisplay(found.values.toList()) }
    }

    /** Layanan HP lain di atas, HP ini di bawah; host IPv4 normal dulu. */
    internal fun sortForDisplay(list: List<AdbLanService>): List<AdbLanService> =
        list.sortedWith(compareBy<AdbLanService>({ it.isSelf }, { hostRank(it.host) }, { it.name }))

    /** IP semua interface jaringan HP ini (untuk menandai `isSelf`). */
    fun localInterfaceIps(): Set<String> {
        val result = HashSet<String>()
        runCatching {
            val ifaces = NetworkInterface.getNetworkInterfaces() ?: return@runCatching
            while (ifaces.hasMoreElements()) {
                val addrs = ifaces.nextElement().inetAddresses
                while (addrs.hasMoreElements()) {
                    addrs.nextElement().hostAddress?.let { result.add(it) }
                }
            }
        }
        return result
    }

    // --- Fungsi murni (diuji unit) ---

    private val IPV4_REGEX = Regex("""^\d{1,3}(\.\d{1,3}){3}$""")

    /** 0 = IPv4 biasa, 1 = IPv6 global, 2 = IPv4 link-local, 3 = IPv6 link-local. */
    internal fun hostRank(host: String): Int {
        val h = PairingLogic.normalizeIp(host) ?: return 9
        return if (IPV4_REGEX.matches(h)) {
            if (h.startsWith("169.254.")) 2 else 0
        } else {
            if (h.startsWith("fe80:")) 3 else 1
        }
    }

    /** Pilih host terbaik: IPv4 non-link-local, lalu IPv6 global, tanpa `%scope`. Null bila kosong. */
    fun pickPreferredHost(hosts: List<String>): String? =
        hosts.mapNotNull(PairingLogic::normalizeIp)
            .distinct()
            .minByOrNull { hostRank(it) }

    /** `adb-CONTOHSERI123456-oeY7dW` -> `CONTOHSERI123456`; null bila formatnya lain. */
    fun serialFromServiceName(name: String): String? {
        val cleaned = name.trim().replace(Regex("""\s*\(\d+\)$"""), "")
        if (!cleaned.startsWith("adb-")) return null
        val rest = cleaned.removePrefix("adb-")
        val cut = rest.lastIndexOf('-')
        if (cut <= 0 || cut == rest.length - 1) return null
        return rest.substring(0, cut).takeIf { it.isNotBlank() }
    }
}
