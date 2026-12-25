package id.kodok.bridge.remote

import android.content.Context
import android.content.Intent
import id.kodok.bridge.adb.AdbPairingService
import id.kodok.bridge.adb.AdbState
import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.akses.AksesManager
import id.kodok.bridge.installer.InstallerController
import id.kodok.bridge.installer.InstallerFactory
import id.kodok.bridge.autopilot.AutopilotStore
import id.kodok.bridge.autopilot.ProFeaturesController
import id.kodok.bridge.autopilot.ProFeaturesFactory
import id.kodok.bridge.bridge.DeviceInventoryService
import id.kodok.bridge.bridge.KodokRpcRouter
import id.kodok.bridge.bridge.RemoteTargetController
import id.kodok.bridge.doze.DozeManager
import id.kodok.bridge.firewall.FirewallManager
import id.kodok.bridge.snapshot.ProfileExecutor
import id.kodok.bridge.snapshot.SnapshotStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.concurrent.CopyOnWriteArraySet

class KodokBridgeRuntime private constructor(context: Context) {

    data class EventListener(
        val onEvent: (String) -> Unit,
    )

    private val appContext = context.applicationContext
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    val adbManager = KodokAdbManager.getInstance(appContext)
    val snapshotStore = SnapshotStore(appContext)
    val inventoryService = DeviceInventoryService(appContext, adbManager)
    val autopilotStore = AutopilotStore(appContext)
    val firewallManager = FirewallManager(adbManager)
    val dozeManager = DozeManager(adbManager)
    val profileExecutor = ProfileExecutor(
        adb = adbManager,
        store = snapshotStore,
        firewall = firewallManager,
        doze = dozeManager,
        autopilotStore = autopilotStore,
    )

    private val eventListeners = CopyOnWriteArraySet<EventListener>()

    @Volatile
    private var webSourceProvider: (() -> String)? = null

    @Volatile
    private var pairingStarter: (() -> Unit)? = null

    val proFeatures: ProFeaturesController? = ProFeaturesFactory.create(
        context = appContext,
        scope = scope,
        adb = adbManager,
        snapshotStore = snapshotStore,
        inventoryService = inventoryService,
        profileExecutor = profileExecutor,
        autopilotStore = autopilotStore,
        firewall = firewallManager,
        doze = dozeManager,
        emitEvent = { event, params -> emitEvent(event, params) },
    )

    val installer: InstallerController? = InstallerFactory.create(
        context = appContext,
        scope = scope,
        adb = adbManager,
        emitEvent = { event, params -> emitEvent(event, params) },
    )

    val akses = AksesManager(
        context = appContext,
        scope = scope,
        adb = adbManager,
        emitChanged = { emitEvent("akses.changed", JSONObject()) },
    )

    /** Mode HP Lain. */
    val remoteTargets: RemoteTargetController? = RemoteTargetController(
        context = appContext,
        scope = scope,
        emitEvent = { event, params -> emitEvent(event, params) },
    )

    val rpcRouter: KodokRpcRouter = KodokRpcRouter(
        context = appContext,
        scope = scope,
        adb = adbManager,
        snapshotStore = snapshotStore,
        inventoryService = inventoryService,
        profileExecutor = profileExecutor,
        proFeatures = proFeatures,
        installer = installer,
        akses = akses,
        remoteTargets = remoteTargets,
        getWebSourceInfo = {
            webSourceProvider?.invoke() ?: readDefaultWebSource()
        },
        onRequestStartPairingService = {
            val starter = pairingStarter
            if (starter != null) {
                starter()
            } else {
                val intent = Intent(appContext, AdbPairingService::class.java).apply {
                    action = AdbPairingService.ACTION_START
                }
                appContext.startForegroundService(intent)
            }
        },
        emitEvent = { event, params ->
            emitEvent(event, params)
        },
    )

    init {
        scope.launch {
            var wasConnected = false
            adbManager.status.collect {
                val nowConnected = it.state == AdbState.CONNECTED
                if (nowConnected && !wasConnected) {
                    firewallManager.invalidate()
                    proFeatures?.onAdbConnected()
                    akses.ensureRunning()
                }
                wasConnected = nowConnected
                dispatchLocalListeners(buildEventPayload("adb.stateChanged", rpcRouter.buildStatusJson()))
            }
        }
    }

    fun attachUiCallbacks(
        getWebSource: () -> String,
        startPairing: () -> Unit,
    ) {
        webSourceProvider = getWebSource
        pairingStarter = startPairing
    }

    fun detachUiCallbacks() {
        webSourceProvider = null
        pairingStarter = null
    }

    fun registerListener(listener: EventListener) {
        eventListeners.add(listener)
    }

    fun unregisterListener(listener: EventListener) {
        eventListeners.remove(listener)
    }

    fun emitEvent(event: String, params: JSONObject) {
        val payload = buildEventPayload(event, params)
        dispatchLocalListeners(payload)
    }

    private fun dispatchLocalListeners(payload: String) {
        for (listener in eventListeners) {
            runCatching { listener.onEvent(payload) }
        }
    }

    private fun buildEventPayload(event: String, params: JSONObject): String {
        return JSONObject().apply {
            put("jsonrpc", "2.0")
            put("event", event)
            put("params", params)
        }.toString()
    }

    private fun readDefaultWebSource(): String {
        val prefs = appContext.getSharedPreferences("kodok_ui", Context.MODE_PRIVATE)
        return if (prefs.getString("web_source", "bundled") == "lan") "lan" else "bundled"
    }

    companion object {
        @Volatile
        private var instance: KodokBridgeRuntime? = null

        fun getInstance(context: Context): KodokBridgeRuntime {
            return instance ?: synchronized(this) {
                instance ?: KodokBridgeRuntime(context).also { instance = it }
            }
        }
    }
}
