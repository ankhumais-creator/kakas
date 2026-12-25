package id.kodok.bridge.firewall

import android.os.Build
import android.util.Log
import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.safety.SafetyGuard
import id.kodok.bridge.t
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject

enum class FirewallBackend(val rpcValue: String) {
    CHAIN3("chain3"),
    NETPOLICY("netpolicy"),
    UNSUPPORTED("unsupported"),
    UNKNOWN("unknown"),
}

data class FirewallResult(
    val ok: Boolean,
    val error: String? = null,
    val miuiSecurityBlocked: Boolean = false,
)

/** Pure parsing / selection logic (no Android framework) so it can be unit-tested on the JVM. */
object FirewallLogic {
    val LABEL_CHAIN3
        get() = t(
            "Blokir total internet app (Wi-Fi & data). Aturan hilang saat HP restart; Kakas memasangnya lagi saat tersambung.",
            "Blocks all internet for the app (Wi-Fi and mobile data). Rules are lost when the phone restarts; " +
                "Kakas adds them back once it connects.",
        )
    val LABEL_NETPOLICY
        get() = t(
            "Cuma memblokir data latar belakang di jaringan seluler/metered (blokir total nggak bisa di HP ini).",
            "Only blocks background data on mobile or metered networks (this phone can't do a full block).",
        )
    val LABEL_UNSUPPORTED
        get() = t("HP ini nggak bisa pakai firewall per-app lewat ADB.", "Per-app firewall over ADB doesn't work on this phone.")
    val LABEL_UNKNOWN
        get() = t(
            "Hubungkan ADB dulu biar Kakas bisa cek firewall yang bisa dipakai di HP ini.",
            "Connect ADB first so Kakas can check what firewall this phone can do.",
        )

    /** Minimum uid of regular apps; lower uids are shared system uids. */
    const val FIRST_APPLICATION_UID = 10000

    fun selectBackend(connectivityHelp: String, netpolicyHelp: String, sdkInt: Int): FirewallBackend {
        if (sdkInt >= 34 && connectivityHelp.contains("set-package-networking-enabled")) {
            return FirewallBackend.CHAIN3
        }
        if (netpolicyListName(netpolicyHelp) != null) return FirewallBackend.NETPOLICY
        return FirewallBackend.UNSUPPORTED
    }

    /** "denylist" on recent Android, "blacklist" on older builds; null when neither exists. */
    fun netpolicyListName(netpolicyHelp: String): String? = when {
        netpolicyHelp.contains("restrict-background-denylist") -> "denylist"
        netpolicyHelp.contains("restrict-background-blacklist") -> "blacklist"
        else -> null
    }

    fun label(backend: FirewallBackend): String = when (backend) {
        FirewallBackend.CHAIN3 -> LABEL_CHAIN3
        FirewallBackend.NETPOLICY -> LABEL_NETPOLICY
        FirewallBackend.UNSUPPORTED -> LABEL_UNSUPPORTED
        FirewallBackend.UNKNOWN -> LABEL_UNKNOWN
    }

    /** Exact match on a `package:<pkg> uid:<n>` line (the shell filter is a substring match). */
    fun parseUid(listPackagesOutput: String, pkg: String): Int? {
        val re = Regex("""^package:(\S+)\s+uid:(\d+)""")
        for (line in listPackagesOutput.lineSequence()) {
            val m = re.find(line.trim()) ?: continue
            if (m.groupValues[1] == pkg) return m.groupValues[2].toIntOrNull()
        }
        return null
    }

    /** Output like `Restrict background denylisted UIDs: 10123 10124` or `... none`. */
    fun parseNetpolicyUids(output: String): Set<Int> {
        val out = linkedSetOf<Int>()
        for (line in output.lineSequence()) {
            val body = if (line.contains(':')) line.substringAfter(':') else line
            for (tok in body.trim().split(Regex("\\s+"))) {
                tok.toIntOrNull()?.let { out.add(it) }
            }
        }
        return out
    }

