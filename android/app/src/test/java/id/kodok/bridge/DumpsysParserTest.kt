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
    fun thermalIgnoresCoolingDevicesAndThresholds() {
        val stats = DumpsysParser.parseThermalDumpsys(
            """
            Thermal Status: 0
            Cached temperatures:
              Temperature{mValue=55.0, mType=0, mName=old, mStatus=0}
            Current temperatures from HAL:
              Temperature{mValue=41.198, mType=0, mName=CPU, mStatus=0}
            Current cooling devices from HAL:
              CoolingDevice{mValue=47, mType=2, mName=thermal-cpufreq-0}
            Temperature static thresholds from HAL:
              TemperatureThreshold{mValue=95.0, mType=0, mName=CPU}
            """.trimIndent(),
        )
        assertEquals(41.198, stats.maxTempC!!, 0.001)
    }

    @Test
    fun parsesAndroidUidForAnyUser() {
        assertEquals(1000, DumpsysParser.parseAndroidUid("1000"))
        assertEquals(10123, DumpsysParser.parseAndroidUid("u0a123"))
        assertEquals(99_910_254, DumpsysParser.parseAndroidUid("u999a254"))
        assertEquals(99_901_001, DumpsysParser.parseAndroidUid("u999s1001"))
        assertNull(DumpsysParser.parseAndroidUid("u0i5"))
    }

    @Test
    fun parsesCpuStatAndDf() {
        val cpu = DumpsysParser.parseCpuStat("cpu  100 2 30 800 50 4 5 1 0 0\n")!!
        assertEquals(992L, cpu.total)
        assertEquals(850L, cpu.idle)
        assertNull(DumpsysParser.parseCpuStat("head: /proc/stat: Permission denied"))

        val storage = DumpsysParser.parseDf(
            "Filesystem      1K-blocks      Used Available Use% Mounted on\n" +
                "/dev/block/dm-60 488044512 100462760 387044884  21% /data/user/0\n",
        )!!
        assertEquals(488_044_512L * 1024, storage.totalBytes)
        assertEquals(387_044_884L * 1024, storage.freeBytes)
        assertNull(DumpsysParser.parseDf("df: /data: Permission denied"))
    }

    @Test
    fun parsesBatteryUsageHealthAndEntries() {
        val sample = """
          Estimated battery capacity: 5000 mAh
          Last learned battery capacity: 3664 mAh
          Min learned battery capacity: 3664 mAh
          Max learned battery capacity: 3664 mAh
          Time on battery: 1h 51m 28s 74ms (100,0%) realtime, 1h 31m 0s 282ms (81,6%) uptime
          Discharge: 407 mAh
          Screen on: 1h 4m 35s 143ms (57,9%) 5x, Interactive: 1h 4m 32s 549ms (57,9%)
          All partial wake locks:
          Wake lock 1001 FiveG: 18s 590ms (6 times) max=4015 actual=24074 realtime
          Wake lock 1000 DozeHost: 13s 710ms (39 times) max=1833 actual=14970 realtime

          Estimated power use (mAh):
            Capacity: 5000, Computed drain: 397, actual drain: 397
          UID u0a620: 134 fg: 13.2 (38m 57s 18ms) bg: 2.69 (28m 3s 978ms) fgs: 0.635 (1m 50s 669ms) cached: 2.64 (40m 0s 956ms)
          UID 1000: 82.8 bg: 82.8
          UID u0a147: 3.71 bg: 3.71
          UID u999a254: 0.0241 bg: 0.00517 (31ms) cached: 0.0189 (50m 17s 932ms)
          UID u999s1001: 0.0624 bg: 0.0624
        __BAT__
          level: 80
          scale: 100
          Charge counter: 3200000
        __CYCLE__
        CYCLE_COUNT=1295
        """.trimIndent()
        val usage = DumpsysParser.parseBatteryUsage(sample)
        assertEquals(5000, usage.designMah)
        assertEquals(3664, usage.fullMah)
        assertEquals(73, usage.healthPercent)
        assertEquals("learned", usage.healthSource)
        assertEquals(1295, usage.cycleCount)
        assertEquals(6_688_074L, usage.onBatteryMs)
        assertEquals(3_875_143L, usage.screenOnMs)
        assertEquals(407.0, usage.dischargedMah!!, 0.001)
        assertEquals(397.0, usage.drainMah!!, 0.001)
        assertEquals(listOf("u0a620", "1000", "u0a147"), usage.entries.map { it.uid })
        assertEquals(5.965, usage.entries[0].backgroundMah!!, 0.001)
        assertNull(usage.entries[1].backgroundMah)
        assertEquals(13_710L, usage.entries[1].wakelockMs)
        assertEquals("DozeHost", usage.entries[1].wakelockTag)
        assertEquals(39, usage.entries[1].wakelockCount)

        // Tanpa kapasitas hasil belajar: ditaksir dari charge counter. Uid gaya lama, koma desimal.
        val old = DumpsysParser.parseBatteryUsage(
            """
            Estimated battery capacity: 5000 mAh
            All partial wake locks:
            Wake lock u0a200 AudioMix: 2m 0s 0ms (3 times) realtime
            Wake lock u0a200 alarm: 10s 0ms (1 times) realtime

            Estimated power use (mAh):
              Uid u0a148: 12,3 ( cpu=1.2 wake=0.3 )
            __BAT__
            level: 80
            Charge counter: 3200000
            __CYCLE__
            """.trimIndent(),
        )
        assertEquals(4000, old.fullMah)
        assertEquals(80, old.healthPercent)
        assertEquals("counter", old.healthSource)
        assertNull(old.cycleCount)
        assertEquals(12.3, old.entries[0].mah!!, 0.001)
        assertNull(old.entries[0].backgroundMah)
        assertNull(old.entries[1].mah)
        assertEquals(130_000L, old.entries[1].wakelockMs)
        assertEquals("AudioMix", old.entries[1].wakelockTag)
        assertEquals(4, old.entries[1].wakelockCount)

        val odd = DumpsysParser.parseBatteryUsage(
            "Estimated battery capacity: 5000 mAh\nLast learned battery capacity: 900 mAh",
        )
        assertNull(odd.fullMah)
        assertNull(odd.healthPercent)
        assertNull(odd.healthSource)
    }

    @Test
    fun parsesPsRssPerPackage() {
        val rss = DumpsysParser.parsePsRss(
            """
              RSS NAME
            641820 system_server
            573388 com.tokopedia.tkpd
            268896 com.mi.globalbrowser:sandboxed_process0:org.chromium.content.app.SandboxedProcessService0:0
              1000 com.mi.globalbrowser
               500 kworker/0:1
            """.trimIndent(),
        )
        assertEquals(
            mapOf("system_server" to 641_820L, "com.tokopedia.tkpd" to 573_388L, "com.mi.globalbrowser" to 269_896L),
            rss,
        )
    }

    @Test
    fun parsesUsageStatsSessions() {
        // Sekarang = 1_000_000 dtk, jam 01:00:00 -> tengah malam = 996_400 dtk.
        val data = DumpsysParser.parseUsageStats(
            """
            1000000 01 00 00
            Last 24 hour events (beginTime=913600000 endTime=1000000000 )
            time=996340000 type=ACTIVITY_RESUMED package=com.midnight instanceId=1
            time=996520000 type=ACTIVITY_PAUSED package=com.midnight instanceId=1
            time=996600000 type=ACTIVITY_PAUSED package=com.orphan instanceId=9
            time=997000000 type=ACTIVITY_RESUMED package=com.twice instanceId=1
            time=997100000 type=ACTIVITY_RESUMED package=com.twice instanceId=2
            time=997200000 type=ACTIVITY_PAUSED package=com.twice instanceId=1
            time=997300000 type=ACTIVITY_STOPPED package=com.twice instanceId=2
            time=998000000 type=ACTIVITY_RESUMED package=com.screen instanceId=3
            time=998060000 type=SCREEN_NON_INTERACTIVE package=android
            time=998500000 type=ACTIVITY_PAUSED package=com.screen instanceId=3
            time=999990000 type=ACTIVITY_RESUMED package=com.open instanceId=4
            In-memory weekly stats
            beginTime=990000000 endTime=999999000
            package=com.whatsapp totalTimeUsed=5321000 appLaunchCount=12
            """.trimIndent(),
        )
        assertEquals(
            mapOf("com.midnight" to 120_000L, "com.twice" to 300_000L, "com.screen" to 60_000L, "com.open" to 10_000L),
            data.today,
        )
        assertEquals(mapOf("com.whatsapp" to 5_321_000L), data.week)
        assertEquals(990_000_000L, data.weekStart)
    }

    @Test
    fun parsesNetstatsPerUid() {
        // Baris ident asli lewat pola sed yang dipakai di HP; `ratType=` nggak boleh ketangkap.
        val ident = "  ident=[{type=1, ratType=COMBINED, metered=false, subId=-1}] uid=10119 set=DEFAULT tag=0x0"
        assertEquals(
            "I 1 10119",
            Regex(DumpsysParser.NETSTATS_IDENT_PATTERN).replace(ident) { "I ${it.groupValues[1]} ${it.groupValues[2]}" },
        )

        // Tengah malam = 1798131600.
        val usage = DumpsysParser.parseNetstats(
            """
            1798194209 17 23 29
            I 1 10119
            st=1798156800 rb=324 tb=264
            st=1798100000 rb=100 tb=0
            st=1797000000 rb=999 tb=999
            I 0 10119
            st=1798156800 rb=10 tb=5
            I 7 10120
            st=1798156800 rb=1 tb=1
            """.trimIndent(),
        )
        assertEquals(setOf(10119), usage.week.keys)
        assertEquals(588L, usage.today.getValue(10119).wifi)
        assertEquals(15L, usage.today.getValue(10119).mobile)
        assertEquals(688L, usage.week.getValue(10119).wifi)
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
