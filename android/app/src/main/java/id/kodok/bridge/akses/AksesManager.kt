package id.kodok.bridge.akses

import android.content.Context
import android.content.pm.PackageManager
import android.provider.Settings
import android.util.Log
import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.t
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import rikka.shizuku.Shizuku

/**
 * "Akses aplikasi": aplikasi lain yang mendukung Shizuku bisa memakai akses ADB lewat Kakas, seizin pengguna.
 * Servernya (modul :akses) berjalan sebagai proses shell terpisah, dinyalakan lewat ADB.
 */
class AksesManager(
    private val context: Context,
    private val scope: CoroutineScope,
    private val adb: KodokAdbManager,
    private val emitChanged: () -> Unit,
) {
    private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private val mutex = Mutex()

    val enabled: Boolean get() = prefs.getBoolean(KEY_ENABLED, false)
    val running: Boolean get() = Shizuku.pingBinder()

    /** Harusnya nyala tapi belum, mis. sehabis HP dinyalakan ulang. */
    val pending: Boolean get() = enabled && !running

    init {
        Shizuku.addBinderReceivedListenerSticky {
            // Server dari sebelum fitur ini dimatikan (mis. dimatikan waktu ADB dan binder putus).
            if (!enabled) runCatching { Shizuku.exit() }
            emitChanged()
        }
        Shizuku.addBinderDeadListener {
            emitChanged()
            ensureRunning()
        }
    }

    /** Dipanggil saat ADB tersambung atau server mati. */
    fun ensureRunning() {
        if (!enabled) return
        scope.launch { startIfPending() }
    }

    suspend fun startIfPending() {
        if (!pending) return
        // Server yang masih hidup menyodorkan bindernya sendiri tak lama setelah proses Kakas mulai.
        delay(3_000L)
        if (pending && adb.isConnected) {
            runCatching { start() }.onFailure { Log.w(TAG, "Server gagal dinyalakan: ${it.message}") }
        }
    }

    private suspend fun start() = mutex.withLock {
        if (running) return@withLock
        val apk = context.applicationInfo.sourceDir
        adb.exec(
            "kill \$(pidof $SERVER_NAME) 2>/dev/null; CLASSPATH='$apk' setsid nohup /system/bin/app_process /system/bin " +
                "--nice-name=$SERVER_NAME rikka.shizuku.server.ShizukuService </dev/null >/dev/null 2>&1 &",
            detectMiuiBlock = false,
        )
        repeat(50) {
            if (running) return@withLock
            delay(200L)
        }
        throw IllegalStateException(
            t("Layanannya nggak mau nyala. Cek sambungan ADB, lalu coba lagi.", "The service won't start. Check the ADB connection, then try again."),
        )
    }

    suspend fun setEnabled(on: Boolean): JSONObject {
        if (on) {
            if (!adb.isConnected) throw IllegalStateException(
                t("ADB belum terhubung. Sambungkan dulu di tab Koneksi.", "ADB isn't connected. Connect in the Connection tab first."),
            )
            prefs.edit().putBoolean(KEY_ENABLED, true).apply()
            try {
                start()
            } catch (e: Exception) {
                prefs.edit().putBoolean(KEY_ENABLED, false).apply()
                throw e
            }
        } else {
            prefs.edit().putBoolean(KEY_ENABLED, false).apply()
            if (running) runCatching { Shizuku.exit() }
            if (adb.isConnected) {
                runCatching { adb.exec("kill \$(pidof $SERVER_NAME) 2>/dev/null", detectMiuiBlock = false) }
            }
            repeat(10) { if (running) delay(100L) }
            if (running) {
                throw IllegalStateException(
                    t("Layanannya belum mau mati. Sambungkan ADB, lalu coba lagi.", "The service won't stop. Connect ADB, then try again."),
                )
            }
        }
        return status()
    }

    fun setAllowed(uid: Int, allowed: Boolean): JSONObject {
        requireRunning()
        if (packages().none { it.applicationInfo?.uid == uid }) throw IllegalArgumentException(t("Aplikasinya nggak ketemu", "App not found"))
        Shizuku.updateFlagsForUid(uid, MASK_PERMISSION, if (allowed) FLAG_ALLOWED else 0)
        return status()
    }

    fun revokeAll(): JSONObject {
        requireRunning()
        packages().mapNotNull { it.applicationInfo?.uid }.distinct()
            .filter { isAllowed(it) }
            .forEach { Shizuku.updateFlagsForUid(it, MASK_PERMISSION, 0) }
        return status()
    }

    /** Kalau Debugging USB dan nirkabel sama-sama mati, sistem ikut mematikan servernya. */
    suspend fun enableUsbDebugging(): JSONObject {
        adb.exec("settings put global ${Settings.Global.ADB_ENABLED} 1")
        return status()
    }

    fun status(): JSONObject {
        val running = running
        val pm = context.packageManager
        val apps = packages().mapNotNull { p ->
            val ai = p.applicationInfo ?: return@mapNotNull null
            JSONObject()
                .put("packageName", p.packageName)
                .put("label", pm.getApplicationLabel(ai).toString())
                .put("uid", ai.uid)
                .put("allowed", running && isAllowed(ai.uid))
        }.sortedBy { it.getString("label").lowercase() }
        return JSONObject()
            .put("enabled", enabled)
            .put("running", running)
            .put("usbDebugging", Settings.Global.getInt(context.contentResolver, Settings.Global.ADB_ENABLED, 0) == 1)
            .put("apps", JSONArray(apps))
    }

    private fun requireRunning() {
        if (!running) throw IllegalStateException(t("Layanannya belum nyala.", "The service isn't running yet."))
    }

    private fun isAllowed(uid: Int): Boolean =
        runCatching { Shizuku.getFlagsForUid(uid, MASK_PERMISSION) and FLAG_ALLOWED != 0 }.getOrDefault(false)

    private fun packages() = context.packageManager.getInstalledPackages(PackageManager.GET_PERMISSIONS)
        .filter { it.requestedPermissions?.contains(CLIENT_PERMISSION) == true }

    companion object {
        /** Buat BootReceiver: tanpa menghidupkan seluruh runtime. */
        fun isEnabled(context: Context): Boolean =
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_ENABLED, false)

        private const val PREFS = "kakas_akses"
        private const val TAG = "KakasAkses"
        private const val KEY_ENABLED = "enabled"
        private const val SERVER_NAME = "kakas_server"

        /** Penanda aplikasi yang mendukung Shizuku. Cuma dibaca namanya, lihat ServerConstants.PERMISSION. */
        private const val CLIENT_PERMISSION = "moe.shizuku.manager.permission.API_V23"

        // Sama dengan ConfigManager di modul :akses.
        private const val FLAG_ALLOWED = 1 shl 1
        private const val MASK_PERMISSION = (1 shl 1) or (1 shl 2)
    }
}
