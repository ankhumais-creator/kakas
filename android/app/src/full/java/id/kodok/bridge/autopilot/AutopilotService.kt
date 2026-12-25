package id.kodok.bridge.autopilot

import android.app.Notification
import android.app.NotificationManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.BatteryManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import androidx.core.content.ContextCompat
import id.kodok.bridge.remote.KodokBridgeRuntime
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

class AutopilotService : Service() {

    private var startupJob: Job? = null
    private var receiver: BroadcastReceiver? = null
    private var wifiCallback: ConnectivityManager.NetworkCallback? = null
    @Volatile
    private var firewallReappliedAfterBoot = false

    /** ruleId -> (percent, armed) */
    private val batteryStates = mutableMapOf<String, Pair<Int, Boolean>>()
    private val lastChargingFire = mutableMapOf<String, Long>()

    private val runtime get() = KodokBridgeRuntime.getInstance(applicationContext)
    private val pro get() = runtime.proFeatures as? FullProFeatures

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        running = true
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        AutopilotNotifications.ensureChannels(this)
        val ruleCount = runtime.autopilotStore.snapshot().rules.count { it.enabled }
        startForegroundCompat(AutopilotNotifications.buildServiceNotification(this, ruleCount))

        val p = pro
        if (p == null || !(p.shouldServiceRun() || runtime.akses.pending)) {
            AutopilotAlarms.scheduleAll(this, emptyList())
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        if (intent?.action == ACTION_FIRE_RULE) {
            val ruleId = intent.getStringExtra(AutopilotAlarms.EXTRA_RULE_ID)
            if (ruleId != null) {
                runtime.scope.launch {
                    withWakeLock("kodok:autopilot_alarm") { p.fireRule(ruleId) }
                }
            }
        }

        val data = runtime.autopilotStore.snapshot()
        AutopilotAlarms.scheduleAll(this, data.rules)
        registerReceiverOnce()
        registerWifiCallbackOnce()
        syncBatteryStates(data)

        if (startupJob == null && !firewallReappliedAfterBoot) {
            startupJob = runtime.scope.launch {
                waitForWifi(p)
                if (p.isWifiConnected()) {
                    tryConnectAndReapply(p)
                }
            }
        }
        return START_STICKY
    }

    private suspend fun tryConnectAndReapply(p: FullProFeatures) {
        withWakeLock("kodok:autopilot_boot") {
            p.connectAdbForAutomation()
            runCatching {
                p.reapplyFirewall()
                if (runtime.adbManager.isConnected) {
                    firewallReappliedAfterBoot = true
                }
            }.onFailure { Log.w(TAG, "Firewall re-apply gagal: ${it.message}") }
            if (runtime.akses.pending) {
                runtime.akses.startIfPending()
                // Kalau layanan ini hidup cuma buat menyalakan Akses aplikasi, tugasnya selesai.
                sync(this@AutopilotService, false)
            }
        }
    }