    /** `cmd connectivity get-package-networking-enabled <pkg>` -> contains `false` means blocked. */
    fun isChain3Blocked(output: String): Boolean =
        Regex("""\bfalse\b""", RegexOption.IGNORE_CASE).containsMatchIn(output)
}

/**
 * Per-app network blocking over the wireless ADB shell. Backend is detected once per ADB connection
 * ([invalidate] on every new connection) and is [FirewallBackend.UNKNOWN] while ADB is not connected.
 */
class FirewallManager(
    private val adb: KodokAdbManager,
    private val sdkIntProvider: () -> Int = { Build.VERSION.SDK_INT },
) {

    private val opLock = Mutex()

    @Volatile
    private var cachedBackend: FirewallBackend? = null

    @Volatile
    private var cachedListName: String? = null

    @Volatile
    private var chain3Enabled = false

    fun invalidate() {
        cachedBackend = null
        cachedListName = null
        chain3Enabled = false
    }

    /** Last detected backend without touching ADB; UNKNOWN when nothing is cached. */
    fun cachedBackendOrUnknown(): FirewallBackend = cachedBackend ?: FirewallBackend.UNKNOWN

    suspend fun backend(): FirewallBackend {
        cachedBackend?.let { return it }
        if (!adb.isConnected) return FirewallBackend.UNKNOWN
        val detected = runCatching {
            val connHelp = adb.exec("cmd connectivity help", detectMiuiBlock = false).stdout
            val npHelp = adb.exec("cmd netpolicy help", detectMiuiBlock = false).stdout
            cachedListName = FirewallLogic.netpolicyListName(npHelp)
            FirewallLogic.selectBackend(connHelp, npHelp, sdkIntProvider())
        }.getOrElse {
            Log.w(TAG, "Deteksi backend firewall gagal: ${it.message}")
            return FirewallBackend.UNKNOWN
        }
        cachedBackend = detected
        return detected
    }

    suspend fun statusJson(blockedPackages: Set<String>): JSONObject {
        val b = backend()
        return JSONObject().apply {
            put("backend", b.rpcValue)
            put("label", FirewallLogic.label(b))
            put("blockedPackages", JSONArray(blockedPackages.sorted()))
        }
    }

    private suspend fun uidOf(pkg: String): Int? {
        require(SafetyGuard.isValidPackageName(pkg)) { t("Nama paket nggak valid: $pkg", "Invalid package name: $pkg") }
        val out = adb.exec("cmd package list packages -U $pkg", detectMiuiBlock = false).stdout
        return FirewallLogic.parseUid(out, pkg)
    }

    private suspend fun netpolicyBlockedUids(): Set<Int> {
        val list = cachedListName ?: return emptySet()
        val out = adb.exec("cmd netpolicy list restrict-background-$list", detectMiuiBlock = false).stdout
        return FirewallLogic.parseNetpolicyUids(out)
    }

    /** Current blocked state for [pkg]; null when it cannot be determined. */
    suspend fun isBlocked(pkg: String): Boolean? = runCatching {
        if (!SafetyGuard.isValidPackageName(pkg)) return@runCatching null
        when (backend()) {
            FirewallBackend.CHAIN3 -> {
                val res = adb.exec("cmd connectivity get-package-networking-enabled $pkg", detectMiuiBlock = false)
                if (res.exitCode != 0) return@runCatching null
                FirewallLogic.isChain3Blocked(res.stdout)
            }
            FirewallBackend.NETPOLICY -> {
                val uid = uidOf(pkg) ?: return@runCatching null
                uid in netpolicyBlockedUids()
            }
            else -> null
        }
    }.getOrNull()

    suspend fun setBlocked(pkg: String, blocked: Boolean): FirewallResult = opLock.withLock {
        try {
            if (!SafetyGuard.isValidPackageName(pkg)) {
                return@withLock FirewallResult(false, t("Nama paket nggak valid: $pkg", "Invalid package name: $pkg"))
            }
            when (val b = backend()) {
                FirewallBackend.UNKNOWN -> FirewallResult(false, t("ADB belum terhubung", "ADB isn't connected"))
                FirewallBackend.UNSUPPORTED -> FirewallResult(false, FirewallLogic.label(b))
                FirewallBackend.CHAIN3 -> {
                    if (blocked) {
                        val uid = uidOf(pkg) ?: return@withLock FirewallResult(false, t("Paket nggak ketemu: $pkg", "Package not found: $pkg"))
                        if (uid < FirewallLogic.FIRST_APPLICATION_UID) {
                            return@withLock FirewallResult(
                                false,
                                t(
                                    "Paket pakai uid sistem bersama, nggak boleh diblokir: $pkg",
                                    "This package shares a system uid and can't be blocked: $pkg",
                                ),
                            )
                        }
                        if (!chain3Enabled) {
                            val en = adb.exec("cmd connectivity set-chain3-enabled true")
                            if (en.exitCode != 0 || en.miuiSecurityBlocked) {
                                return@withLock FirewallResult(
                                    false,
                                    en.stdout.ifBlank { t("Gagal mengaktifkan chain3", "Couldn't turn on chain3") },
                                    en.miuiSecurityBlocked,
                                )
                            }
                            chain3Enabled = true
                        }
                    }
                    var res = adb.exec("cmd connectivity set-package-networking-enabled ${!blocked} $pkg")
                    if (blocked && res.exitCode != 0 && !res.miuiSecurityBlocked && chain3Enabled) {
                        // chain3 dapat dimatikan proses lain/sistem; coba aktifkan ulang sekali.
                        chain3Enabled = false
                        val en = adb.exec("cmd connectivity set-chain3-enabled true")
                        if (en.exitCode == 0 && !en.miuiSecurityBlocked) {
                            chain3Enabled = true
                            res = adb.exec("cmd connectivity set-package-networking-enabled false $pkg")
                        }
                    }
                    toResult(res.exitCode, res.stdout, res.miuiSecurityBlocked)
                }
                FirewallBackend.NETPOLICY -> {
                    val uid = uidOf(pkg) ?: return@withLock FirewallResult(false, t("Paket nggak ketemu: $pkg", "Package not found: $pkg"))
                    if (blocked && uid < FirewallLogic.FIRST_APPLICATION_UID) {
                        return@withLock FirewallResult(
                            false,
                            t(
                                "Paket pakai uid sistem bersama, nggak boleh diblokir: $pkg",
                                "This package shares a system uid and can't be blocked: $pkg",
                            ),
                        )
                    }
                    val list = cachedListName ?: return@withLock FirewallResult(false, FirewallLogic.LABEL_UNSUPPORTED)
                    val verb = if (blocked) "add" else "remove"
                    val res = adb.exec("cmd netpolicy $verb restrict-background-$list $uid")
                    toResult(res.exitCode, res.stdout, res.miuiSecurityBlocked)
                }
            }
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            FirewallResult(false, e.message ?: e.javaClass.simpleName)
        }
    }

    private fun toResult(exitCode: Int, stdout: String, miui: Boolean): FirewallResult =
        if (exitCode == 0 && !miui) FirewallResult(true) else FirewallResult(false, stdout.ifBlank { "Exit $exitCode" }, miui)

    /** Re-installs chain3 blocks (lost on reboot). Returns the number of packages newly blocked. */
    suspend fun reapplyBlocked(blocked: Set<String>): Int {
        if (blocked.isEmpty() || backend() != FirewallBackend.CHAIN3) return 0
        // The chain can be off even when per-uid rules survived (e.g. toggled by someone else): switch it on first.
        opLock.withLock {
            val en = runCatching { adb.exec("cmd connectivity set-chain3-enabled true") }.getOrNull()
            chain3Enabled = en != null && en.exitCode == 0 && !en.miuiSecurityBlocked
        }
        var count = 0
        for (pkg in blocked) {
            if (isBlocked(pkg) == true) continue
            if (setBlocked(pkg, true).ok) count++
        }
        Log.i(TAG, "Firewall chain3: $count paket dipasang ulang dari ${blocked.size}")
        return count
    }

    companion object {
        private const val TAG = "KodokAutopilot"
    }
}
