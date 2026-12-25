package id.kodok.bridge.autopilot

import org.json.JSONObject

/**
 * Pro-only features (Autopilot, tiles, firewall, Doze manager). The real implementation lives in the
 * `full` flavor; `lite` has no controller (the factory returns null).
 * Methods returning JSONObject produce the RPC result shape from the contract; validation errors are
 * IllegalArgumentException with an Indonesian message.
 */
interface ProFeaturesController {
    fun autopilotState(): JSONObject
    fun saveProfile(profile: JSONObject): JSONObject
    fun deleteProfile(id: String): JSONObject
    fun saveRule(rule: JSONObject): JSONObject
    fun deleteRule(id: String): JSONObject
    fun saveScript(script: JSONObject): JSONObject
    fun deleteScript(id: String): JSONObject
    fun setTile(slot: Int, profileId: String?, scriptId: String?): JSONObject
    fun setConfig(autoWirelessDebugging: Boolean?, startOnBoot: Boolean?): JSONObject
    suspend fun runNow(ruleId: String): JSONObject
    suspend fun grantSecureSettings(): JSONObject
    suspend fun firewallStatus(): JSONObject
    suspend fun dozeStatus(): JSONObject
    suspend fun dozeAppState(packageName: String): JSONObject

    fun canWriteSecureSettings(): Boolean

    /** A snapshot was undone through `profile.rollback`: forget tile/profile "active" state pointing at it. */
    fun onSnapshotRolledBack(snapshotId: String)

    /** ADB just transitioned into CONNECTED. */
    fun onAdbConnected()
}
