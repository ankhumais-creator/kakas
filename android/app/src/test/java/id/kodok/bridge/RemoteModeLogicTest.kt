package id.kodok.bridge

import id.kodok.bridge.adb.AdbLanScanner
import id.kodok.bridge.adb.AdbLanService
import id.kodok.bridge.adb.PairingLogic
import id.kodok.bridge.bridge.DeviceInventoryService
import id.kodok.bridge.bridge.KnownTarget
import id.kodok.bridge.bridge.RemoteTargetController
import id.kodok.bridge.diag.DumpsysParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId
import java.time.ZoneOffset

/** Fungsi murni Mode HP Lain (Kodok Pro). */
class RemoteModeLogicTest {

    // --- PairingLogic.buildRemoteHostCandidates ---

    @Test
    fun buildRemoteHostCandidates_onlyGivenHostWithoutLoopback() {
        assertEquals(listOf("192.168.1.20"), PairingLogic.buildRemoteHostCandidates("192.168.1.20"))
        assertEquals(listOf("192.168.1.20"), PairingLogic.buildRemoteHostCandidates("  192.168.1.20 "))
        assertEquals(listOf("2001:db8::1"), PairingLogic.buildRemoteHostCandidates("2001:DB8::1%wlan0"))
    }

    @Test
    fun buildRemoteHostCandidates_rejectsEmptyAndLoopback() {
        assertTrue(PairingLogic.buildRemoteHostCandidates(null).isEmpty())
        assertTrue(PairingLogic.buildRemoteHostCandidates("").isEmpty())
        assertTrue(PairingLogic.buildRemoteHostCandidates("   ").isEmpty())
        assertTrue(PairingLogic.buildRemoteHostCandidates("127.0.0.1").isEmpty())
        assertTrue(PairingLogic.buildRemoteHostCandidates("127.1.2.3").isEmpty())
        assertTrue(PairingLogic.buildRemoteHostCandidates("::1").isEmpty())
        assertTrue(PairingLogic.buildRemoteHostCandidates("localhost").isEmpty())
        assertTrue(PairingLogic.buildRemoteHostCandidates("LocalHost").isEmpty())
        assertTrue(PairingLogic.buildRemoteHostCandidates("0.0.0.0").isEmpty())
        assertTrue(PairingLogic.buildRemoteHostCandidates("::ffff:127.0.0.1").isEmpty())
    }

    // --- AdbLanScanner ---

    @Test
    fun serialFromServiceName_extractsSerial() {
        assertEquals("CONTOHSERI123456", AdbLanScanner.serialFromServiceName("adb-CONTOHSERI123456-oeY7dW"))
        assertEquals("CONTOHSERI123456", AdbLanScanner.serialFromServiceName("adb-CONTOHSERI123456-oeY7dW (2)"))
        assertEquals("AB-CD", AdbLanScanner.serialFromServiceName("adb-AB-CD-xyz"))
    }

    @Test
    fun serialFromServiceName_nullForOtherFormats() {
        assertNull(AdbLanScanner.serialFromServiceName("something-else"))
        assertNull(AdbLanScanner.serialFromServiceName("adb-"))
        assertNull(AdbLanScanner.serialFromServiceName("adb-NOSUFFIX"))
        assertNull(AdbLanScanner.serialFromServiceName("adb--xyz"))
        assertNull(AdbLanScanner.serialFromServiceName(""))
    }

