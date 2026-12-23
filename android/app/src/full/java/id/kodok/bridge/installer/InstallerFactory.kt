package id.kodok.bridge.installer

import android.content.Context
import id.kodok.bridge.adb.KodokAdbManager
import kotlinx.coroutines.CoroutineScope
import org.json.JSONObject

object InstallerFactory {
    fun create(
        context: Context,
        scope: CoroutineScope,
        adb: KodokAdbManager,
        emitEvent: (event: String, params: JSONObject) -> Unit,
    ): InstallerController? = InstallerController(context, scope, adb, emitEvent)
}
