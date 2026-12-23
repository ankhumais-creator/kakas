package id.kodok.bridge

import id.kodok.bridge.diag.DumpsysParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DumpsysParserTest {

    @Test
    fun parsesMeminfoAccurately() {
        val sample = """
            MemTotal:        8000000 kB
            MemFree:          512000 kB
            MemAvailable:    3200000 kB
        """.trimIndent()
        val stats = DumpsysParser.parseProcMeminfo(sample)
        assertEquals(7812, stats.totalMb)
        assertEquals(3125, stats.availableMb)
        assertEquals(4687, stats.usedMb)
    }

    @Test
    fun parsesBatteryDumpsys() {
        val sample = """
            Current Battery Service state:
              AC powered: false
              USB powered: true
              status: 2
              level: 78
              scale: 100
              voltage: 4120
              temperature: 342
        """.trimIndent()
        val stats = DumpsysParser.parseBatteryDumpsys(sample)
        assertEquals(78, stats.level)
        assertEquals("Charging", stats.status)
        assertEquals(34.2, stats.tempC, 0.01)
        assertEquals(4120, stats.voltageMv)
    }

    @Test
    fun parsesThermalGracefullyWhenPartial() {
        val emptyThermal = DumpsysParser.parseThermalDumpsys("service thermalservice not found")
        assertEquals("NONE", emptyThermal.status)
        assertNull(emptyThermal.maxTempC)

        val realThermal = DumpsysParser.parseThermalDumpsys(
            """
            Current Thermal Status: 1
            HAL Ready: true
            Temperature{mValue=36.4, mType=3, mName=skin, mStatus=0}
            Temperature{mValue=41.2, mType=0, mName=cpu0, mStatus=1}
            """.trimIndent(),
        )
        assertEquals("LIGHT", realThermal.status)
        assertEquals(41.2, realThermal.maxTempC!!, 0.01)
    }

    @Test
    fun detectsMiuiSecurityError() {
        assertTrue(
            DumpsysParser.detectMiuiSecurityBlock(
                "java.lang.SecurityException: Permission denial: writing to settings requires:android.permission.WRITE_SECURE_SETTINGS",
            ),
        )
        assertFalse(
            DumpsysParser.detectMiuiSecurityBlock(
                "java.lang.SecurityException: Cannot disable system packages.",
            ),
        )
        assertFalse(
            DumpsysParser.detectMiuiSecurityBlock(
                "java.lang.SecurityException: Cannot disable com.vivo.devicereg no root permission",
            ),
        )
        assertFalse(
            DumpsysParser.detectMiuiSecurityBlock(
                "Cannot suspend com.vivo.devicereg, no root permission",
            ),
        )
        assertFalse(DumpsysParser.detectMiuiSecurityBlock("Package com.foo.bar new state: disabled-user"))
    }

    @Test
    fun parsesGfxInfoStatsAndHandlesEmptyOutput() {
        val sample = """
            Stats since: 12345ns
            Total frames rendered: 1240
            Janky frames: 62 (5.00%)
            50th percentile: 6ms
            90th percentile: 11ms
            95th percentile: 15ms
            99th percentile: 24ms
        """.trimIndent()
        val parsed = DumpsysParser.parseGfxInfo("com.whatsapp", sample)
        assertEquals("com.whatsapp", parsed.packageName)
        assertEquals(1240, parsed.totalFrames)
        assertEquals(62, parsed.jankyFrames)
        assertEquals(5.0, parsed.jankyPercent, 0.01)
        assertEquals(6, parsed.p50Ms)
        assertEquals(11, parsed.p90Ms)
        assertEquals(15, parsed.p95Ms)
        assertEquals(24, parsed.p99Ms)

        val empty = DumpsysParser.parseGfxInfo("com.whatsapp", "No process found")
        assertEquals(0, empty.totalFrames)
        assertNull(empty.p90Ms)
    }

    @Test
    fun parsesWmDisplayAndWakelocksFromPocoSamples() {
        val wm = DumpsysParser.parseWmDisplay(
            "Physical size: 1220x2712\nOverride size: 1080x2400",
            "Physical density: 480\nOverride density: 440",
        )
        assertEquals(1220, wm.physicalWidth)
        assertEquals(2712, wm.physicalHeight)
        assertEquals(1080, wm.overrideWidth)
        assertEquals(2400, wm.overrideHeight)
        assertEquals(480, wm.physicalDensity)
        assertEquals(440, wm.overrideDensity)

        val wlRaw = """
            All partial wake locks:
            Wake lock u0a148 AudioSpatial: 34m 14s 818ms (1 times) max=969973 actual=2137497 realtime
            Wake lock 1001 FiveG: 18m 8s 518ms (202 times) max=14078 actual=1520329 realtime
            Wake lock u0a586 com.example.adzan_monokrom:Partial: 2m 36s 525ms (2 times) max=189571 actual=344443 realtime
        """.trimIndent()
        val parsed = DumpsysParser.parseWakelocks(wlRaw) { uid ->
            when (uid) {
                10586 -> "com.example.adzan_monokrom" to "Adzan Monokrom"
                1001 -> null to "Radio / Telephony (1001)"
                else -> null to "UID $uid"
            }
        }
        assertEquals(3, parsed.size)
        assertEquals("u0a148", parsed[0].uid)
        assertEquals("AudioSpatial", parsed[0].tag)
        assertEquals(34 * 60_000L + 14_818L, parsed[0].durationMs)
        assertEquals("com.example.adzan_monokrom", parsed[2].packageName)
        assertEquals("Adzan Monokrom", parsed[2].label)
    }

    @Test
    fun parsesDiskstatsAppCaches() {
        val sample = """
            App Size: 29970254848
            App Data Size: 40180966316
            App Cache Size: 2056686592
            Package Names: ["com.foo.alpha","com.bar.beta","com.baz.zero"]
            Cache Sizes: [10485760,52428800,0]
        """.trimIndent()
        val report = DumpsysParser.parseDiskstatsCaches(sample)
        assertEquals(2_056_686_592L, report.totalAppCacheBytes)
        assertEquals(2, report.topCaches.size)
        assertEquals("com.bar.beta", report.topCaches[0].first)
        assertEquals(52_428_800L, report.topCaches[0].second)
        assertEquals("com.foo.alpha", report.topCaches[1].first)
    }

    @Test
    fun parsesAppOpsModes() {
        assertEquals("allow", DumpsysParser.parseAppOpsMode("Uid mode: CAMERA: allow; time=+5m"))
        assertEquals("ignore", DumpsysParser.parseAppOpsMode("CAMERA: ignore"))
        assertEquals("deny", DumpsysParser.parseAppOpsMode("RECORD_AUDIO: deny"))
        assertEquals("allow", DumpsysParser.parseAppOpsMode("FINE_LOCATION: foreground"))
        assertEquals("default", DumpsysParser.parseAppOpsMode("No operations."))
        assertEquals("default", DumpsysParser.parseAppOpsMode(""))
    }
}