    @Test
    fun pickPreferredHost_prefersIpv4ThenGlobalIpv6AndStripsScope() {
        assertEquals("192.168.1.5", AdbLanScanner.pickPreferredHost(listOf("fe80::1%wlan0", "192.168.1.5")))
        assertEquals("192.168.1.5", AdbLanScanner.pickPreferredHost(listOf("2001:db8::1", "192.168.1.5")))
        assertEquals("2001:db8::1", AdbLanScanner.pickPreferredHost(listOf("fe80::1%wlan0", "2001:db8::1")))
        assertEquals("192.168.1.5", AdbLanScanner.pickPreferredHost(listOf("169.254.3.3", "192.168.1.5")))
        assertEquals("169.254.3.3", AdbLanScanner.pickPreferredHost(listOf("fe80::1%wlan0", "169.254.3.3")))
        assertEquals("fe80::1", AdbLanScanner.pickPreferredHost(listOf("fe80::1%wlan0")))
        assertNull(AdbLanScanner.pickPreferredHost(emptyList()))
        assertNull(AdbLanScanner.pickPreferredHost(listOf("", "  ")))
    }

    @Test
    fun sortForDisplay_putsSelfLast() {
        val sorted = AdbLanScanner.sortForDisplay(
            listOf(
                AdbLanService("a", "pairing", "192.168.1.9", 1111, isSelf = true),
                AdbLanService("b", "pairing", "192.168.1.20", 2222, isSelf = false),
            ),
        )
        assertEquals(listOf("b", "a"), sorted.map { it.name })
    }

    // --- DeviceInventoryService parser ---

    @Test
    fun parseResolveActivityPackage_takesLastLine() {
        val raw = """
            priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=true
            com.miui.home/.launcher.Launcher
        """.trimIndent()
        assertEquals("com.miui.home", DeviceInventoryService.parseResolveActivityPackage(raw))
        assertEquals("com.miui.home", DeviceInventoryService.parseResolveActivityPackage("com.miui.home/.launcher.Launcher\n"))
        assertEquals(
            "android",
            DeviceInventoryService.parseResolveActivityPackage("android/com.android.internal.app.ResolverActivity"),
        )
    }

    @Test
    fun parseResolveActivityPackage_nullWhenNothingFound() {
        assertNull(DeviceInventoryService.parseResolveActivityPackage(""))
        assertNull(DeviceInventoryService.parseResolveActivityPackage("No activity found"))
        assertNull(DeviceInventoryService.parseResolveActivityPackage("   \n  \n"))
    }

    @Test
    fun parseImePackage_handlesNullAndComponent() {
        assertEquals(
            "com.google.android.inputmethod.latin",
            DeviceInventoryService.parseImePackage("com.google.android.inputmethod.latin/com.android.inputmethod.latin.LatinIME\n"),
        )
        assertNull(DeviceInventoryService.parseImePackage("null"))
        assertNull(DeviceInventoryService.parseImePackage(""))
    }

    @Test
    fun parsePackageUids_mapsUidToFirstPackage() {
        val raw = """
            package:com.android.systemui uid:10110
            package:com.example.one uid:10234
            package:com.example.shared.a uid:10300
            package:com.example.shared.b uid:10300
            garbage line
            package:com.example.nouid
        """.trimIndent()
        val map = DeviceInventoryService.parsePackageUids(raw)
        assertEquals("com.android.systemui", map[10110])
        assertEquals("com.example.one", map[10234])
        assertEquals("com.example.shared.a", map[10300])
        assertEquals(3, map.size)
    }

    @Test
    fun buildApkProbeCommand_quotesPathsAndHandlesApkFile() {
        val dir = DeviceInventoryService.buildApkProbeCommand("/data/app/~~AbC==/com.example.app-XyZ==")
        assertTrue(dir.contains("'/data/app/~~AbC==/com.example.app-XyZ=='/base.apk"))
        assertTrue(dir.contains("'/data/app/~~AbC==/com.example.app-XyZ=='/*.apk"))
        val file = DeviceInventoryService.buildApkProbeCommand("/system/app/Foo/Foo.apk")
        assertTrue(file.startsWith("f='/system/app/Foo/Foo.apk';"))
        // path jahat tidak boleh lolos dari kutip
        val evil = DeviceInventoryService.buildApkProbeCommand("/data/app/x'; rm -rf /; '")
        assertTrue(evil.contains("'\\''"))
    }

    // --- DumpsysParser.parsePackageDump ---

