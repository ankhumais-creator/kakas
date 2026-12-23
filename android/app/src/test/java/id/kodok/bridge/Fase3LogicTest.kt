package id.kodok.bridge

import id.kodok.bridge.autopilot.AutopilotLogic
import id.kodok.bridge.autopilot.AutopilotTrigger
import id.kodok.bridge.doze.DozeLogic
import id.kodok.bridge.firewall.FirewallBackend
import id.kodok.bridge.firewall.FirewallLogic
import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class Fase3LogicTest {

    private val zone = ZoneId.of("Asia/Jakarta")

    private fun at(y: Int, mo: Int, d: Int, h: Int, mi: Int, s: Int = 0): Long =
        ZonedDateTime.of(y, mo, d, h, mi, s, 0, zone).toInstant().toEpochMilli()

    // 2026-12-17 is a Thursday (ISO 4)
    @Test
    fun nextFireAt_laterToday() {
        val now = at(2026, 12, 17, 8, 0)
        val t = AutopilotTrigger.Time(22, 0, emptyList())
        assertEquals(at(2026, 12, 17, 22, 0), AutopilotLogic.nextFireAt(t, now, zone))
    }

    @Test
    fun nextFireAt_alreadyPassedGoesTomorrow() {
        val now = at(2026, 12, 17, 23, 0)
        val t = AutopilotTrigger.Time(22, 0, emptyList())
        assertEquals(at(2026, 12, 18, 22, 0), AutopilotLogic.nextFireAt(t, now, zone))
    }

    @Test
    fun nextFireAt_dayFilterWrapsToNextWeek() {
        val now = at(2026, 12, 17, 23, 0) // Thursday, only Thursday allowed -> next Thursday
        val t = AutopilotTrigger.Time(7, 0, listOf(4))
        assertEquals(at(2026, 12, 24, 7, 0), AutopilotLogic.nextFireAt(t, now, zone))
        // Monday-only from Thursday -> 2026-12-21
        assertEquals(at(2026, 12, 21, 7, 0), AutopilotLogic.nextFireAt(AutopilotTrigger.Time(7, 0, listOf(1)), now, zone))
    }

    @Test
    fun nextFireAt_exactlyNowIsNextOccurrence() {
        val now = at(2026, 12, 17, 22, 0)
        val t = AutopilotTrigger.Time(22, 0, emptyList())
        assertEquals(at(2026, 12, 18, 22, 0), AutopilotLogic.nextFireAt(t, now, zone))
        // one second earlier still fires today
        assertEquals(now, AutopilotLogic.nextFireAt(t, now - 1000, zone))
    }

    @Test
    fun battery_crossBelowFiresOnceAndStaysQuiet() {
        var armed = AutopilotLogic.batteryInitialArmed(level = 30, percent = 20)
        assertTrue(armed)
        var s = AutopilotLogic.batteryStep(armed, 21, false, 20)
        assertFalse(s.fire); armed = s.armed
        s = AutopilotLogic.batteryStep(armed, 19, false, 20)
        assertTrue(s.fire); assertFalse(s.armed); armed = s.armed
        s = AutopilotLogic.batteryStep(armed, 18, false, 20)
        assertFalse(s.fire); assertFalse(s.armed); armed = s.armed
        // 21 is above percent but below percent+2: still disarmed
        s = AutopilotLogic.batteryStep(armed, 21, false, 20)
        assertFalse(s.armed)
        // re-arm at percent + 2
        s = AutopilotLogic.batteryStep(armed, 22, false, 20)
        assertTrue(s.armed); assertFalse(s.fire); armed = s.armed
        assertTrue(AutopilotLogic.batteryStep(armed, 19, false, 20).fire)
    }

    @Test
    fun battery_chargerRearmsAndCreatedBelowDoesNotFire() {
        val armed = AutopilotLogic.batteryInitialArmed(level = 10, percent = 20)
        assertFalse(armed)
        assertFalse(AutopilotLogic.batteryStep(armed, 9, false, 20).fire)
        val charging = AutopilotLogic.batteryStep(armed, 10, true, 20)
        assertTrue(charging.armed); assertFalse(charging.fire)
        assertTrue(AutopilotLogic.batteryStep(charging.armed, 10, false, 20).fire)
    }

    @Test
    fun chargingDebounce_30s() {
        assertTrue(AutopilotLogic.chargingDebounceAllows(null, 1000))
        assertFalse(AutopilotLogic.chargingDebounceAllows(1000, 20_000))
        assertTrue(AutopilotLogic.chargingDebounceAllows(1000, 31_000))
    }

    @Test
    fun serviceRunPolicy() {
        assertTrue(AutopilotLogic.shouldServiceRun(1, 0, FirewallBackend.NETPOLICY))
        assertTrue(AutopilotLogic.shouldServiceRun(0, 2, FirewallBackend.UNKNOWN))
        assertTrue(AutopilotLogic.shouldServiceRun(0, 2, FirewallBackend.CHAIN3))
        assertFalse(AutopilotLogic.shouldServiceRun(0, 2, FirewallBackend.NETPOLICY))
        assertFalse(AutopilotLogic.shouldServiceRun(0, 0, FirewallBackend.CHAIN3))
    }

    @Test
    fun firewallBackendSelection() {
        val conn = "usage:\n  set-chain3-enabled\n  set-package-networking-enabled [true|false] [package]"
        val np = "  add restrict-background-denylist UID\n"
        assertEquals(FirewallBackend.CHAIN3, FirewallLogic.selectBackend(conn, np, 34))
        // chain3 command present but SDK too old -> falls through to netpolicy
        assertEquals(FirewallBackend.NETPOLICY, FirewallLogic.selectBackend(conn, np, 33))
        assertEquals(FirewallBackend.NETPOLICY, FirewallLogic.selectBackend("", "restrict-background-blacklist", 30))
        assertEquals("blacklist", FirewallLogic.netpolicyListName("restrict-background-blacklist"))
        assertEquals("denylist", FirewallLogic.netpolicyListName(np))
        assertEquals(FirewallBackend.UNSUPPORTED, FirewallLogic.selectBackend("", "", 35))
    }

    @Test
    fun firewallUidParsing_exactMatchOnly() {
        val out = "package:com.foo.bar uid:10200\npackage:com.foo uid:10199\n"
        assertEquals(10199, FirewallLogic.parseUid(out, "com.foo"))
        assertEquals(10200, FirewallLogic.parseUid(out, "com.foo.bar"))
        assertNull(FirewallLogic.parseUid("package:com.foo.bar uid:10200\n", "com.foo"))
        assertNull(FirewallLogic.parseUid("", "com.foo"))
    }

    @Test
    fun netpolicyUidAndChain3StateParsing() {
        assertEquals(setOf(10123, 10124), FirewallLogic.parseNetpolicyUids("Restrict background denylisted UIDs: 10123 10124 \n"))
        assertTrue(FirewallLogic.parseNetpolicyUids("Restrict background denylisted UIDs: none\n").isEmpty())
        assertTrue(FirewallLogic.isChain3Blocked("Package com.foo networking enabled: false"))
        assertFalse(FirewallLogic.isChain3Blocked("Package com.foo networking enabled: true"))
    }

    @Test
    fun dozeWhitelistParsing() {
        val out = "system-excidle,com.android.sys,1000\nsystem,com.google.gms,10010\nuser,com.foo,10123\nuser,com.bar,10124\n\ngarbage\n"
        val w = DozeLogic.parseWhitelist(out)
        assertEquals(listOf("com.foo", "com.bar"), w.user)
        assertEquals(listOf("com.android.sys", "com.google.gms"), w.system)
    }

    @Test
    fun dozeAppOpsAndBucketParsing() {
        assertEquals("ignore", DozeLogic.parseRunAnyInBackground("RUN_ANY_IN_BACKGROUND: ignore; time=+3d ago"))
        assertEquals("allow", DozeLogic.parseRunAnyInBackground("RUN_ANY_IN_BACKGROUND: allow"))
        assertEquals("allow", DozeLogic.parseRunAnyInBackground("No operations.\n"))
        assertNull(DozeLogic.parseRunAnyInBackground(""))
        assertEquals("restricted", DozeLogic.bucketName(DozeLogic.parseBucketCode("45\n")))
        assertEquals("never", DozeLogic.bucketName(50))
        assertEquals("working_set", DozeLogic.bucketName(20))
        assertNull(DozeLogic.bucketName(99))
        assertEquals("cmd deviceidle whitelist +com.foo", DozeLogic.whitelistCommand("com.foo", true))
        assertEquals("cmd deviceidle whitelist -com.foo", DozeLogic.whitelistCommand("com.foo", false))
    }
}
