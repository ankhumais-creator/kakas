package id.kodok.bridge.snapshot

import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.autopilot.AutopilotStore
import id.kodok.bridge.diag.DumpsysParser
import id.kodok.bridge.doze.DozeLogic
import id.kodok.bridge.doze.DozeManager
import id.kodok.bridge.firewall.FirewallBackend
import id.kodok.bridge.firewall.FirewallManager
import id.kodok.bridge.safety.ProfileOp
import id.kodok.bridge.safety.SafetyGuard
import id.kodok.bridge.t
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicInteger

data class OpExecutionResult(
    val index: Int,
    val type: String,
    val target: String,
    val success: Boolean,
    val error: String? = null,
    val miuiSecurityBlocked: Boolean = false,
    val fallbackAction: String? = null,
    val note: String? = null,
)

data class ApplySummary(
    val snapshotId: String,
    val appliedCount: Int,
    val failedCount: Int,
    val miuiSecurityBlocked: Boolean,
    val results: List<OpExecutionResult>,
)

data class RollbackSummary(
    val snapshotId: String,
    val restoredCount: Int,
    val failedCount: Int,
    val results: List<OpExecutionResult>,
)

class ProfileExecutor(
    private val adb: KodokAdbManager,
    private val store: SnapshotStore,
    private val firewall: FirewallManager = FirewallManager(adb),
    private val doze: DozeManager = DozeManager(adb),
    private val autopilotStore: AutopilotStore? = null,
) {
    private val executionMutex = Mutex()

    private suspend fun execGuarded(
        verifySession: () -> Unit,
        command: String,
        timeoutMs: Long = 15_000L,
        detectMiuiBlock: Boolean = true,
    ): id.kodok.bridge.adb.ShellResult {
        verifySession()
        return adb.exec(command, timeoutMs = timeoutMs, detectMiuiBlock = detectMiuiBlock)
    }

    suspend fun apply(
        profileId: String,
        profileName: String,
        operations: List<ProfileOp>,
        dynamicProtectedPackages: Set<String>,
        verifySession: () -> Unit = {},
        onProgress: (current: Int, total: Int, label: String) -> Unit = { _, _, _ -> },
    ): ApplySummary = executionMutex.withLock {
        verifySession()
        // 1. Validate every operation up-front
        val validated = mutableListOf<ProfileOp>()
        for (op in operations) {
            val check = SafetyGuard.validate(op, dynamicProtectedPackages)
            if (!check.allowed) {
                throw IllegalArgumentException(check.reason ?: t("Operasi ditolak SafetyGuard", "SafetyGuard blocked this action"))
            }
            validated.add(op)
        }

        // 2. Capture baseline snapshot before mutating anything
        val disabledOutput = execGuarded(verifySession, "pm list packages -d", detectMiuiBlock = false).stdout
        val disabledNow = disabledOutput.lineSequence()
            .map { it.removePrefix("package:").trim() }
            .filter { it.isNotEmpty() }
            .toSet()

        // Status terpasang untuk user 0 yang sebenarnya, supaya rollback tidak memasang ulang app
        // yang sejak awal sudah di-uninstall (atau meng-uninstall app yang sudah terpasang).
        val installedUser0: Set<String> =
            if (validated.any { it is ProfileOp.UninstallPackage || it is ProfileOp.InstallExistingPackage }) {
                execGuarded(verifySession, "pm list packages --user 0", detectMiuiBlock = false).stdout.lineSequence()
                    .map { it.removePrefix("package:").trim() }
                    .filter { it.isNotEmpty() }
                    .toSet()
            } else {
                emptySet()
            }

        val pkgSnapshots = validated
            .mapNotNull { op ->
                when (op) {
                    is ProfileOp.DisablePackage -> {
                        val wasEnabled = op.packageName !in disabledNow
                        PackageSnapshotEntry(
                            packageName = op.packageName,
                            wasEnabled = wasEnabled,
                            restoreAction = if (wasEnabled) "enable" else "disable",
                        )
                    }
                    is ProfileOp.EnablePackage -> {
                        val wasEnabled = op.packageName !in disabledNow
                        PackageSnapshotEntry(
                            packageName = op.packageName,
                            wasEnabled = wasEnabled,
                            restoreAction = if (wasEnabled) "enable" else "disable",
                        )
                    }
                    is ProfileOp.UninstallPackage -> {
                        val wasInstalled = op.packageName in installedUser0
                        PackageSnapshotEntry(
                            packageName = op.packageName,
                            wasEnabled = wasInstalled,
                            restoreAction = if (wasInstalled) "install_existing" else "none",
                        )
                    }
                    is ProfileOp.InstallExistingPackage -> {
                        val wasInstalled = op.packageName in installedUser0
                        PackageSnapshotEntry(
                            packageName = op.packageName,
                            wasEnabled = wasInstalled,
                            restoreAction = if (wasInstalled) "none" else "uninstall",
                        )
                    }
                    else -> null
                }
            }
            .distinctBy { it.packageName }
            .toMutableList()

        val settingTargets = validated
            .filterIsInstance<ProfileOp.SetSetting>()
            .distinctBy { "${it.namespace}:${it.key}" }

        val settingSnapshots = mutableListOf<SettingSnapshotEntry>()
        for (setting in settingTargets) {
            val res = execGuarded(verifySession, "settings get ${setting.namespace} ${setting.key}", detectMiuiBlock = false)
            val raw = res.stdout.trim()
            val prevValue = if (raw.isEmpty() || raw == "null") null else raw
            settingSnapshots.add(
                SettingSnapshotEntry(
                    namespace = setting.namespace,
                    key = setting.key,
                    previousValue = prevValue,
                ),
            )
        }

        val bucketTargets = validated
            .filterIsInstance<ProfileOp.SetStandbyBucket>()
            .map { it.packageName }
            .distinct()
        val bucketSnapshots = collectCurrentBuckets(bucketTargets, verifySession)

        val appOpTargets = validated
            .filterIsInstance<ProfileOp.SetAppOps>()
            .distinctBy { "${it.packageName}:${it.op}" }
        val appOpSnapshots = collectCurrentAppOps(appOpTargets, verifySession)

        val firewallOps = validated
            .filterIsInstance<ProfileOp.SetNetworkBlocked>()
            .distinctBy { it.packageName }
        val firewallSnapshots = mutableListOf<FirewallSnapshotEntry>()
        if (firewallOps.isNotEmpty()) {
            verifySession()
            val backend = firewall.backend()
            if (backend == FirewallBackend.CHAIN3 || backend == FirewallBackend.NETPOLICY) {
                for (fop in firewallOps) {
                    verifySession()
                    val wasBlocked = firewall.isBlocked(fop.packageName)
                    if (wasBlocked != null) {
                        firewallSnapshots.add(
                            FirewallSnapshotEntry(
                                packageName = fop.packageName,
                                wasBlocked = wasBlocked,
                            ),
                        )
                    }
                }
            }
        }

        val dozeOps = validated
            .filterIsInstance<ProfileOp.SetDozeWhitelist>()
            .distinctBy { it.packageName }
        val dozeSnapshots = mutableListOf<DozeSnapshotEntry>()
        if (dozeOps.isNotEmpty()) {
            verifySession()
            val userList = runCatching { doze.userWhitelist() }.getOrNull()
            if (userList != null) {
                for (dop in dozeOps) {
                    dozeSnapshots.add(DozeSnapshotEntry(dop.packageName, dop.packageName in userList))
                }
            }
        }

        val snapshotId = newSnapshotId()
        val initialCreatedAt = System.currentTimeMillis()
        val hasRestorableEntries = pkgSnapshots.isNotEmpty() ||
            settingSnapshots.isNotEmpty() ||
            bucketSnapshots.isNotEmpty() ||
            appOpSnapshots.isNotEmpty() ||
            firewallSnapshots.isNotEmpty() ||
            dozeSnapshots.isNotEmpty()
        val currentActive = store.getActiveSnapshotId()?.let { runCatching { store.load(it) }.getOrNull() }
        val preserveActiveMode = currentActive != null &&
            currentActive.profileId in MODE_PROFILE_IDS &&
            profileId !in MODE_PROFILE_IDS
        val shouldActivate = shouldActivateSnapshot(
            newProfileId = profileId,
            hasRestorableEntries = hasRestorableEntries,
            activeProfileId = currentActive?.profileId,
        )

        val snapshotRecord = ProfileSnapshot(
            snapshotId = snapshotId,
            profileId = profileId,
            profileName = profileName,
            createdAt = initialCreatedAt,
            packages = pkgSnapshots,
            settings = settingSnapshots,
            buckets = bucketSnapshots,
            appOps = appOpSnapshots,
            firewall = firewallSnapshots,
            doze = dozeSnapshots,
        )
        if (!preserveActiveMode || hasRestorableEntries) {
            verifySession()
            store.save(snapshotRecord, activate = shouldActivate)
        }

        // 3. Execute sequentially with progress updates
        val results = mutableListOf<OpExecutionResult>()
        var applied = 0
        var failed = 0
        var miuiBlocked = false

        validated.forEachIndexed { idx, op ->
            verifySession()
            val label = describeOp(op)
            onProgress(idx + 1, validated.size, label)

            if (op is ProfileOp.SetNetworkBlocked) {
                val fr = firewall.setBlocked(op.packageName, op.blocked)
                if (fr.ok) {
                    applied++
                    autopilotStore?.setBlocked(op.packageName, op.blocked)
                } else {
                    failed++
                }
                if (fr.miuiSecurityBlocked) miuiBlocked = true
                results.add(
                    OpExecutionResult(
                        index = idx,
                        type = opType(op),
                        target = label,
                        success = fr.ok,
                        error = fr.error,
                        miuiSecurityBlocked = fr.miuiSecurityBlocked,
                    ),
                )
                return@forEachIndexed
            }

            val targetPackageName = when (op) {
                is ProfileOp.UninstallPackage -> op.packageName
                is ProfileOp.DisablePackage -> op.packageName
                else -> null
            }
            if (targetPackageName != null) {
                val outcome = executePackageMutationWithFallback(
                    op = op,
                    wasAlreadyDisabled = targetPackageName in disabledNow,
                ) { cmd, timeoutMs, detectMiuiBlock ->
                    verifySession()
                    runCatching { adb.exec(cmd, timeoutMs = timeoutMs, detectMiuiBlock = detectMiuiBlock) }
                }

                if (outcome.success && outcome.snapshotRestoreAction != null) {
                    val entryIdx = pkgSnapshots.indexOfFirst { it.packageName == targetPackageName }
                    if (entryIdx >= 0) {
                        val existing = pkgSnapshots[entryIdx]
                        pkgSnapshots[entryIdx] = existing.copy(
                            wasEnabled = outcome.snapshotWasEnabled ?: existing.wasEnabled,
                            restoreAction = outcome.snapshotRestoreAction,
                        )
                        store.update(
                            ProfileSnapshot(
                                snapshotId = snapshotId,
                                profileId = profileId,
                                profileName = profileName,
                                createdAt = initialCreatedAt,
                                packages = pkgSnapshots,
                                settings = settingSnapshots,
                                buckets = bucketSnapshots,
                                appOps = appOpSnapshots,
                                firewall = firewallSnapshots,
                                doze = dozeSnapshots,
                            ),
                        )
                    }
                }

                if (outcome.miuiSecurityBlocked) {
                    miuiBlocked = true
                }

                if (outcome.success) {
                    applied++
                } else {
                    failed++
                }
                results.add(
                    OpExecutionResult(
                        index = idx,
                        type = opType(op),
                        target = label,
                        success = outcome.success,
                        error = outcome.error,
                        miuiSecurityBlocked = outcome.miuiSecurityBlocked,
                        fallbackAction = outcome.fallbackAction,
                        note = outcome.note,
                    ),
                )
                return@forEachIndexed
            }

            var shellRes: Result<id.kodok.bridge.adb.ShellResult>
            var resObj: id.kodok.bridge.adb.ShellResult?

            if (op is ProfileOp.EnablePackage) {
                verifySession()
                val enRes = runCatching { adb.exec("pm enable ${op.packageName}", timeoutMs = 15_000L) }
                val enObj = enRes.getOrNull()
                verifySession()
                val unsuspendRes = runCatching { adb.exec("pm unsuspend --user 0 ${op.packageName}", timeoutMs = 15_000L) }
                val unObj = unsuspendRes.getOrNull()
                val blocked = (enObj?.miuiSecurityBlocked == true) || (unObj?.miuiSecurityBlocked == true)
                val enOk = enRes.isSuccess && enObj?.exitCode == 0
                val unOk = unsuspendRes.isSuccess && unObj?.exitCode == 0
                val combinedOk = (enOk || unOk) && !blocked
                if (combinedOk) {
                    shellRes = if (enOk) enRes else unsuspendRes
                    resObj = if (enOk) enObj else unObj
                } else {
                    shellRes = enRes
                    resObj = enObj
                }
            } else {
                val cmd = buildShellCommand(op)
                val timeoutMs = if (op is ProfileOp.CompilePackage) 60_000L else 15_000L
                verifySession()
                shellRes = runCatching { adb.exec(cmd, timeoutMs = timeoutMs) }
                resObj = shellRes.getOrNull()
            }

            val cmdFailure = op is ProfileOp.InstallExistingPackage &&
                resObj?.stdout?.contains("Failure", ignoreCase = true) == true
            val success = shellRes.isSuccess && resObj?.exitCode == 0 && !resObj.miuiSecurityBlocked && !cmdFailure
            if (resObj?.miuiSecurityBlocked == true) {
                miuiBlocked = true
            }

            if (success) {
                applied++
                results.add(
                    OpExecutionResult(
                        index = idx,
                        type = opType(op),
                        target = label,
                        success = true,
                    ),
                )
            } else {
                failed++
                results.add(
                    OpExecutionResult(
                        index = idx,
                        type = opType(op),
                        target = label,
                        success = false,
                        error = shellRes.exceptionOrNull()?.message ?: resObj?.stdout?.ifEmpty { "Exit ${resObj.exitCode}" },
                        miuiSecurityBlocked = resObj?.miuiSecurityBlocked == true,
                    ),
                )
            }
        }

        ApplySummary(
            snapshotId = snapshotId,
            appliedCount = applied,
            failedCount = failed,
            miuiSecurityBlocked = miuiBlocked,
            results = results,
        )
    }

    suspend fun rollback(
        snapshotId: String?,
        verifySession: () -> Unit = {},
    ): RollbackSummary = executionMutex.withLock {
        verifySession()
        val targetId = snapshotId ?: store.getActiveSnapshotId()
            ?: throw IllegalStateException(t("Nggak ada snapshot aktif buat dipulihkan.", "No active snapshot to restore."))
        val snapshot = store.load(targetId)
            ?: throw IllegalStateException(t("File snapshot $targetId nggak ketemu.", "Snapshot file $targetId not found."))

        val results = mutableListOf<OpExecutionResult>()
        var restored = 0
        var failed = 0
        var index = 0

        for (pkg in snapshot.packages) {
            if (!SafetyGuard.isValidPackageName(pkg.packageName)) continue
            if (pkg.restoreAction == "none") continue // status awal sudah sama, tidak ada yang dipulihkan
            verifySession()
            val cmd = when {
                pkg.restoreAction == "install_existing" -> "cmd package install-existing --user 0 ${pkg.packageName}"
                pkg.restoreAction == "uninstall" -> "pm uninstall -k --user 0 ${pkg.packageName}"
                pkg.restoreAction == "unsuspend" -> "pm unsuspend --user 0 ${pkg.packageName}"
                pkg.wasEnabled -> "pm enable ${pkg.packageName}"
                else -> "pm disable-user --user 0 ${pkg.packageName}"
            }
            val res = runCatching { adb.exec(cmd) }
            val rObj = res.getOrNull()
            val ok = res.isSuccess && rObj?.exitCode == 0 && !rObj.miuiSecurityBlocked
            if (ok) restored++ else failed++
            results.add(
                OpExecutionResult(
                    index = index++,
                    type = "restore_package",
                    target = pkg.packageName,
                    success = ok,
                    error = if (ok) null else res.exceptionOrNull()?.message ?: rObj?.stdout,
                    miuiSecurityBlocked = rObj?.miuiSecurityBlocked == true,
                ),
            )
        }

        for (bucket in snapshot.buckets) {
            if (!SafetyGuard.isValidPackageName(bucket.packageName) || !SafetyGuard.isValidBucket(bucket.previousBucket)) {
                continue
            }
            verifySession()
            val res = runCatching {
                adb.exec("am set-standby-bucket ${bucket.packageName} ${bucket.previousBucket}")
            }
            val rObj = res.getOrNull()
            val ok = res.isSuccess && rObj?.exitCode == 0 && !rObj.miuiSecurityBlocked
            if (ok) restored++ else failed++
            results.add(
                OpExecutionResult(
                    index = index++,
                    type = "restore_bucket",
                    target = "${bucket.packageName} -> ${bucket.previousBucket}",
                    success = ok,
                    error = if (ok) null else res.exceptionOrNull()?.message ?: rObj?.stdout,
                    miuiSecurityBlocked = rObj?.miuiSecurityBlocked == true,
                ),
            )
        }

        for (appOp in snapshot.appOps) {
            if (!SafetyGuard.isValidPackageName(appOp.packageName) ||
                !SafetyGuard.isValidAppOpsOp(appOp.op) ||
                !SafetyGuard.isValidAppOpsMode(appOp.previousMode)
            ) {
                continue
            }
            verifySession()
            val res = runCatching {
                adb.exec("cmd appops set ${appOp.packageName} ${appOp.op} ${appOp.previousMode}")
            }
            val rObj = res.getOrNull()
            val ok = res.isSuccess && rObj?.exitCode == 0 && !rObj.miuiSecurityBlocked
            if (ok) restored++ else failed++
            results.add(
                OpExecutionResult(
                    index = index++,
                    type = "restore_appops",
                    target = "${appOp.packageName}:${appOp.op}",
                    success = ok,
                    error = if (ok) null else res.exceptionOrNull()?.message ?: rObj?.stdout,
                    miuiSecurityBlocked = rObj?.miuiSecurityBlocked == true,
                ),
            )
        }

        for (setting in snapshot.settings) {
            if (!SafetyGuard.isValidNamespace(setting.namespace) || !SafetyGuard.isValidSettingKey(setting.key)) continue
            val cmd = if (setting.previousValue == null) {
                "settings delete ${setting.namespace} ${setting.key}"
            } else {
                "settings put ${setting.namespace} ${setting.key} ${SafetyGuard.shellQuote(setting.previousValue)}"
            }
            verifySession()
            val res = runCatching { adb.exec(cmd) }
            val rObj = res.getOrNull()
            val ok = res.isSuccess && rObj?.exitCode == 0 && !rObj.miuiSecurityBlocked
            if (ok) restored++ else failed++
            results.add(
                OpExecutionResult(
                    index = index++,
                    type = "restore_setting",
                    target = "${setting.namespace}.${setting.key}",
                    success = ok,
                    error = if (ok) null else res.exceptionOrNull()?.message ?: rObj?.stdout,
                    miuiSecurityBlocked = rObj?.miuiSecurityBlocked == true,
                ),
            )
        }

        for (fw in snapshot.firewall) {
            if (!SafetyGuard.isValidPackageName(fw.packageName)) continue
            verifySession()
            val fr = firewall.setBlocked(fw.packageName, fw.wasBlocked)
            if (fr.ok) {
                restored++
                autopilotStore?.setBlocked(fw.packageName, fw.wasBlocked)
            } else {
                failed++
            }
            results.add(
                OpExecutionResult(
                    index = index++,
                    type = "restore_firewall",
                    target = "${fw.packageName} -> ${if (fw.wasBlocked) t("diblokir", "blocked") else t("terbuka", "open")}",
                    success = fr.ok,
                    error = fr.error,
                    miuiSecurityBlocked = fr.miuiSecurityBlocked,
                ),
            )
        }

        for (dz in snapshot.doze) {
            if (!SafetyGuard.isValidPackageName(dz.packageName)) continue
            verifySession()
            val res = runCatching { adb.exec(DozeLogic.whitelistCommand(dz.packageName, dz.wasExempt)) }
            val rObj = res.getOrNull()
            val ok = res.isSuccess && rObj?.exitCode == 0 && !rObj.miuiSecurityBlocked
            if (ok) restored++ else failed++
            results.add(
                OpExecutionResult(
                    index = index++,
                    type = "restore_doze",
                    target = "${dz.packageName} -> ${if (dz.wasExempt) t("tanpa batas", "unrestricted") else t("dioptimalkan", "optimized")}",
                    success = ok,
                    error = if (ok) null else res.exceptionOrNull()?.message ?: rObj?.stdout,
                    miuiSecurityBlocked = rObj?.miuiSecurityBlocked == true,
                ),
            )
        }

        if (failed == 0 && store.getActiveSnapshotId() == targetId) {
            store.setActiveSnapshotId(null)
        }

        RollbackSummary(
            snapshotId = targetId,
            restoredCount = restored,
            failedCount = failed,
            results = results,
        )
    }

    private suspend fun collectCurrentAppOps(
        targets: List<ProfileOp.SetAppOps>,
        verifySession: () -> Unit = {},
    ): List<AppOpSnapshotEntry> {
        if (targets.isEmpty()) return emptyList()
        val out = mutableListOf<AppOpSnapshotEntry>()
        for (op in targets) {
            verifySession()
            val res = runCatching {
                adb.exec("cmd appops get --user 0 ${op.packageName} ${op.op}", detectMiuiBlock = false)
            }.getOrNull()
            val prevMode = DumpsysParser.parseAppOpsMode(res?.stdout.orEmpty())
            out.add(
                AppOpSnapshotEntry(
                    packageName = op.packageName,
                    op = op.op,
                    previousMode = prevMode,
                ),
            )
        }
        return out
    }

    private suspend fun collectCurrentBuckets(
        packageNames: List<String>,
        verifySession: () -> Unit = {},
    ): List<BucketSnapshotEntry> {
        if (packageNames.isEmpty()) return emptyList()
        verifySession()
        val script = packageNames.joinToString("; ") {
            "echo \"$it=\$(am get-standby-bucket $it)\""
        }
        val stdout = runCatching { adb.exec(script, timeoutMs = 20_000L, detectMiuiBlock = false).stdout }.getOrDefault("")
        val parsed = mutableMapOf<String, String>()
        for (line in stdout.lineSequence()) {
            val eq = line.indexOf('=')
            if (eq <= 0) continue
            val pkg = line.substring(0, eq).trim()
            val code = line.substring(eq + 1).trim().toIntOrNull()
            parsed[pkg] = when (code) {
                10 -> "active"
                20 -> "working_set"
                30 -> "frequent"
                40 -> "rare"
                45 -> "restricted"
                else -> "active"
            }
        }
        return packageNames.map { pkg ->
            BucketSnapshotEntry(
                packageName = pkg,
                previousBucket = parsed[pkg] ?: "active",
            )
        }
    }

    private fun buildShellCommand(op: ProfileOp): String {
        return when (op) {
            is ProfileOp.DisablePackage -> "pm disable-user --user 0 ${op.packageName}"
            is ProfileOp.EnablePackage ->
                "pm enable ${op.packageName} >/dev/null 2>&1; pm unsuspend --user 0 ${op.packageName}"
            is ProfileOp.UninstallPackage -> "pm uninstall -k --user 0 ${op.packageName}"
            is ProfileOp.InstallExistingPackage -> "cmd package install-existing --user 0 ${op.packageName}"
            is ProfileOp.SetSetting ->
                "settings put ${op.namespace} ${op.key} ${SafetyGuard.shellQuote(op.value)}"
            is ProfileOp.SetStandbyBucket ->
                "am set-standby-bucket ${op.packageName} ${op.bucket}"
            is ProfileOp.SetAppOps ->
                "cmd appops set ${op.packageName} ${op.op} ${op.mode}"
            is ProfileOp.CompilePackage ->
                "cmd package compile -m ${op.mode} ${op.packageName}"
            is ProfileOp.SetGameMode -> when {
                op.mode == "reset" -> "cmd game reset ${op.packageName}"
                op.downscale != null && op.mode == "standard" ->
                    "cmd game set --downscale ${op.downscale} ${op.packageName}"
                op.downscale != null ->
                    "cmd game set --downscale ${op.downscale} ${op.packageName} && cmd game mode ${op.mode} ${op.packageName}"
                else -> "cmd game mode ${op.mode} ${op.packageName}"
            }
            is ProfileOp.SetStayOn -> "svc power stayon ${op.mode}"
            is ProfileOp.ForceStop -> "am force-stop ${op.packageName}"
            is ProfileOp.SetDozeWhitelist -> DozeLogic.whitelistCommand(op.packageName, op.exempt)
            is ProfileOp.SetNetworkBlocked ->
                throw IllegalStateException(t("set_network_blocked ditangani FirewallManager", "set_network_blocked is handled by FirewallManager"))
        }
    }

    private fun opType(op: ProfileOp): String = when (op) {
        is ProfileOp.DisablePackage -> "disable_package"
        is ProfileOp.EnablePackage -> "enable_package"
        is ProfileOp.UninstallPackage -> "uninstall_package"
        is ProfileOp.InstallExistingPackage -> "install_existing_package"
        is ProfileOp.SetSetting -> "set_setting"
        is ProfileOp.SetStandbyBucket -> "set_standby_bucket"
        is ProfileOp.SetAppOps -> "set_appops"
        is ProfileOp.CompilePackage -> "compile_package"
        is ProfileOp.SetGameMode -> "set_game_mode"
        is ProfileOp.SetStayOn -> "set_stay_on"
        is ProfileOp.ForceStop -> "force_stop"
        is ProfileOp.SetNetworkBlocked -> "set_network_blocked"
        is ProfileOp.SetDozeWhitelist -> "set_doze_whitelist"
    }

    private fun describeOp(op: ProfileOp): String = when (op) {
        is ProfileOp.DisablePackage -> op.packageName
        is ProfileOp.EnablePackage -> op.packageName
        is ProfileOp.UninstallPackage -> "uninstall ${op.packageName}"
        is ProfileOp.InstallExistingPackage -> "install-existing ${op.packageName}"
        is ProfileOp.SetSetting -> "${op.namespace}.${op.key}"
        is ProfileOp.SetStandbyBucket -> "${op.packageName} -> ${op.bucket}"
        is ProfileOp.SetAppOps -> "${op.packageName}:${op.op}"
        is ProfileOp.CompilePackage -> "${op.packageName} (${op.mode})"
        is ProfileOp.SetGameMode -> "${op.packageName} (${op.mode}${op.downscale?.let { ", ds=$it" } ?: ""})"
        is ProfileOp.SetStayOn -> "stayon=${op.mode}"
        is ProfileOp.ForceStop -> "force-stop ${op.packageName}"
        is ProfileOp.SetNetworkBlocked ->
            "${op.packageName} internet ${if (op.blocked) t("diblokir", "blocked") else t("dibuka", "unblocked")}"
        is ProfileOp.SetDozeWhitelist ->
            "${op.packageName} ${if (op.exempt) t("tanpa batas baterai", "unrestricted battery") else t("baterai dioptimalkan", "optimized battery")}"
    }

    fun toJson(results: List<OpExecutionResult>): JSONArray {
        return JSONArray().apply {
            for (r in results) {
                put(JSONObject().apply {
                    put("index", r.index)
                    put("type", r.type)
                    put("target", r.target)
                    put("success", r.success)
                    if (r.error != null) put("error", r.error)
                    if (r.miuiSecurityBlocked) put("miuiSecurityBlocked", true)
                    if (r.fallbackAction != null) put("fallbackAction", r.fallbackAction)
                    if (r.note != null) put("note", r.note)
                })
            }
        }
    }

    companion object {
        private val snapshotCounter = AtomicInteger(0)

        internal fun newSnapshotId(): String = "snap_${System.currentTimeMillis()}_${snapshotCounter.incrementAndGet()}"
        internal val MODE_PROFILE_IDS = setOf("strict", "deep_work", "night_detox", "imported_preset")

        internal data class PackageMutationOutcome(
            val success: Boolean,
            val error: String? = null,
            val miuiSecurityBlocked: Boolean = false,
            val fallbackAction: String? = null,
            val note: String? = null,
            val snapshotRestoreAction: String? = null,
            val snapshotWasEnabled: Boolean? = null,
        )

        internal fun isUninstallRootOnlyError(output: String?): Boolean {
            return output != null &&
                output.contains("only root can delete system app for a particular user", ignoreCase = true)
        }

        internal fun isDisableSystemBlockedError(output: String?): Boolean {
            if (output == null) return false
            return output.contains("Cannot disable system packages", ignoreCase = true) ||
                output.contains("package is non-disable", ignoreCase = true) ||
                (output.contains("cannot disable", ignoreCase = true) && output.contains("no root permission", ignoreCase = true))
        }

        internal fun isDisableNoOpState(stdout: String): Boolean {
            val lower = stdout.lowercase()
            return lower.contains("new state: default") || lower.contains("new state: enabled")
        }

        internal fun isDisableSucceeded(exitCode: Int, stdout: String, miuiBlocked: Boolean): Boolean {
            if (exitCode != 0 || miuiBlocked) return false
            val lower = stdout.lowercase()
            if (lower.contains("failure") ||
                lower.contains("exception") ||
                lower.contains("cannot disable") ||
                lower.contains("non-disable") ||
                isDisableNoOpState(stdout)
            ) {
                return false
            }
            return true
        }

        internal fun isSuspendSucceeded(exitCode: Int, stdout: String, miuiBlocked: Boolean): Boolean {
            if (exitCode != 0 || miuiBlocked) return false
            val lower = stdout.lowercase()
            if (lower.contains("failure") ||
                lower.contains("exception") ||
                lower.contains("cannot suspend") ||
                lower.contains("new suspended state: false")
            ) {
                return false
            }
            return true
        }

        internal suspend fun executePackageMutationWithFallback(
            op: ProfileOp,
            wasAlreadyDisabled: Boolean,
            exec: suspend (command: String, timeoutMs: Long, detectMiuiBlock: Boolean) -> Result<id.kodok.bridge.adb.ShellResult>,
        ): PackageMutationOutcome {
            when (op) {
                is ProfileOp.UninstallPackage -> {
                    val res = exec("pm uninstall -k --user 0 ${op.packageName}", 15_000L, true)
                    val resObj = res.getOrNull()
                    if (res.isSuccess &&
                        resObj != null &&
                        resObj.exitCode == 0 &&
                        !resObj.miuiSecurityBlocked &&
                        !resObj.stdout.contains("Failure", ignoreCase = true)
                    ) {
                        return PackageMutationOutcome(success = true)
                    }

                    if (resObj != null && isUninstallRootOnlyError(resObj.stdout)) {
                        val disRes = exec("pm disable-user --user 0 ${op.packageName}", 15_000L, true)
                        val disObj = disRes.getOrNull()
                        if (disRes.isSuccess &&
                            disObj != null &&
                            isDisableSucceeded(disObj.exitCode, disObj.stdout, disObj.miuiSecurityBlocked)
                        ) {
                            exec("am force-stop ${op.packageName}", 8_000L, false)
                            return PackageMutationOutcome(
                                success = true,
                                fallbackAction = "disabled",
                                note = t(
                                    "Android 17 membatasi uninstall aplikasi sistem tanpa root; otomatis dibekukan (disable-user).",
                                    "Android 17 limits uninstalling system apps without root, so it was frozen instead (disable-user).",
                                ),
                                snapshotRestoreAction = if (wasAlreadyDisabled) "none" else "enable",
                                snapshotWasEnabled = !wasAlreadyDisabled,
                            )
                        }

                        if (disObj?.miuiSecurityBlocked != true) {
                            val susRes = exec("pm suspend --user 0 ${op.packageName}", 15_000L, true)
                            val susObj = susRes.getOrNull()
                            if (susRes.isSuccess &&
                                susObj != null &&
                                isSuspendSucceeded(susObj.exitCode, susObj.stdout, susObj.miuiSecurityBlocked)
                            ) {
                                exec("am force-stop ${op.packageName}", 8_000L, false)
                                return PackageMutationOutcome(
                                    success = true,
                                    fallbackAction = "suspended",
                                    note = t(
                                        "Android 17 & ROM membatasi uninstall/disable aplikasi sistem tanpa root; otomatis dibekukan (suspend).",
                                        "Android 17 and the ROM limit uninstalling or disabling system apps without root, so it was frozen instead (suspend).",
                                    ),
                                    snapshotRestoreAction = "unsuspend",
                                    snapshotWasEnabled = true,
                                )
                            }
                            val blocked = (disObj?.miuiSecurityBlocked == true) || (susObj?.miuiSecurityBlocked == true)
                            return PackageMutationOutcome(
                                success = false,
                                error = t(
                                    "Android 17 membatasi uninstall aplikasi sistem tanpa root, dan ROM juga nggak ngizinin paket ini dibekukan.",
                                    "Android 17 limits uninstalling system apps without root, and the ROM also refused to freeze this package.",
                                ),
                                miuiSecurityBlocked = blocked,
                            )
                        }

                        return PackageMutationOutcome(
                            success = false,
                            error = t(
                                    "Android 17 membatasi uninstall aplikasi sistem tanpa root, dan ROM juga nggak ngizinin paket ini dibekukan.",
                                    "Android 17 limits uninstalling system apps without root, and the ROM also refused to freeze this package.",
                                ),
                            miuiSecurityBlocked = true,
                        )
                    }

                    return PackageMutationOutcome(
                        success = false,
                        error = res.exceptionOrNull()?.message ?: resObj?.stdout?.ifEmpty { "Exit ${resObj.exitCode}" },
                        miuiSecurityBlocked = resObj?.miuiSecurityBlocked == true,
                    )
                }

                is ProfileOp.DisablePackage -> {
                    val res = exec("pm disable-user --user 0 ${op.packageName}", 15_000L, true)
                    val resObj = res.getOrNull()
                    if (res.isSuccess &&
                        resObj != null &&
                        isDisableSucceeded(resObj.exitCode, resObj.stdout, resObj.miuiSecurityBlocked)
                    ) {
                        return PackageMutationOutcome(success = true)
                    }

                    if (resObj != null &&
                        !resObj.miuiSecurityBlocked &&
                        (isDisableSystemBlockedError(resObj.stdout) || (resObj.exitCode == 0 && isDisableNoOpState(resObj.stdout)))
                    ) {
                        val susRes = exec("pm suspend --user 0 ${op.packageName}", 15_000L, true)
                        val susObj = susRes.getOrNull()
                        if (susRes.isSuccess &&
                            susObj != null &&
                            isSuspendSucceeded(susObj.exitCode, susObj.stdout, susObj.miuiSecurityBlocked)
                        ) {
                            exec("am force-stop ${op.packageName}", 8_000L, false)
                            return PackageMutationOutcome(
                                success = true,
                                fallbackAction = "suspended",
                                note = t(
                                    "ROM memblokir disable aplikasi sistem; otomatis dibekukan (suspend).",
                                    "The ROM blocks disabling system apps, so it was frozen instead (suspend).",
                                ),
                                snapshotRestoreAction = "unsuspend",
                                snapshotWasEnabled = true,
                            )
                        }
                        return PackageMutationOutcome(
                            success = false,
                            error = susRes.exceptionOrNull()?.message
                                ?: susObj?.stdout?.ifEmpty { "Exit ${susObj.exitCode}" }
                                ?: resObj.stdout,
                            miuiSecurityBlocked = susObj?.miuiSecurityBlocked == true,
                        )
                    }

                    return PackageMutationOutcome(
                        success = false,
                        error = res.exceptionOrNull()?.message ?: resObj?.stdout?.ifEmpty { "Exit ${resObj.exitCode}" },
                        miuiSecurityBlocked = resObj?.miuiSecurityBlocked == true,
                    )
                }

                else -> throw IllegalArgumentException(
                    t("Operasi paket ini nggak bisa lewat fallback: $op", "The fallback can't handle this package action: $op"),
                )
            }
        }

        internal fun shouldActivateSnapshot(
            newProfileId: String,
            hasRestorableEntries: Boolean,
            activeProfileId: String?,
        ): Boolean {
            if (!hasRestorableEntries) return false
            if (activeProfileId != null && activeProfileId in MODE_PROFILE_IDS && newProfileId !in MODE_PROFILE_IDS) {
                return false
            }
            return true
        }
    }
}