    private val sampleDump = """
        Packages:
          Package [com.example.app] (a1b2c3):
            userId=10234
            pkg=Package{d4e5f6 com.example.app}
            codePath=/data/app/~~AbC==/com.example.app-XyZ==
            resourcePath=/data/app/~~AbC==/com.example.app-XyZ==
            versionCode=4021 minSdk=24 targetSdk=34
            versionName=4.2.1
            flags=[ HAS_CODE ALLOW_CLEAR_USER_DATA ALLOW_BACKUP ]
            timeStamp=2026-11-30 10:11:12
            lastUpdateTime=2026-12-01 08:09:10
            installerPackageName=com.android.vending
            User 0: ceDataInode=12345 installed=true hidden=false suspended=false distractionFlags=0 stopped=false notLaunched=false enabled=0 instant=false virtual=false
              firstInstallTime=2026-11-30 10:11:13
        Hidden system packages:
          Package [com.example.other] (ffffff):
            versionName=9.9.9
    """.trimIndent()

    @Test
    fun parsePackageDump_readsUserApp() {
        val d = DumpsysParser.parsePackageDump(sampleDump, ZoneOffset.UTC)
        assertNotNull(d)
        d!!
        assertEquals("com.example.app", d.packageName)
        assertEquals("4.2.1", d.versionName)
        assertEquals(4021L, d.versionCode)
        assertEquals("/data/app/~~AbC==/com.example.app-XyZ==", d.codePath)
        assertEquals("com.android.vending", d.installerPackage)
        assertFalse(d.isSystem)
        assertEquals(true, d.installed)
        assertEquals(0, d.enabledState)
        assertFalse(d.suspended)
        // 2026-11-30 10:11:13 UTC
        assertEquals(java.time.LocalDateTime.of(2026, 11, 30, 10, 11, 13).toInstant(ZoneOffset.UTC).toEpochMilli(), d.firstInstallTime)
        assertEquals(java.time.LocalDateTime.of(2026, 12, 1, 8, 9, 10).toInstant(ZoneOffset.UTC).toEpochMilli(), d.lastUpdateTime)
    }

    @Test
    fun parsePackageDump_stopsAtNextSectionAndDetectsSystemAndDisabled() {
        val sys = """
            Packages:
              Package [com.miui.analytics] (abc):
                userId=1000
                codePath=/system/app/AnalyticsCore
                versionCode=2024 minSdk=29 targetSdk=29
                versionName=1.0
                pkgFlags=[ SYSTEM HAS_CODE ]
                installerPackageName=null
                User 0: ceDataInode=1 installed=false hidden=false suspended=true enabled=3 instant=false
                  firstInstallTime=2020-01-01 00:00:00
              Package [com.next.pkg] (def):
                versionName=7.7
        """.trimIndent()
        val d = DumpsysParser.parsePackageDump(sys, ZoneId.of("UTC"))!!
        assertEquals("com.miui.analytics", d.packageName)
        assertEquals("1.0", d.versionName)
        assertTrue(d.isSystem)
        assertNull(d.installerPackage)
        assertEquals(false, d.installed)
        assertEquals(3, d.enabledState)
        assertTrue(d.suspended)
        assertEquals("/system/app/AnalyticsCore", d.codePath)
    }

    @Test
    fun parsePackageDump_nullWhenNoPackageBlock() {
        assertNull(DumpsysParser.parsePackageDump("Unable to find package: com.nope", ZoneOffset.UTC))
        assertNull(DumpsysParser.parsePackageDump("", ZoneOffset.UTC))
    }

    @Test
    fun parseDumpTime_invalidIsZero() {
        assertEquals(0L, DumpsysParser.parseDumpTime("bukan waktu", ZoneOffset.UTC))
        assertEquals(1_000L, DumpsysParser.parseDumpTime("1970-01-01 00:00:01", ZoneOffset.UTC))
    }

    // --- RemoteTargetController parser ---

