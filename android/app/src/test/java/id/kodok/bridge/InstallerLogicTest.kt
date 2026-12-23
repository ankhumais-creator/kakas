package id.kodok.bridge

import id.kodok.bridge.installer.InstallFormat
import id.kodok.bridge.installer.InstallKind
import id.kodok.bridge.installer.InstallerLogic
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class InstallerLogicTest {

    @Test
    fun detectFormat() {
        assertEquals(InstallFormat.APK, InstallerLogic.detectFormat("a.apk", null))
        assertNull(InstallerLogic.detectFormat("a.zip", null))
        assertEquals(InstallFormat.APK, InstallerLogic.detectFormat("x.bin", listOf("AndroidManifest.xml", "classes.dex")))
        assertEquals(InstallFormat.XAPK, InstallerLogic.detectFormat("g.xapk", listOf("manifest.json", "com.g.apk", "icon.png")))
        assertEquals(InstallFormat.APKM, InstallerLogic.detectFormat("g.apkm", listOf("info.json", "base.apk")))
        assertEquals(InstallFormat.APKS, InstallerLogic.detectFormat("g.apks", listOf("base.apk", "split_config.arm64_v8a.apk")))
        assertNull(InstallerLogic.detectFormat("photos.zip", listOf("a.jpg", "b.jpg")))
    }

    @Test
    fun selectSplitsKeepsBaseNonAbiAndBestAbiOnly() {
        val names = listOf(
            "split_config.armeabi_v7a.apk",
            "base.apk",
            "split_config.xxhdpi.apk",
            "split_config.arm64_v8a.apk",
            "split_config.x86_64.apk",
            "split_config.in.apk",
        )
        val sel = InstallerLogic.selectSplits(names, listOf("arm64-v8a", "armeabi-v7a", "armeabi"))
        assertEquals("base.apk", sel.first())
        assertTrue("split_config.arm64_v8a.apk" in sel)
        assertFalse("split_config.armeabi_v7a.apk" in sel)
        assertFalse("split_config.x86_64.apk" in sel)
        assertTrue("split_config.xxhdpi.apk" in sel)
        assertTrue("split_config.in.apk" in sel)
        assertEquals(4, sel.size)
    }

    @Test
    fun selectSplitsXapkStyleNames() {
        val names = listOf("config.arm64_v8a.apk", "com.game.apk", "config.en.apk")
        val sel = InstallerLogic.selectSplits(names, listOf("arm64-v8a"))
        assertEquals("com.game.apk", sel.first())
        assertEquals(3, sel.size)
    }

    @Test
    fun abiSplitMissing() {
        assertTrue(InstallerLogic.abiSplitMissing(listOf("base.apk", "split_config.x86_64.apk"), listOf("arm64-v8a")))
        assertFalse(InstallerLogic.abiSplitMissing(listOf("base.apk", "split_config.arm64_v8a.apk"), listOf("arm64-v8a")))
        assertFalse(InstallerLogic.abiSplitMissing(listOf("base.apk", "split_config.xxhdpi.apk"), listOf("arm64-v8a")))
    }

    @Test
    fun kindAndBypass() {
        assertEquals(InstallKind.NEW, InstallerLogic.installKind(5, null))
        assertEquals(InstallKind.UPDATE, InstallerLogic.installKind(6, 5))
        assertEquals(InstallKind.SAME, InstallerLogic.installKind(5, 5))
        assertEquals(InstallKind.DOWNGRADE, InstallerLogic.installKind(4, 5))
        assertTrue(InstallerLogic.needsLowSdkBypass(35, 23))
        assertFalse(InstallerLogic.needsLowSdkBypass(35, 24))
        assertTrue(InstallerLogic.needsLowSdkBypass(34, 22))
        assertFalse(InstallerLogic.needsLowSdkBypass(34, 23))
        assertFalse(InstallerLogic.needsLowSdkBypass(33, 19))
    }

    @Test
    fun signaturesMismatch() {
        assertTrue(InstallerLogic.signaturesMismatch(setOf("a"), setOf("b")))
        assertFalse(InstallerLogic.signaturesMismatch(setOf("a"), setOf("b", "a")))
        assertFalse(InstallerLogic.signaturesMismatch(emptySet(), setOf("b")))
    }

    @Test
    fun commands() {
        assertEquals(
            "cmd package install-create -r -S 100 -g -d --bypass-low-target-sdk-block",
            InstallerLogic.buildInstallCreateCommand(100, grantAll = true, allowDowngrade = true, needsLowSdkBypass = true),
        )
        assertEquals("cmd package install-create -r -S 7", InstallerLogic.buildInstallCreateCommand(7, false, false, false))
        assertEquals(
            "cmd package install-write -S 10 42 'it'\\''s.apk' -",
            InstallerLogic.buildInstallWriteCommand(42, 10, "it's.apk"),
        )
        assertEquals("cmd package install-commit 42", InstallerLogic.buildInstallCommitCommand(42))
        assertEquals("cmd package install-abandon 42", InstallerLogic.buildInstallAbandonCommand(42))
        assertEquals("0_base.apk", InstallerLogic.safeSplitName("x/base.apk", 0))
        assertEquals("2_a_b_.apk", InstallerLogic.safeSplitName("a b;", 2))
        val obb = InstallerLogic.buildObbWriteCommand("/sdcard/Android/obb/com.g", "/sdcard/Android/obb/com.g/main.1.com.g.obb", 9)
        assertTrue(obb.startsWith("sh -c '"))
        assertTrue(obb.contains("head -c 9"))
        assertTrue(obb.contains("&& echo ${InstallerLogic.OBB_END_MARKER}"))
        assertTrue(obb.contains(InstallerLogic.OBB_FAIL_MARKER))
    }

    @Test
    fun parseSessionAndResult() {
        assertEquals(1234, InstallerLogic.parseCreatedSession("Success: created install session [1234]"))
        assertNull(InstallerLogic.parseCreatedSession("Error: java.lang.SecurityException"))
        assertTrue(InstallerLogic.parseInstallResult("Success").ok)
        val r = InstallerLogic.parseInstallResult(
            "Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package com.x signatures do not match previously installed version; ignoring!]",
        )
        assertFalse(r.ok)
        assertEquals("INSTALL_FAILED_UPDATE_INCOMPATIBLE", r.code)
        assertTrue(r.message.contains("Tanda tangan"))
        val u = InstallerLogic.parseInstallResult("Failure [INSTALL_FAILED_USER_RESTRICTED: Install canceled by user]")
        assertEquals("INSTALL_FAILED_USER_RESTRICTED", u.code)
        assertTrue(u.message.contains("Instal via USB"))
        val e = InstallerLogic.parseInstallResult("Error: something broke")
        assertFalse(e.ok)
        assertNull(e.code)
        assertFalse(InstallerLogic.parseInstallResult("").ok)
    }

    @Test
    fun xapkObbRejectsTraversal() {
        val json = """
            {"package_name":"com.g","expansions":[
              {"file":"Android/obb/com.g/main.1.com.g.obb","install_location":"EXTERNAL_STORAGE","install_path":"Android/obb/com.g/main.1.com.g.obb"},
              {"file":"evil.obb","install_path":"Android/obb/com.g/../../data/x"},
              {"file":"abs.obb","install_path":"/sdcard/Android/obb/com.g/x.obb"},
              {"file":"other.obb","install_path":"Android/obb/com.other/x.obb"}
            ]}
        """.trimIndent()
        val r = InstallerLogic.parseXapkObbs(json, "com.g")
        assertEquals(1, r.valid.size)
        assertEquals("Android/obb/com.g/main.1.com.g.obb", r.valid[0].installPath)
        assertEquals(3, r.rejected.size)
        assertEquals(0, InstallerLogic.parseXapkObbs("not json", "com.g").valid.size)
    }
}
