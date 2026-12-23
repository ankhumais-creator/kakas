package id.kodok.bridge.installer

import org.json.JSONArray
import org.json.JSONObject

/** Cermin `InstallStagedItem` di shared/rpc.ts. */
data class InstallStagedItem(
    val stageId: String,
    val fileName: String,
    val format: InstallFormat,
    val packageName: String,
    val label: String,
    val versionName: String,
    val versionCode: Long,
    val installedVersionCode: Long?,
    val kind: InstallKind,
    val targetSdk: Int,
    val minSdk: Int,
    val sizeBytes: Long,
    val splitNames: List<String>,
    val obbCount: Int,
    val iconDataUrl: String?,
    val signatureMismatch: Boolean,
    val needsLowSdkBypass: Boolean,
    val warnings: List<String>,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("stageId", stageId)
        put("fileName", fileName)
        put("format", format.rpc)
        put("packageName", packageName)
        put("label", label)
        put("versionName", versionName)
        put("versionCode", versionCode)
        put("installedVersionCode", installedVersionCode ?: JSONObject.NULL)
        put("kind", kind.rpc)
        put("targetSdk", targetSdk)
        put("minSdk", minSdk)
        put("sizeBytes", sizeBytes)
        put("splitNames", JSONArray(splitNames))
        put("obbCount", obbCount)
        put("iconDataUrl", iconDataUrl ?: JSONObject.NULL)
        put("signatureMismatch", signatureMismatch)
        put("needsLowSdkBypass", needsLowSdkBypass)
        put("warnings", JSONArray(warnings))
    }
}

/** Cermin `InstallItemResult` di shared/rpc.ts. */
data class InstallItemResult(
    val stageId: String,
    val packageName: String,
    val ok: Boolean,
    val code: String?,
    val message: String,
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("stageId", stageId)
        put("packageName", packageName)
        put("ok", ok)
        put("code", code ?: JSONObject.NULL)
        put("message", message)
    }
}
