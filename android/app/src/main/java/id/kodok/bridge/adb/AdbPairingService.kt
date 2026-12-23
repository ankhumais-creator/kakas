package id.kodok.bridge.adb

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput
import androidx.core.content.ContextCompat
import id.kodok.bridge.KodokApp
import id.kodok.bridge.MainActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicBoolean

class AdbPairingService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var multicastLock: WifiManager.MulticastLock? = null
    private var pairingMdns: LocalAdbMdns? = null
    private val pairingInFlight = AtomicBoolean(false)
    @Volatile
    private var idleStopJob: Job? = null
    @Volatile
    private var lastPairingHost: String? = null
    @Volatile
    private var lastPairingPort: Int = -1

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopDiscovery()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_RESTART_DISCOVERY -> {
                startForegroundCompat(
                    buildDiscoveringNotification("Memindai ulang port pairing Wireless Debugging..."),
                )
                startDiscovery()
            }
            ACTION_SUBMIT_CODE -> {
                startForegroundCompat(
                    buildDiscoveringNotification("Memproses kode pairing..."),
                )
                resetIdleTimeout()
                val code = PairingLogic.sanitizePairingCode(
                    intent.getStringExtra(EXTRA_PAIRING_CODE).orEmpty(),
                )
                val port = PairingLogic.resolveEffectivePort(
                    lastPairingPort,
                    intent.getIntExtra(EXTRA_PORT, -1),
                )
                val host = lastPairingHost
                    ?: intent.getStringExtra(EXTRA_HOST)
                    ?: PairingLogic.LOOPBACK_HOST

                when {
                    port <= 0 -> {
                        postNotification(
                            buildDiscoveringNotification(
                                "Port pairing sudah berubah/tertutup. Buka lagi 'Pair device with pairing code' lalu tunggu notifikasi siap.",
                            ),
                        )
                        startDiscovery()
                    }
                    code.length != 6 -> {
                        postNotification(
                            buildReplyNotification(
                                host,
                                port,
                                "Kode harus tepat 6 angka (tanpa huruf). Coba lagi:",
                            ),
                        )
                    }
                    else -> {
                        performPair(host, port, code)
                    }
                }
            }
            else -> {
                startForegroundCompat(
                    buildDiscoveringNotification("Buka Opsi Developer → Wireless Debugging → Pair with code"),
                )
                startDiscovery()
            }
        }
        return START_STICKY
    }

    private fun startForegroundCompat(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIF_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
            )
        } else {
            startForeground(NOTIF_ID, notification)
        }
    }

    private fun resetIdleTimeout() {
        idleStopJob?.cancel()
        idleStopJob = scope.launch {
            delay(PAIRING_IDLE_TIMEOUT_MS)
            stopDiscovery()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    private fun startDiscovery() {
        resetIdleTimeout()
        val adb = KodokAdbManager.getInstance(this)
        lastPairingHost = null
        lastPairingPort = -1
        adb.updatePairingState(AdbState.DISCOVERING, clearPairingPort = true)

        val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        if (multicastLock == null && wifi != null) {
            multicastLock = wifi.createMulticastLock("kodok_adb_mdns").apply {
                setReferenceCounted(false)
                runCatching { acquire() }
            }
        }

        pairingMdns?.stop()
        pairingMdns = LocalAdbMdns(
            this,
            "_adb-tls-pairing._tcp",
        ) { hostAddress, port ->
            if (port > 0) {
                val host = hostAddress ?: PairingLogic.LOOPBACK_HOST
                lastPairingHost = host
                lastPairingPort = port
                adb.updatePairingState(AdbState.PAIRING, pairingPort = port)
                postNotification(buildReplyNotification(host, port))
            } else {
                lastPairingHost = null
                lastPairingPort = -1
                adb.updatePairingState(AdbState.DISCOVERING, clearPairingPort = true)
                postNotification(
                    buildDiscoveringNotification(
                        "Dialog pairing ditutup. Buka lagi 'Pair device with pairing code'...",
                    ),
                )
            }
        }.also { it.start() }
    }

    private fun performPair(host: String, port: Int, code: String) {
        if (!pairingInFlight.compareAndSet(false, true)) return
        val adb = KodokAdbManager.getInstance(this)
        postNotification(buildDiscoveringNotification("Memasangkan ke 127.0.0.1:$port..."))
        scope.launch {
            try {
                val pairResult = adb.pairDevice(host, port, code, preferLoopbackFirst = true)
                if (pairResult.isSuccess) {
                    val connResult = adb.autoConnectLocal(timeoutMs = 6000L)
                    if (connResult.isSuccess) {
                        postNotification(buildStatusNotification("Kakas terhubung! Kamu bisa kembali ke aplikasi."))
                        stopDiscovery()
                        stopForeground(STOP_FOREGROUND_DETACH)
                        stopSelf()
                    } else {
                        postNotification(
                            buildStatusNotification(
                                "Pairing sukses! Tekan Auto-Reconnect di aplikasi Kakas.",
                            ),
                        )
                        stopDiscovery()
                        stopForeground(STOP_FOREGROUND_DETACH)
                        stopSelf()
                    }
                } else {
                    val errMsg = pairResult.exceptionOrNull()?.message ?: "Kode/port kedaluwarsa"
                    val rotatedPort = lastPairingPort
                    if (rotatedPort > 0 && rotatedPort != port) {
                        val liveHost = lastPairingHost ?: PairingLogic.LOOPBACK_HOST
                        postNotification(
                            buildReplyNotification(
                                liveHost,
                                rotatedPort,
                                "Port berubah ke $rotatedPort. Ketik kode terbaru:",
                            ),
                        )
                    } else {
                        startDiscovery()
                        postNotification(
                            buildDiscoveringNotification(
                                "Pairing gagal ($errMsg). Buka ulang 'Pair device with pairing code' agar port terbaca lagi.",
                            ),
                        )
                    }
                }
            } finally {
                pairingInFlight.set(false)
            }
        }
    }

    private fun buildDiscoveringNotification(text: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE,
        )
        val rescanIntent = PendingIntent.getService(
            this,
            102,
            Intent(this, AdbPairingService::class.java).apply {
                action = ACTION_RESTART_DISCOVERY
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, KodokApp.CHANNEL_STATUS)
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentTitle("Kakas Pairing Aktif")
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(openIntent)
            .addAction(android.R.drawable.ic_popup_sync, "Scan Ulang", rescanIntent)
            .setOngoing(true)
            .build()
    }

    private fun buildStatusNotification(text: String): Notification {
        val openIntent = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, KodokApp.CHANNEL_PAIRING)
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentTitle("Kakas Wireless ADB")
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setContentIntent(openIntent)
            .setAutoCancel(true)
            .build()
    }

    private fun buildReplyNotification(
        host: String,
        port: Int,
        prompt: String = "Port pairing terdeteksi ($port). Biarkan pop-up terbuka & ketik 6 digit kode:",
    ): Notification {
        val remoteInput = RemoteInput.Builder(KEY_PAIRING_CODE)
            .setLabel("6 digit kode pairing")
            .build()

        val replyIntent = Intent(this, PairingReplyReceiver::class.java).apply {
            action = PairingReplyReceiver.ACTION_REPLY
            putExtra(EXTRA_HOST, host)
            putExtra(EXTRA_PORT, port)
        }
        val replyPendingIntent = PendingIntent.getBroadcast(
            this,
            101,
            replyIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
        )

        val replyAction = NotificationCompat.Action.Builder(
            android.R.drawable.ic_menu_send,
            "Masukkan Kode",
            replyPendingIntent,
        )
            .addRemoteInput(remoteInput)
            .setAllowGeneratedReplies(false)
            .build()

        return NotificationCompat.Builder(this, KodokApp.CHANNEL_PAIRING)
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentTitle("Kakas Siap Pairing (:$port)")
            .setContentText(prompt)
            .setStyle(NotificationCompat.BigTextStyle().bigText(prompt))
            .addAction(replyAction)
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .build()
    }

    private fun postNotification(notification: Notification) {
        val nm = getSystemService(NotificationManager::class.java) ?: return
        nm.notify(NOTIF_ID, notification)
    }

    private fun stopDiscovery() {
        idleStopJob?.cancel()
        idleStopJob = null
        runCatching { pairingMdns?.stop() }
        pairingMdns = null
        runCatching {
            if (multicastLock?.isHeld == true) multicastLock?.release()
        }
        multicastLock = null
    }

    override fun onDestroy() {
        stopDiscovery()
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        const val ACTION_START = "id.kodok.bridge.PAIR_START"
        const val ACTION_STOP = "id.kodok.bridge.PAIR_STOP"
        const val ACTION_RESTART_DISCOVERY = "id.kodok.bridge.PAIR_RESTART_DISCOVERY"
        const val ACTION_SUBMIT_CODE = "id.kodok.bridge.PAIR_SUBMIT_CODE"
        const val KEY_PAIRING_CODE = "pairing_code"
        const val EXTRA_PAIRING_CODE = "extra_code"
        const val EXTRA_HOST = "extra_host"
        const val EXTRA_PORT = "extra_port"
        private const val NOTIF_ID = 4201
        private const val PAIRING_IDLE_TIMEOUT_MS = 5 * 60_000L
    }
}

class PairingReplyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_REPLY) return
        val results = RemoteInput.getResultsFromIntent(intent) ?: return
        val code = PairingLogic.sanitizePairingCode(
            results.getCharSequence(AdbPairingService.KEY_PAIRING_CODE)?.toString().orEmpty(),
        )
        val host = intent.getStringExtra(AdbPairingService.EXTRA_HOST) ?: PairingLogic.LOOPBACK_HOST
        val port = intent.getIntExtra(AdbPairingService.EXTRA_PORT, -1)

        val serviceIntent = Intent(context, AdbPairingService::class.java).apply {
            action = AdbPairingService.ACTION_SUBMIT_CODE
            putExtra(AdbPairingService.EXTRA_PAIRING_CODE, code)
            putExtra(AdbPairingService.EXTRA_HOST, host)
            putExtra(AdbPairingService.EXTRA_PORT, port)
        }
        ContextCompat.startForegroundService(context, serviceIntent)
    }

    companion object {
        const val ACTION_REPLY = "id.kodok.bridge.REMOTE_PAIR_REPLY"
    }
}
