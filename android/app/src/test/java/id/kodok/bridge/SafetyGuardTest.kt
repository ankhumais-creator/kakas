package id.kodok.bridge

import id.kodok.bridge.safety.ProfileOp
import id.kodok.bridge.safety.SafetyGuard
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SafetyGuardTest {

    @Test
    fun blocksProtectedAndSelfPackages() {
        val dynamic = setOf("com.mi.android.globallauncher")
        assertFalse(
            SafetyGuard.validate(ProfileOp.DisablePackage("id.kodok.bridge"), dynamic).allowed,
        )
        assertFalse(
            SafetyGuard.validate(ProfileOp.DisablePackage("id.kodok.lite"), dynamic).allowed,
        )
        assertFalse(
            SafetyGuard.validate(ProfileOp.DisablePackage("com.android.systemui"), dynamic).allowed,
        )
        assertFalse(
            SafetyGuard.validate(ProfileOp.DisablePackage("com.mi.android.globallauncher"), dynamic).allowed,
        )
        assertFalse(
            SafetyGuard.validate(ProfileOp.DisablePackage("com.xiaomi.finddevice"), dynamic).allowed,
        )
        assertFalse(
            SafetyGuard.validate(ProfileOp.DisablePackage("com.lbe.security.miui"), dynamic).allowed,
        )
        assertFalse(
            SafetyGuard.validate(ProfileOp.ForceStop("id.kodok.bridge"), dynamic).allowed,
        )
        assertFalse(
            SafetyGuard.validate(ProfileOp.ForceStop("id.kodok.lite"), dynamic).allowed,
        )
        assertFalse(
            SafetyGuard.validate(ProfileOp.ForceStop("com.android.systemui"), dynamic).allowed,
        )
        assertFalse(
            SafetyGuard.validate(ProfileOp.UninstallPackage("id.kodok.bridge"), dynamic).allowed,
        )
        assertFalse(
            SafetyGuard.validate(ProfileOp.UninstallPackage("id.kodok.lite"), dynamic).allowed,
        )
        assertFalse(
            SafetyGuard.validate(ProfileOp.UninstallPackage("com.miui.home"), dynamic).allowed,
        )
        assertFalse(
            SafetyGuard.validate(ProfileOp.UninstallPackage("com.mi.android.globallauncher"), dynamic).allowed,
        )
        assertFalse(SafetyGuard.isValidDisplayDimension(100, 200))
        assertFalse(SafetyGuard.isValidDensity(80))
        assertFalse(SafetyGuard.isAllowedJunkPath("/sdcard/DCIM/Camera"))
        assertFalse(SafetyGuard.isAllowedJunkPath("/sdcard/Download"))
        assertFalse(SafetyGuard.isAllowedJunkPath("/data/local/tmp"))
        assertFalse(SafetyGuard.isAllowedJunkPath("/data/local/tmp/../system"))
        assertFalse(SafetyGuard.isAllowedJunkPath("/data/local/tmp/foo;rm -rf /"))
        assertFalse(SafetyGuard.isAllowedJunkPath("/sdcard/Android/data/not a pkg"))
        assertFalse(SafetyGuard.isAllowedJunkPath("/data/local/tmp/*"))
        assertFalse(SafetyGuard.isAllowedJunkPath("/data/local/tmp/file?.apk"))
        assertFalse(SafetyGuard.isAllowedJunkPath("/data/local/tmp/[a-z]"))
        assertFalse(SafetyGuard.isAllowedJunkPath("/data/local/tmp/foo\nbar"))
        assertFalse(SafetyGuard.isAllowedJunkPath("/data/local/tmp/foo\u0000bar"))
        assertFalse(SafetyGuard.isAllowedJunkPath("/data/local/tmp/."))
        assertFalse(SafetyGuard.isAllowedJunkPath("/data/local/tmp//"))
        assertFalse(SafetyGuard.isAllowedJunkPath("/data/local/tmp/"))
        assertFalse(SafetyGuard.validate(ProfileOp.SetSetting("global", "adb_enabled", "0"), dynamic).allowed)
        assertFalse(SafetyGuard.validate(ProfileOp.SetSetting("global", "adb_wifi_enabled", "0"), dynamic).allowed)
        assertFalse(SafetyGuard.validate(ProfileOp.SetSetting("global", "development_settings_enabled", "0"), dynamic).allowed)
        assertFalse(SafetyGuard.validate(ProfileOp.SetAppOps("id.kodok.bridge", "RUN_ANY_IN_BACKGROUND", "ignore"), dynamic).allowed)
        assertFalse(SafetyGuard.validate(ProfileOp.SetAppOps("com.android.systemui", "WAKE_LOCK", "deny"), dynamic).allowed)
        assertTrue(SafetyGuard.validate(ProfileOp.SetAppOps("id.kodok.bridge", "RUN_ANY_IN_BACKGROUND", "allow"), dynamic).allowed)
        assertFalse(SafetyGuard.validate(ProfileOp.SetDozeWhitelist("id.kodok.bridge", exempt = false), dynamic).allowed)
        assertFalse(SafetyGuard.validate(ProfileOp.SetDozeWhitelist("com.android.systemui", exempt = false), dynamic).allowed)
        assertTrue(SafetyGuard.validate(ProfileOp.SetDozeWhitelist("id.kodok.bridge", exempt = true), dynamic).allowed)
    }

    @Test
    fun validatesNamespaceBucketAndAppOpsHelpers() {
        assertTrue(SafetyGuard.isValidNamespace("global"))
        assertTrue(SafetyGuard.isValidNamespace("secure"))
        assertTrue(SafetyGuard.isValidNamespace("system"))
        assertFalse(SafetyGuard.isValidNamespace("private"))

        assertTrue(SafetyGuard.isValidBucket("restricted"))
        assertTrue(SafetyGuard.isValidBucket("active"))
        assertFalse(SafetyGuard.isValidBucket("restricted; id"))

        assertTrue(SafetyGuard.isValidAppOpsOp("CAMERA"))
        assertTrue(SafetyGuard.isValidAppOpsOp("READ_CLIPBOARD"))
        assertFalse(SafetyGuard.isValidAppOpsOp("camera; id"))

        assertTrue(SafetyGuard.isValidAppOpsMode("allow"))
        assertTrue(SafetyGuard.isValidAppOpsMode("ignore"))
        assertTrue(SafetyGuard.isValidAppOpsMode("default"))
        assertFalse(SafetyGuard.isValidAppOpsMode("allow; id"))
    }

    @Test
    fun blocksShellInjectionInPackageOrSetting() {
        val dynamic = emptySet<String>()
        assertFalse(
            SafetyGuard.validate(
                ProfileOp.DisablePackage("com.foo.bar; rm -rf /"),
                dynamic,
            ).allowed,
        )
        assertFalse(
            SafetyGuard.validate(
                ProfileOp.SetSetting("global", "bad key; id", "1"),
                dynamic,
            ).allowed,
        )
        assertFalse(
            SafetyGuard.validate(
                ProfileOp.SetSetting("unknown_ns", "window_animation_scale", "0"),
                dynamic,
            ).allowed,
        )
        assertFalse(
            SafetyGuard.validate(
                ProfileOp.CompilePackage("com.whatsapp", "badmode; id"),
                dynamic,
            ).allowed,
        )
        assertFalse(
            SafetyGuard.validate(
                ProfileOp.SetGameMode("com.mobile.legends", "performance", "0.1"),
                dynamic,
            ).allowed,
        )
    }

    @Test
    fun allowsValidOperations() {
        val dynamic = setOf("com.mi.android.globallauncher")
        assertTrue(
            SafetyGuard.validate(
                ProfileOp.DisablePackage("com.zhiliaoapp.musically"),
                dynamic,
            ).allowed,
        )
        assertTrue(
            SafetyGuard.validate(
                ProfileOp.SetSetting("secure", "accessibility_display_daltonizer_enabled", "1"),
                dynamic,
            ).allowed,
        )
        assertTrue(
            SafetyGuard.validate(
                ProfileOp.SetStandbyBucket("com.whatsapp", "restricted"),
                dynamic,
            ).allowed,
        )
        assertTrue(
            SafetyGuard.validate(
                ProfileOp.CompilePackage("com.whatsapp", "speed-profile"),
                dynamic,
            ).allowed,
        )
        assertTrue(
            SafetyGuard.validate(
                ProfileOp.SetGameMode("com.mobile.legends", "performance", "0.75"),
                dynamic,
            ).allowed,
        )
        assertTrue(SafetyGuard.validate(ProfileOp.SetStayOn("usb"), dynamic).allowed)
        assertTrue(SafetyGuard.validate(ProfileOp.ForceStop("com.instagram.android"), dynamic).allowed)
        assertTrue(SafetyGuard.validate(ProfileOp.UninstallPackage("com.xiaomi.ugd"), dynamic).allowed)
        assertTrue(SafetyGuard.validate(ProfileOp.InstallExistingPackage("com.xiaomi.ugd"), dynamic).allowed)
        assertTrue(SafetyGuard.isValidDisplayDimension(1080, 2400))
        assertTrue(SafetyGuard.isValidDensity(440))
        assertTrue(SafetyGuard.isAllowedJunkPath("/data/local/tmp/test.apk"))
        assertTrue(SafetyGuard.isAllowedJunkPath("/sdcard/Pictures/.thumbnails"))
        assertTrue(SafetyGuard.isAllowedJunkPath("/sdcard/MIUI/debug_log"))
        assertTrue(SafetyGuard.isAllowedJunkPath("/sdcard/Android/data/com.foo.bar/cache"))
        assertTrue(SafetyGuard.isAllowedJunkPath("/sdcard/Android/obb/com.foo.bar"))
    }
}
