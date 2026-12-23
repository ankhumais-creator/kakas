package id.kodok.bridge.autopilot

import android.content.Context
import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.bridge.DeviceInventoryService
import id.kodok.bridge.doze.DozeManager
import id.kodok.bridge.firewall.FirewallManager
import id.kodok.bridge.snapshot.ProfileExecutor
import id.kodok.bridge.snapshot.SnapshotStore
import kotlinx.coroutines.CoroutineScope
import org.json.JSONObject

object ProFeaturesFactory {
    fun create(
        context: Context,
        scope: CoroutineScope,
        adb: KodokAdbManager,
        snapshotStore: SnapshotStore,
        inventoryService: DeviceInventoryService,
        profileExecutor: ProfileExecutor,
        autopilotStore: AutopilotStore,
        firewall: FirewallManager,
        doze: DozeManager,
        emitEvent: (event: String, params: JSONObject) -> Unit,
    ): ProFeaturesController? = FullProFeatures(
        context = context.applicationContext,
        scope = scope,
        adb = adb,
        snapshotStore = snapshotStore,
        inventoryService = inventoryService,
        profileExecutor = profileExecutor,
        store = autopilotStore,
        firewall = firewall,
        doze = doze,
        emitEvent = emitEvent,
    )
}