    @Test
    fun parseTargetId_acceptsOnlyValidRemoteIds() {
        assertEquals("ABC123", RemoteTargetController.parseTargetId("remote:ABC123"))
        assertEquals("a_b-c", RemoteTargetController.parseTargetId(" remote:a_b-c "))
        assertNull(RemoteTargetController.parseTargetId("local"))
        assertNull(RemoteTargetController.parseTargetId("remote:"))
        assertNull(RemoteTargetController.parseTargetId("remote:a b"))
        assertNull(RemoteTargetController.parseTargetId("remote:../x"))
        assertNull(RemoteTargetController.parseTargetId("remote:" + "a".repeat(65)))
        assertEquals("a".repeat(64), RemoteTargetController.parseTargetId("remote:" + "a".repeat(64)))
        assertNull(RemoteTargetController.parseTargetId(null))
        assertNull(RemoteTargetController.parseTargetId("REMOTE:abc"))
    }

    @Test
    fun sanitizeSerial_keepsSafeCharsAndLimitsLength() {
        assertEquals("AB_c-1", RemoteTargetController.sanitizeSerial("AB_c-1"))
        assertEquals("ABC", RemoteTargetController.sanitizeSerial("A/B\\C ../"))
        assertEquals(64, RemoteTargetController.sanitizeSerial("x".repeat(100)).length)
        assertEquals("", RemoteTargetController.sanitizeSerial("   "))
    }

    @Test
    fun deriveFallbackSerial_is16HexAndStable() {
        val a = RemoteTargetController.deriveFallbackSerial("Redmi Note 8", "abcdef0123456789")
        assertEquals(16, a.length)
        assertTrue(a.all { it in "0123456789abcdef" })
        assertEquals(a, RemoteTargetController.deriveFallbackSerial("Redmi Note 8", "abcdef0123456789"))
        assertFalse(a == RemoteTargetController.deriveFallbackSerial("Redmi Note 8", "other"))
        assertNotNull(RemoteTargetController.parseTargetId("remote:$a"))
    }

    @Test
    fun isSelfHost_matchesLoopbackAndLocalIps() {
        val local = setOf("192.168.1.9", "fe80::1%wlan0")
        assertTrue(RemoteTargetController.isSelfHost("192.168.1.9", local))
        assertTrue(RemoteTargetController.isSelfHost("127.0.0.1", local))
        assertTrue(RemoteTargetController.isSelfHost("FE80::1", local))
        assertFalse(RemoteTargetController.isSelfHost("192.168.1.20", local))
        assertFalse(RemoteTargetController.isSelfHost("192.168.1.20", emptySet()))
    }

    @Test
    fun parseKeyValueLines_keepsEmptyValues() {
        val m = RemoteTargetController.parseKeyValueLines("serial=\nbrand=Xiaomi\nmodel=Redmi Note 8\nnoequals\n=bad")
        assertEquals("", m["serial"])
        assertEquals("Xiaomi", m["brand"])
        assertEquals("Redmi Note 8", m["model"])
        assertEquals(3, m.size)
    }

    @Test
    fun upsertKnown_replacesBySerialSortsAndLimits() {
        fun k(serial: String, at: Long, host: String = "10.0.0.1") = KnownTarget(serial, "b", "m", host, 5555, at)
        val list = listOf(k("A", 100), k("B", 200))
        val updated = RemoteTargetController.upsertKnown(list, k("A", 300, host = "10.0.0.2"))
        assertEquals(listOf("A", "B"), updated.map { it.serial })
        assertEquals("10.0.0.2", updated.first().lastHost)
        assertEquals(2, updated.size)

        val many = (1..25).map { k("S$it", it.toLong()) }
        val limited = RemoteTargetController.upsertKnown(many, k("NEW", 1000), max = 20)
        assertEquals(20, limited.size)
        assertEquals("NEW", limited.first().serial)
        assertFalse(limited.any { it.serial == "S1" })
    }
}
