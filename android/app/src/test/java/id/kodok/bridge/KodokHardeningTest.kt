package id.kodok.bridge

import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.bridge.DeviceInventoryService
import id.kodok.bridge.snapshot.ProfileExecutor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class KodokHardeningTest {

    @Test
    fun parseSentinelOutput_extractsExitCodeAndRejectsMissingSentinel() {
        val sentinel = KodokAdbManager.generateSentinel()
        assertTrue(sentinel.startsWith("__KODOK_RC_"))
        assertNotEquals(sentinel, KodokAdbManager.generateSentinel())

        val raw = "fake __KODOK_RC__0\nok line\n${sentinel}7\n"
        val (code, cleaned) = KodokAdbManager.parseSentinelOutput(raw, raw, sentinel)
        assertEquals(7, code)
        assertEquals("fake __KODOK_RC__0\nok line", cleaned)
    }

    @Test(expected = IOException::class)
    fun parseSentinelOutput_throwsWhenStreamTruncatedWithoutSentinel() {
        val sentinel = KodokAdbManager.generateSentinel()
        KodokAdbManager.parseSentinelOutput("partial stdout only", "partial stdout only", sentinel)
    }

    @Test
    fun shouldActivateSnapshot_protectsActiveModeSnapshotFromMinorOperations() {
        // Empty snapshot never activates
        assertFalse(
            ProfileExecutor.shouldActivateSnapshot(
                newProfileId = "strict",
                hasRestorableEntries = false,
                activeProfileId = null,
            ),
        )

        // Mode snapshot activates when nothing active
        assertTrue(
            ProfileExecutor.shouldActivateSnapshot(
                newProfileId = "strict",
                hasRestorableEntries = true,
                activeProfileId = null,
            ),
        )

        // Minor profile (DNS/privacy/kiosk) must NOT hijack active Dumbphone Panic Restore
        assertFalse(
            ProfileExecutor.shouldActivateSnapshot(
                newProfileId = "privacy_revoke",
                hasRestorableEntries = true,
                activeProfileId = "strict",
            ),
        )
        assertFalse(
            ProfileExecutor.shouldActivateSnapshot(
                newProfileId = "dns_adguard",
                hasRestorableEntries = true,
                activeProfileId = "deep_work",
            ),
        )

        // Another mode snapshot CAN replace an active mode snapshot
        assertTrue(
            ProfileExecutor.shouldActivateSnapshot(
                newProfileId = "night_detox",
                hasRestorableEntries = true,
                activeProfileId = "strict",
            ),
        )
    }

    @Test
    fun shouldIncludeExternalCache_filtersSizeAndAllowedPaths() {
        assertTrue(
            DeviceInventoryService.shouldIncludeExternalCache(
                "/sdcard/Android/data/com.google.android.youtube/cache",
                2048L,
            ),
        )
        assertFalse(
            DeviceInventoryService.shouldIncludeExternalCache(
                "/sdcard/Android/data/com.google.android.youtube/cache",
                512L,
            ),
        )
        assertFalse(
            DeviceInventoryService.shouldIncludeExternalCache(
                "/sdcard/Android/data/com.google.android.youtube/files",
                4096L,
            ),
        )
        assertFalse(
            DeviceInventoryService.shouldIncludeExternalCache(
                "/sdcard/Android/data/../cache",
                4096L,
            ),
        )
    }
}
