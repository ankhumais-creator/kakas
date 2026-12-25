package id.kodok.bridge

import id.kodok.bridge.autopilot.AutopilotAction
import id.kodok.bridge.autopilot.AutopilotCodec
import id.kodok.bridge.autopilot.AutopilotStore
import id.kodok.bridge.autopilot.AutopilotTrigger
import id.kodok.bridge.safety.ProfileOp
import id.kodok.bridge.safety.SafetyGuard
import id.kodok.bridge.snapshot.ProfileSnapshot
import id.kodok.bridge.snapshot.SnapshotJson
import id.kodok.bridge.snapshot.FirewallSnapshotEntry
import id.kodok.bridge.snapshot.DozeSnapshotEntry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.time.ZoneId

class Fase3SafetyAndStoreTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private fun storeFile() = File(tmp.root, "autopilot.json")

    private fun op(pkg: String = "com.foo.app") =
        JSONObject().put("type", "set_network_blocked").put("packageName", pkg).put("blocked", true)

    private fun profileInput(name: String = "Fokus", ops: List<JSONObject> = listOf(op())) =
        JSONObject().put("name", name).put("operations", JSONArray(ops))

    private fun expectIae(block: () -> Unit) {
        try {
            block()
            fail("expected IllegalArgumentException")
        } catch (e: IllegalArgumentException) {
            assertTrue(e.message!!.isNotBlank())
        }
    }

    // ---- SafetyGuard ----

    @Test
    fun newOpsParse() {
        val a = SafetyGuard.parseOperation(op())
        assertEquals(ProfileOp.SetNetworkBlocked("com.foo.app", true), a)
        val b = SafetyGuard.parseOperation(
            JSONObject().put("type", "set_doze_whitelist").put("packageName", "com.foo.app").put("exempt", false),
        )
        assertEquals(ProfileOp.SetDozeWhitelist("com.foo.app", false), b)
        // missing flag is not silently treated as false
        assertNull(SafetyGuard.parseOperation(JSONObject().put("type", "set_network_blocked").put("packageName", "com.foo.app")))
    }

    @Test
    fun networkBlockRejectsProtectedSelfAndShell_unblockAlwaysAllowed() {
        val dynamic = setOf("com.mi.android.globallauncher")
        val protectedPkgs = listOf(
            "id.kodok.bridge", "id.kodok.lite", "com.android.shell", "android", "com.android.systemui",
            "com.android.phone", "com.android.networkstack.tethering", "com.google.android.gms",
            "com.xiaomi.finddevice", "com.mi.android.globallauncher",
        )
        for (p in protectedPkgs) {
            assertFalse(p, SafetyGuard.validate(ProfileOp.SetNetworkBlocked(p, true), dynamic).allowed)
            if (p != "android") assertTrue(p, SafetyGuard.validate(ProfileOp.SetNetworkBlocked(p, false), dynamic).allowed)
        }
        assertTrue(SafetyGuard.validate(ProfileOp.SetNetworkBlocked("com.foo.app", true), dynamic).allowed)
        assertFalse(SafetyGuard.validate(ProfileOp.SetNetworkBlocked("not a pkg", false), dynamic).allowed)
        assertTrue(SafetyGuard.validate(ProfileOp.SetDozeWhitelist("com.android.systemui", true), dynamic).allowed)
        assertFalse(SafetyGuard.validate(ProfileOp.SetDozeWhitelist("bad", true), dynamic).allowed)
    }

    // ---- AutopilotStore ----

    @Test
    fun storeRoundTripAndAtomicFile() {
        val store = AutopilotStore(storeFile())
        val p = store.saveProfile(profileInput()).profiles.single()
        store.saveRule(
            JSONObject()
                .put("name", "Malam").put("enabled", true)
                .put("trigger", JSONObject().put("type", "time").put("hour", 22).put("minute", 30).put("days", JSONArray(listOf(1, 3))))
                .put("action", JSONObject().put("type", "apply_profile").put("profileId", p.id)),
        )
        store.setTile(2, p.id)
        store.setConfig(autoWirelessDebugging = true, startOnBoot = null)
        store.setBlocked("com.foo.app", true)
        store.setProfileSnapshot(p.id, "snap_1")

        assertFalse(File(tmp.root, "autopilot.json.tmp").exists())
        val reloaded = AutopilotStore(storeFile()).snapshot()
        assertEquals(store.snapshot().rules, reloaded.rules)
        assertEquals(listOf(null, p.id, null), reloaded.tiles)
        assertTrue(reloaded.config.autoWirelessDebugging)
        assertTrue(reloaded.config.startOnBoot)
        assertEquals(setOf("com.foo.app"), reloaded.blockedPackages)
        assertEquals(mapOf(p.id to "snap_1"), reloaded.profileSnapshots)
        assertEquals(p.name, reloaded.profiles.single().name)
        assertEquals(1, reloaded.profiles.single().operations.size)
        assertEquals(AutopilotTrigger.Time(22, 30, listOf(1, 3)), reloaded.rules.single().trigger)

        val state = AutopilotCodec.stateJson(reloaded, 0L, ZoneId.of("UTC"), true, false, true)
        assertEquals(3, state.getJSONArray("tiles").length())
        assertTrue(state.getJSONArray("tiles").getJSONObject(1).getBoolean("active"))
        assertTrue(state.getJSONArray("rules").getJSONObject(0).getLong("nextFireAt") > 0)
    }

    @Test
    fun deleteProfileDisablesRulesAndClearsTiles() {
        val store = AutopilotStore(storeFile())
        val p = store.saveProfile(profileInput()).profiles.single()
        store.saveRule(
            JSONObject().put("name", "R").put("enabled", true)
                .put("trigger", JSONObject().put("type", "charging").put("state", "start"))
                .put("action", JSONObject().put("type", "apply_profile").put("profileId", p.id)),
        )
        store.setTile(1, p.id)
        store.setProfileSnapshot(p.id, "s")
        val after = store.deleteProfile(p.id)
        assertFalse(after.rules.single().enabled)
        assertEquals(listOf<String?>(null, null, null), after.tiles)
        assertTrue(after.profileSnapshots.isEmpty())
    }

    @Test
    fun scriptsRunScriptRulesAndTilesRoundTrip() {
        val store = AutopilotStore(storeFile())
        val s = store.saveScript(JSONObject().put("name", "Bersih").put("body", "echo a\r\necho b")).scripts.single()
        assertEquals("echo a\necho b", s.body)
        val holed = store.saveScript(JSONObject().put("name", "Isian").put("body", "pm clear <paket>")).scripts.last()
        assertFalse(AutopilotCodec.hasPlaceholder("cat <a >b"))

        fun rule(scriptId: String, enabled: Boolean = true) = JSONObject()
            .put("name", "R").put("enabled", enabled)
            .put("trigger", JSONObject().put("type", "charging").put("state", "start"))
            .put("action", JSONObject().put("type", "run_script").put("scriptId", scriptId))
        expectIae { store.saveRule(rule("missing")) }
        expectIae { store.saveRule(rule(holed.id)) }
        expectIae { store.saveScript(JSONObject().put("name", "N").put("body", "a\u0000b")) }
        expectIae { store.saveScript(JSONObject().put("name", "N").put("body", "x".repeat(8001))) }
        store.saveRule(rule(s.id))
        expectIae { store.setTile(1, "p", s.id) }
        store.setTile(2, null, s.id)

        val reloaded = AutopilotStore(storeFile()).snapshot()
        assertEquals(store.snapshot().scripts, reloaded.scripts)
        assertEquals(AutopilotAction.RunScript(s.id), reloaded.rules.single().action)
        val tile = AutopilotCodec.stateJson(reloaded, 0L, ZoneId.of("UTC"), false, false, true)
            .getJSONArray("tiles").getJSONObject(1)
        assertEquals(s.id, tile.getString("scriptId"))
        assertTrue(tile.isNull("profileId"))
        assertFalse(tile.getBoolean("active"))

        val after = store.deleteScript(s.id)
        assertFalse(after.rules.single().enabled)
        assertEquals(listOf<String?>(null, null, null), after.tiles)
    }

    @Test
    fun oldAutopilotJsonWithoutScriptsStillParses() {
        val old = JSONObject(
            """{"version":1,"profiles":[],"rules":[{"id":"r1","name":"R","enabled":true,
               "trigger":{"type":"charging","state":"start"},"action":{"type":"apply_profile","profileId":"p"}}],
               "tiles":["p",null,null]}""",
        )
        val data = AutopilotCodec.dataFromJson(old)
        assertTrue(data.scripts.isEmpty())
        assertEquals(AutopilotAction.ApplyProfile("p"), data.rules.single().action)
        assertEquals("p", data.tiles.first())
    }

    @Test
    fun clearSnapshotRemovesMappings() {
        val store = AutopilotStore(storeFile())
        store.setProfileSnapshot("a", "s1")
        store.setProfileSnapshot("b", "s2")
        assertEquals(mapOf("b" to "s2"), store.clearSnapshot("s1").profileSnapshots)
    }

    @Test
    fun corruptPrimaryFileRecoversFromBackupAndPreservesCorruptCopy() {
        val f = storeFile()
        val store = AutopilotStore(f)
        store.saveProfile(profileInput(name = "Kesatu"))
        // Second write creates .bak of the first valid file
        store.saveProfile(profileInput(name = "Kedua"))
        assertTrue(File(tmp.root, "autopilot.json.bak").exists())

        f.writeText("{not valid json!!!")
        val recovered = AutopilotStore(f).snapshot()
        assertEquals(1, recovered.profiles.size)
        assertEquals("Kesatu", recovered.profiles.single().name)
        assertTrue(tmp.root.listFiles().orEmpty().any { it.name.startsWith("autopilot.json.corrupt.") })
    }

    @Test
    fun autopilotCodecFiltersInvalidBlockedPackages() {
        val json = JSONObject().put(
            "blockedPackages",
            JSONArray(listOf("com.valid.app", "bad; rm -rf /", "invalid", "com.another.app")),
        )
        val parsed = AutopilotCodec.dataFromJson(json)
        assertEquals(setOf("com.valid.app", "com.another.app"), parsed.blockedPackages)
    }

    @Test
    fun validationFailures() {
        val store = AutopilotStore(storeFile())
        expectIae { store.saveProfile(profileInput(name = "")) }
        expectIae { store.saveProfile(profileInput(name = "x".repeat(41))) }
        expectIae { store.saveProfile(profileInput(ops = emptyList())) }
        expectIae { store.saveProfile(profileInput(ops = listOf(JSONObject().put("type", "nope")))) }
        expectIae { store.saveProfile(profileInput(ops = listOf(op("com.android.systemui")))) }
        expectIae { store.saveProfile(profileInput(ops = List(301) { op() })) }
        val p = store.saveProfile(profileInput()).profiles.single()

        fun rule(trigger: JSONObject, profileId: String = p.id) = JSONObject()
            .put("name", "R").put("enabled", true).put("trigger", trigger)
            .put("action", JSONObject().put("type", "apply_profile").put("profileId", profileId))
        fun time(h: Int, m: Int, days: List<Int>) =
            JSONObject().put("type", "time").put("hour", h).put("minute", m).put("days", JSONArray(days))

        expectIae { store.saveRule(rule(time(24, 0, emptyList()))) }
        expectIae { store.saveRule(rule(time(10, 60, emptyList()))) }
        expectIae { store.saveRule(rule(time(10, 0, listOf(0)))) }
        expectIae { store.saveRule(rule(time(10, 0, listOf(8)))) }
        expectIae { store.saveRule(rule(time(10, 0, listOf(2, 2)))) }
        expectIae { store.saveRule(rule(JSONObject().put("type", "battery_below").put("percent", 4))) }
        expectIae { store.saveRule(rule(JSONObject().put("type", "battery_below").put("percent", 96))) }
        expectIae { store.saveRule(rule(JSONObject().put("type", "charging").put("state", "maybe"))) }
        expectIae { store.saveRule(rule(time(10, 0, emptyList()), profileId = "missing")) }
        expectIae { store.setTile(4, p.id) }
        expectIae { store.setTile(1, "missing") }
        // nothing invalid was persisted
        assertTrue(store.snapshot().rules.isEmpty())
        assertNotNull(AutopilotAction.ApplyProfile("x"))
    }

    // ---- snapshots ----

    @Test
    fun oldSnapshotJsonWithoutNewListsStillParses() {
        val old = """
            {"snapshotId":"snap_1","profileId":"strict","profileName":"Old","createdAt":123,
             "packages":[{"packageName":"com.a","wasEnabled":true}],
             "settings":[],"buckets":[],"appOps":[]}
        """.trimIndent()
        val s = SnapshotJson.parse(JSONObject(old))
        assertEquals("snap_1", s.snapshotId)
        assertTrue(s.firewall.isEmpty())
        assertTrue(s.doze.isEmpty())
        assertEquals(1, s.packages.size)
    }

    @Test
    fun snapshotJsonRoundTripKeepsFirewallAndDoze() {
        val s = ProfileSnapshot(
            snapshotId = "snap_2", profileId = "firewall", profileName = "FW", createdAt = 1,
            packages = emptyList(), settings = emptyList(),
            firewall = listOf(FirewallSnapshotEntry("com.foo", true)),
            doze = listOf(DozeSnapshotEntry("com.bar", false)),
        )
        val back = SnapshotJson.parse(SnapshotJson.toJson(s))
        assertEquals(s, back)
    }
}