    private suspend fun <T> withWakeLock(tag: String, block: suspend () -> T): T {
        val pm = getSystemService(PowerManager::class.java)
        val wl = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, tag)?.apply {
            setReferenceCounted(false)
            // Sambung ADB (20 dtk) + skrip paling lama 2 menit; dilepas begitu selesai.
            runCatching { acquire(150_000L) }
        }
        return try {
            block()
        } finally {
            runCatching { if (wl != null && wl.isHeld) wl.release() }
        }
    }

    private fun registerWifiCallbackOnce() {
        if (wifiCallback != null) return
        val cm = getSystemService(ConnectivityManager::class.java) ?: return
        val req = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .build()
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                if (firewallReappliedAfterBoot) return
                val p = pro ?: return
                runtime.scope.launch {
                    if (!firewallReappliedAfterBoot) {
                        tryConnectAndReapply(p)
                    }
                }
            }
        }
        runCatching {
            cm.registerNetworkCallback(req, cb)
            wifiCallback = cb
        }
    }

    private fun unregisterWifiCallback() {
        val cb = wifiCallback ?: return
        val cm = getSystemService(ConnectivityManager::class.java) ?: return
        runCatching { cm.unregisterNetworkCallback(cb) }
        wifiCallback = null
    }

    private suspend fun waitForWifi(p: FullProFeatures) {
        var waited = 0L
        while (waited < 60_000L && !p.isWifiConnected()) {
            delay(2_000L)
            waited += 2_000L
        }
    }

    private fun startForegroundCompat(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(AutopilotNotifications.SERVICE_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(AutopilotNotifications.SERVICE_ID, notification)
        }
    }

    // ---- battery / charging triggers ----

    private fun currentBattery(): Pair<Int, Boolean>? {
        val i = registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return null
        return parseBattery(i)
    }

    private fun parseBattery(i: Intent): Pair<Int, Boolean>? {
        val level = i.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = i.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
        if (level < 0 || scale <= 0) return null
        val status = i.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
        val charging = i.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0 ||
            status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL
        return (level * 100 / scale) to charging
    }

    @Synchronized
    private fun syncBatteryStates(data: AutopilotData) {
        val batteryRules = data.rules.filter { it.enabled && it.trigger is AutopilotTrigger.BatteryBelow }
        batteryStates.keys.retainAll(batteryRules.map { it.id }.toSet())
        val (level, _) = currentBattery() ?: return
        for (r in batteryRules) {
            val percent = (r.trigger as AutopilotTrigger.BatteryBelow).percent
            val st = batteryStates[r.id]
            if (st == null || st.first != percent) {
                batteryStates[r.id] = percent to AutopilotLogic.batteryInitialArmed(level, percent)
            }
        }
    }

    private fun registerReceiverOnce() {
        if (receiver != null) return
        val r = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                runCatching { handleBroadcast(intent) }
                    .onFailure { Log.w(TAG, "Pemicu baterai/pengisian gagal: ${it.message}") }
            }
        }
        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_BATTERY_CHANGED)
            addAction(Intent.ACTION_POWER_CONNECTED)
            addAction(Intent.ACTION_POWER_DISCONNECTED)
        }
        ContextCompat.registerReceiver(this, r, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
        receiver = r
    }

    @Synchronized
    private fun handleBroadcast(intent: Intent) {
        val p = pro ?: return
        val data = runtime.autopilotStore.snapshot()
        when (intent.action) {
            Intent.ACTION_BATTERY_CHANGED -> {
                val (level, charging) = parseBattery(intent) ?: return
                for (r in data.rules) {
                    val t = r.trigger as? AutopilotTrigger.BatteryBelow ?: continue
                    if (!r.enabled) continue
                    val st = batteryStates[r.id]
                    if (st == null || st.first != t.percent) {
                        batteryStates[r.id] = t.percent to AutopilotLogic.batteryInitialArmed(level, t.percent)
                        continue
                    }
                    val step = AutopilotLogic.batteryStep(st.second, level, charging, t.percent)
                    batteryStates[r.id] = t.percent to step.armed
                    if (step.fire) runtime.scope.launch { withWakeLock("kodok:autopilot_battery") { p.runRule(r) } }
                }
            }
            Intent.ACTION_POWER_CONNECTED, Intent.ACTION_POWER_DISCONNECTED -> {
                val start = intent.action == Intent.ACTION_POWER_CONNECTED
                val now = System.currentTimeMillis()
                if (start) {
                    // Plugging in re-arms every battery rule.
                    for ((id, st) in batteryStates.toMap()) batteryStates[id] = st.first to true
                }
                for (r in data.rules) {
                    val t = r.trigger as? AutopilotTrigger.Charging ?: continue
                    if (!r.enabled || t.start != start) continue
                    if (!AutopilotLogic.chargingDebounceAllows(lastChargingFire[r.id], now)) continue
                    lastChargingFire[r.id] = now
                    runtime.scope.launch { withWakeLock("kodok:autopilot_charging") { p.runRule(r) } }
                }
            }
        }
    }

    override fun onDestroy() {
        running = false
        receiver?.let { runCatching { unregisterReceiver(it) } }
        receiver = null
        unregisterWifiCallback()
        startupJob?.cancel()
        startupJob = null
        super.onDestroy()
    }

    companion object {
        const val ACTION_SYNC = "id.kodok.bridge.AUTOPILOT_SYNC"
        const val ACTION_FIRE_RULE = "id.kodok.bridge.AUTOPILOT_FIRE_RULE"
        private const val TAG = "KodokAutopilot"

        @Volatile
        var running: Boolean = false
            private set

        /** Start/refresh the service when it should run; ask a running service to re-evaluate (and maybe stop). */
        fun sync(context: Context, shouldRun: Boolean) {
            if (!shouldRun && !running) return
            runCatching {
                context.startForegroundService(
                    Intent(context, AutopilotService::class.java).apply { action = ACTION_SYNC },
                )
            }.onFailure { Log.w(TAG, "Autopilot service tidak bisa dimulai: ${it.message}") }
        }

        fun cancelNotifications(context: Context) {
            context.getSystemService(NotificationManager::class.java)?.cancel(AutopilotNotifications.SERVICE_ID)
        }
    }
}
