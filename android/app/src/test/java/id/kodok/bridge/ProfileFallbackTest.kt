package id.kodok.bridge

import id.kodok.bridge.adb.ShellResult
import id.kodok.bridge.safety.ProfileOp
import id.kodok.bridge.snapshot.ProfileExecutor
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ProfileFallbackTest {

    @Test
    fun uninstallSucceedsDirectlyWithoutFallback() = runBlocking {
        val commands = mutableListOf<String>()
        val outcome = ProfileExecutor.executePackageMutationWithFallback(
            op = ProfileOp.UninstallPackage("com.google.android.apps.tachyon"),
            wasAlreadyDisabled = false,
        ) { cmd, _, _ ->
            commands.add(cmd)
            Result.success(ShellResult(exitCode = 0, stdout = "Success", durationMs = 5, miuiSecurityBlocked = false))
        }

        assertTrue(outcome.success)
        assertNull(outcome.fallbackAction)
        assertNull(outcome.snapshotRestoreAction)
        assertEquals(listOf("pm uninstall -k --user 0 com.google.android.apps.tachyon"), commands)
    }

    @Test
    fun uninstallRootOnlyFallsBackToDisableUserAndForceStops() = runBlocking {
        val commands = mutableListOf<String>()
        val outcome = ProfileExecutor.executePackageMutationWithFallback(
            op = ProfileOp.UninstallPackage("com.google.android.apps.subscriptions.red"),
            wasAlreadyDisabled = false,
        ) { cmd, _, _ ->
            commands.add(cmd)
            when {
                cmd.startsWith("pm uninstall") -> Result.success(
                    ShellResult(1, "Failure [only root can delete system app for a particular user]", 5, false),
                )
                cmd.startsWith("pm disable-user") -> Result.success(
                    ShellResult(0, "Package com.google.android.apps.subscriptions.red new state: disabled-user", 5, false),
                )
                else -> Result.success(ShellResult(0, "", 5, false))
            }
        }

        assertTrue(outcome.success)
        assertEquals("disabled", outcome.fallbackAction)
        assertEquals("enable", outcome.snapshotRestoreAction)
        assertEquals(true, outcome.snapshotWasEnabled)
        assertEquals(
            listOf(
                "pm uninstall -k --user 0 com.google.android.apps.subscriptions.red",
                "pm disable-user --user 0 com.google.android.apps.subscriptions.red",
                "am force-stop com.google.android.apps.subscriptions.red",
            ),
            commands,
        )
    }

    @Test
    fun uninstallRootOnlyOnAlreadyDisabledAppKeepsSnapshotRestoreNone() = runBlocking {
        val outcome = ProfileExecutor.executePackageMutationWithFallback(
            op = ProfileOp.UninstallPackage("com.google.android.videos"),
            wasAlreadyDisabled = true,
        ) { cmd, _, _ ->
            when {
                cmd.startsWith("pm uninstall") -> Result.success(
                    ShellResult(1, "Failure [only root can delete system app for a particular user]", 5, false),
                )
                cmd.startsWith("pm disable-user") -> Result.success(
                    ShellResult(0, "Package com.google.android.videos new state: disabled-user", 5, false),
                )
                else -> Result.success(ShellResult(0, "", 5, false))
            }
        }

        assertTrue(outcome.success)
        assertEquals("disabled", outcome.fallbackAction)
        assertEquals("none", outcome.snapshotRestoreAction)
        assertEquals(false, outcome.snapshotWasEnabled)
    }

    @Test
    fun uninstallRootOnlyOnHyperOsFallsBackToSuspendAndForceStops() = runBlocking {
        val commands = mutableListOf<String>()
        val outcome = ProfileExecutor.executePackageMutationWithFallback(
            op = ProfileOp.UninstallPackage("com.google.android.apps.youtube.music"),
            wasAlreadyDisabled = false,
        ) { cmd, _, _ ->
            commands.add(cmd)
            when {
                cmd.startsWith("pm uninstall") -> Result.success(
                    ShellResult(1, "Failure [only root can delete system app for a particular user]", 5, false),
                )
                cmd.startsWith("pm disable-user") -> Result.success(
                    ShellResult(255, "java.lang.SecurityException: Cannot disable system packages.", 5, false),
                )
                cmd.startsWith("pm suspend") -> Result.success(
                    ShellResult(0, "Package com.google.android.apps.youtube.music new suspended state: true", 5, false),
                )
                else -> Result.success(ShellResult(0, "", 5, false))
            }
        }

        assertTrue(outcome.success)
        assertEquals("suspended", outcome.fallbackAction)
        assertEquals("unsuspend", outcome.snapshotRestoreAction)
        assertEquals(true, outcome.snapshotWasEnabled)
        assertEquals(
            listOf(
                "pm uninstall -k --user 0 com.google.android.apps.youtube.music",
                "pm disable-user --user 0 com.google.android.apps.youtube.music",
                "pm suspend --user 0 com.google.android.apps.youtube.music",
                "am force-stop com.google.android.apps.youtube.music",
            ),
            commands,
        )
    }

    @Test
    fun uninstallRootOnlyWhenDisableIsNoOpDefaultFallsBackToSuspend() = runBlocking {
        val outcome = ProfileExecutor.executePackageMutationWithFallback(
            op = ProfileOp.UninstallPackage("com.samsung.android.aremoji"),
            wasAlreadyDisabled = false,
        ) { cmd, _, _ ->
            when {
                cmd.startsWith("pm uninstall") -> Result.success(
                    ShellResult(1, "Failure [only root can delete system app for a particular user]", 5, false),
                )
                cmd.startsWith("pm disable-user") -> Result.success(
                    ShellResult(0, "Package com.samsung.android.aremoji new state: default", 5, false),
                )
                cmd.startsWith("pm suspend") -> Result.success(
                    ShellResult(0, "Package com.samsung.android.aremoji new suspended state: true", 5, false),
                )
                else -> Result.success(ShellResult(0, "", 5, false))
            }
        }

        assertTrue(outcome.success)
        assertEquals("suspended", outcome.fallbackAction)
        assertEquals("unsuspend", outcome.snapshotRestoreAction)
    }

    @Test
    fun uninstallRootOnlyBothFallbacksFailReturnsClearError() = runBlocking {
        val outcome = ProfileExecutor.executePackageMutationWithFallback(
            op = ProfileOp.UninstallPackage("com.vivo.devicereg"),
            wasAlreadyDisabled = false,
        ) { cmd, _, _ ->
            when {
                cmd.startsWith("pm uninstall") -> Result.success(
                    ShellResult(1, "Failure [only root can delete system app for a particular user]", 5, false),
                )
                cmd.startsWith("pm disable-user") -> Result.success(
                    ShellResult(255, "java.lang.SecurityException: Cannot disable com.vivo.devicereg no root permission", 5, false),
                )
                else -> Result.success(
                    ShellResult(255, "Cannot suspend com.vivo.devicereg, no root permission", 5, false),
                )
            }
        }

        assertFalse(outcome.success)
        assertFalse(outcome.miuiSecurityBlocked)
        assertTrue(outcome.error!!.contains("Android 17"))
        assertTrue(outcome.error!!.contains("nggak ngizinin paket ini dibekukan"))
    }

    @Test
    fun uninstallRootOnlyPropagatesTrueMiuiSecurityBlockFromDisable() = runBlocking {
        val commands = mutableListOf<String>()
        val outcome = ProfileExecutor.executePackageMutationWithFallback(
            op = ProfileOp.UninstallPackage("com.miui.msa.global"),
            wasAlreadyDisabled = false,
        ) { cmd, _, _ ->
            commands.add(cmd)
            when {
                cmd.startsWith("pm uninstall") -> Result.success(
                    ShellResult(1, "Failure [only root can delete system app for a particular user]", 5, false),
                )
                else -> Result.success(
                    ShellResult(255, "Permission denial: WRITE_SECURE_SETTINGS", 5, true),
                )
            }
        }

        assertFalse(outcome.success)
        assertTrue(outcome.miuiSecurityBlocked)
        assertFalse(commands.any { it.startsWith("pm suspend") })
    }

    @Test
    fun disableSystemBlockedOnHyperOsFallsBackToSuspend() = runBlocking {
        val outcome = ProfileExecutor.executePackageMutationWithFallback(
            op = ProfileOp.DisablePackage("com.miui.analytics"),
            wasAlreadyDisabled = false,
        ) { cmd, _, _ ->
            when {
                cmd.startsWith("pm disable-user") -> Result.success(
                    ShellResult(255, "java.lang.SecurityException: Cannot disable system packages.", 5, false),
                )
                cmd.startsWith("pm suspend") -> Result.success(
                    ShellResult(0, "Package com.miui.analytics new suspended state: true", 5, false),
                )
                else -> Result.success(ShellResult(0, "", 5, false))
            }
        }

        assertTrue(outcome.success)
        assertEquals("suspended", outcome.fallbackAction)
        assertEquals("unsuspend", outcome.snapshotRestoreAction)
    }

    @Test
    fun disableNonDisableOrNoRootAttemptsSuspendFallback() = runBlocking {
        val motorola = ProfileExecutor.executePackageMutationWithFallback(
            op = ProfileOp.DisablePackage("com.motorola.paks.notification"),
            wasAlreadyDisabled = false,
        ) { cmd, _, _ ->
            when {
                cmd.startsWith("pm disable-user") -> Result.success(
                    ShellResult(1, "Failure: package is non-disable", 5, false),
                )
                cmd.startsWith("pm suspend") -> Result.success(
                    ShellResult(0, "Package com.motorola.paks.notification new suspended state: true", 5, false),
                )
                else -> Result.success(ShellResult(0, "", 5, false))
            }
        }
        assertTrue(motorola.success)
        assertEquals("suspended", motorola.fallbackAction)

        val vivo = ProfileExecutor.executePackageMutationWithFallback(
            op = ProfileOp.DisablePackage("com.vivo.devicereg"),
            wasAlreadyDisabled = false,
        ) { cmd, _, _ ->
            when {
                cmd.startsWith("pm disable-user") -> Result.success(
                    ShellResult(255, "java.lang.SecurityException: Cannot disable com.vivo.devicereg no root permission", 5, false),
                )
                cmd.startsWith("pm suspend") -> Result.success(
                    ShellResult(255, "Cannot suspend com.vivo.devicereg, no root permission", 5, false),
                )
                else -> Result.success(ShellResult(0, "", 5, false))
            }
        }
        assertFalse(vivo.success)
        assertFalse(vivo.miuiSecurityBlocked)
        assertTrue(vivo.error!!.contains("Cannot suspend"))
    }
}
