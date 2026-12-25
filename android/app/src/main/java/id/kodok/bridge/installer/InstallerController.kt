package id.kodok.bridge.installer

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Base64
import android.util.Log
import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.safety.SafetyGuard
import id.kodok.bridge.t
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStream
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.ZipFile

/**
 * Installer APK/APKS/XAPK/APKM lewat sesi ADB (uid shell), setara `adb install-multiple`.
 * File staging ada di cache privat; tidak membuat snapshot (lihat rencana: snapshot dibatasi 30).
 */
class InstallerController(
    context: Context,
    private val scope: CoroutineScope,
    private val adb: KodokAdbManager,
    private val emitEvent: (event: String, params: JSONObject) -> Unit,
) {
    private class Part(val file: File, val zipEntry: String?, val size: Long, val name: String)
    private class ObbPart(val file: File, val zipEntry: String, val size: Long, val installPath: String)
    private class Stage(
        val item: InstallStagedItem,
        val dir: File,
        val parts: List<Part>,
        val obbs: List<ObbPart>,
        val sourceZip: File? = null,
        val allApkSizes: Map<String, Long> = emptyMap(),
    )

    private val appContext = context.applicationContext
    private val pm: PackageManager = appContext.packageManager
    private val root = File(appContext.cacheDir, "install")
    private val stages = ConcurrentHashMap<String, Stage>()
    private val order = java.util.Collections.synchronizedList(ArrayList<String>())
    private val busy = AtomicBoolean(false)
    private val pendingErrors = java.util.Collections.synchronizedList(ArrayList<String>())

    @Volatile private var adbInstallCache: Boolean? = null
    @Volatile private var adbInstallCachedAt = 0L

    /** Dipasang oleh MainActivity: membuka pemilih file SAF. */
    @Volatile var picker: (() -> Unit)? = null

    fun recordStageError(message: String) {
        if (message.isNotBlank()) pendingErrors.add(message)
    }

    fun consumePendingErrors(): List<String> = synchronized(pendingErrors) {
        if (pendingErrors.isEmpty()) emptyList()
        else pendingErrors.toList().also { pendingErrors.clear() }
    }

    init {
        // Staging hanya di memori; sisa dari proses sebelumnya tidak bisa dipakai lagi.
        scope.launch(Dispatchers.IO) { runCatching { root.deleteRecursively() } }
    }

    fun pickFiles(): JSONObject {
        val p = picker ?: throw IllegalStateException(t("Buka aplikasi Kakas di HP buat memilih file.", "Open the Kakas app on the phone to pick files."))
        p()
        return JSONObject().put("started", true)
    }

    suspend fun list(): JSONObject = JSONObject().apply {
        val items = JSONArray()
        currentItems().forEach { items.put(it.toJson()) }
        put("items", items)
        put("adbInstallAllowed", adbInstallAllowed() ?: JSONObject.NULL)
        put("busy", busy.get())
        val errs = consumePendingErrors()
        if (errs.isNotEmpty()) put("errors", JSONArray(errs))
    }

    suspend fun remove(stageId: String): JSONObject {
        if (busy.get()) throw IllegalStateException(t("Sedang memasang aplikasi, tunggu sampai selesai", "Installing an app. Wait until it finishes."))
        dropStage(stageId)
        return list()
    }

    private fun currentItems(): List<InstallStagedItem> =
        synchronized(order) { order.toList() }.mapNotNull { stages[it]?.item }

    private fun dropStage(stageId: String) {
        val s = stages.remove(stageId) ?: return
        order.remove(stageId)
        runCatching { s.dir.deleteRecursively() }
    }

    private suspend fun adbInstallAllowed(): Boolean? {
        val brand = "${Build.MANUFACTURER} ${Build.BRAND}".lowercase()
        if (!Regex("xiaomi|redmi|poco").containsMatchIn(brand)) return null
        if (!adb.isConnected) return null
        val now = System.currentTimeMillis()
        if (adbInstallCache != null && now - adbInstallCachedAt < 30_000L) return adbInstallCache
        val v = runCatching { adb.exec("getprop persist.security.adbinstall", timeoutMs = 5_000L).stdout.trim() }
            .getOrNull() ?: return null
        return (v == "1").also {
            adbInstallCache = it
            adbInstallCachedAt = now
        }
    }

    // --- Staging ---

    suspend fun stage(uris: List<Uri>) = withContext(Dispatchers.IO) {
        if (uris.isEmpty()) return@withContext
        val errors = ArrayList<String>()
        val singles = ArrayList<Pair<Stage, PackageInfo>>()
        for (uri in uris) {
            val name = displayName(uri)
            try {
                val staged = stageOne(uri, name)
                if (staged.item.format == InstallFormat.APK) singles.add(staged.stage to staged.info) else add(staged.stage)
            } catch (e: Exception) {
                Log.w("KodokInstaller", "stage failed: $name", e)
                errors.add(e.message ?: t("Gagal membaca $name", "Couldn't read $name"))
            }
        }
        // Beberapa .apk dengan paket sama = base + split: gabung jadi satu item.
        singles.groupBy { it.first.item.packageName }.forEach { (_, group) ->
            if (group.size == 1) {
                add(group[0].first)
            } else {
                runCatching { add(merge(group)) }.onFailure { e ->
                    group.forEach { runCatching { it.first.dir.deleteRecursively() } }
                    errors.add(e.message ?: t("Gagal menggabungkan split", "Couldn't merge the splits"))
                }
            }
        }
        emitEvent("installer.staged", JSONObject().apply {
            put("items", JSONArray().apply { currentItems().forEach { put(it.toJson()) } })
            put("errors", JSONArray(errors))
        })
    }

    private fun add(s: Stage) {
        stages[s.item.stageId] = s
        order.add(s.item.stageId)
    }

    private class Staged(val stage: Stage, val info: PackageInfo) {
        val item get() = stage.item
    }

    private fun stageOne(uri: Uri, fileName: String): Staged {
        val stageId = UUID.randomUUID().toString().substring(0, 12)
        val dir = File(root, stageId).apply { mkdirs() }
        try {
            val src = File(dir, "source.bin")
            val input = appContext.contentResolver.openInputStream(uri)
                ?: throw IllegalArgumentException(t("Nggak bisa membuka $fileName", "Can't open $fileName"))
            input.use { inp -> src.outputStream().use { inp.copyTo(it, 64 * 1024) } }

            val zipNames = runCatching { ZipFile(src).use { z -> z.entries().toList().map { it.name } } }.getOrNull()
            val format = InstallerLogic.detectFormat(fileName, zipNames)
                ?: throw IllegalArgumentException(t("File bukan APK/APKS/XAPK yang valid: $fileName", "Not a valid APK, APKS, or XAPK file: $fileName"))

            val parts: List<Part>
            val parseFile = File(dir, "base.apk")
            var manifestJson: String? = null
            var sourceZip: File? = null
            var allApkSizes: Map<String, Long> = emptyMap()
            val zipSizes = HashMap<String, Long>()
            if (format == InstallFormat.APK) {
                if (!src.renameTo(parseFile)) throw IllegalStateException(t("Gagal menyiapkan $fileName", "Couldn't prepare $fileName"))
                parts = listOf(Part(parseFile, null, parseFile.length(), fileName))
            } else {
                val (selected, mj) = ZipFile(src).use { z ->
                    z.entries().toList().forEach { if (!it.isDirectory) zipSizes[it.name] = it.size }
                    val json = if (format != InstallFormat.XAPK) null else z.getEntry("manifest.json")?.let { e ->
                        z.getInputStream(e).use { readTextBounded(it, MAX_MANIFEST_BYTES) }
                    }
                    val apkEntries = zipSizes.keys.filter { it.lowercase().endsWith(".apk") }.sorted()
                    val sel = InstallerLogic.selectSplits(apkEntries, Build.SUPPORTED_ABIS.toList())
                    if (sel.isEmpty()) throw IllegalArgumentException(t("Nggak ada APK di dalam $fileName", "No APK inside $fileName"))
                    z.getInputStream(z.getEntry(sel.first())).use { inp ->
                        parseFile.outputStream().use { inp.copyTo(it, 64 * 1024) }
                    }
                    sel to json
                }
                manifestJson = mj
                sourceZip = src
                allApkSizes = zipSizes.filterKeys { it.lowercase().endsWith(".apk") }
                parts = selected.map { Part(src, it, zipSizes[it] ?: -1L, InstallerLogic.baseName(it)) }
                if (parts.any { it.size < 0 }) {
                    throw IllegalArgumentException(t("Ukuran entri zip nggak diketahui: $fileName", "Unknown zip entry size: $fileName"))
                }
            }

            val info = archiveInfo(parseFile)
                ?: throw IllegalArgumentException(
                    t("APK nggak bisa dibaca (rusak atau bukan base APK): $fileName", "Can't read the APK (damaged or not a base APK): $fileName"),
                )
            if (!SafetyGuard.isValidPackageName(info.packageName)) {
                throw IllegalArgumentException(t("Nama paket nggak valid: ${info.packageName}", "Invalid package name: ${info.packageName}"))
            }
            val obbEntries = manifestJson?.let { InstallerLogic.parseXapkObbs(it, info.packageName) }
            val obbs = obbEntries?.valid?.mapNotNull { o ->
                val size = zipSizes[o.zipEntry] ?: return@mapNotNull null
                ObbPart(src, o.zipEntry, size, o.installPath)
            }.orEmpty()
            val extraWarnings = ArrayList<String>()
            val rejectedObb = (obbEntries?.rejected?.size ?: 0) +
                (obbEntries?.valid?.size ?: 0) - obbs.size
            if (rejectedObb > 0) {
                extraWarnings.add(
                    t(
                        "$rejectedObb file OBB dengan path nggak aman/nggak ada diabaikan.",
                        "Skipped $rejectedObb OBB ${if (rejectedObb == 1) "file" else "files"} with an unsafe or missing path.",
                    ),
                )
            }
            if (format != InstallFormat.APK) {
                val apkNames = zipSizes.keys.filter { it.lowercase().endsWith(".apk") }
                if (InstallerLogic.abiSplitMissing(apkNames, Build.SUPPORTED_ABIS.toList())) {
                    extraWarnings.add(
                        t(
                            "Paket ini nggak punya split buat CPU HP ini (${Build.SUPPORTED_ABIS.firstOrNull()}); pemasangan kemungkinan gagal.",
                            "This package has no split for this phone's CPU (${Build.SUPPORTED_ABIS.firstOrNull()}). Installing will likely fail.",
                        ),
                    )
                }
            }
            val item = buildItem(stageId, fileName, format, info, parts, obbs, extraWarnings)
            if (format != InstallFormat.APK) {
                runCatching { parseFile.delete() }
            }
            return Staged(Stage(item, dir, parts, obbs, sourceZip, allApkSizes), info)
        } catch (e: Exception) {
            runCatching { dir.deleteRecursively() }
            throw e
        }
    }

    private fun readTextBounded(input: InputStream, maxBytes: Int): String {
        val out = ByteArrayOutputStream()
        val buf = ByteArray(8192)
        while (true) {
            val n = input.read(buf)
            if (n <= 0) break
            if (out.size() + n > maxBytes) {
                throw IllegalArgumentException(
                    t(
                        "manifest.json terlalu besar (maksimal ${maxBytes / (1024 * 1024)} MB)",
                        "manifest.json is too big (max ${maxBytes / (1024 * 1024)} MB)",
                    ),
                )
            }
            out.write(buf, 0, n)
        }
        return out.toString(Charsets.UTF_8.name())
    }

    private fun merge(group: List<Pair<Stage, PackageInfo>>): Stage {
        val base = group.firstOrNull { it.first.item.fileName.lowercase().startsWith("base") }
            ?: group.maxBy { it.first.parts.sumOf { p -> p.size } }
        val ordered = listOf(base) + group.filter { it !== base }
        val first = base.first
        // Label/ikon dibaca dari path lama, jadi item dibuat sebelum folder dipindah.
        val item = buildItem(
            first.item.stageId,
            first.item.fileName + " +${group.size - 1}",
            InstallFormat.APKS,
            base.second,
            ordered.flatMap { it.first.parts },
            emptyList(),
            emptyList(),
        )
        // Semua folder sumber dipindah ke satu folder supaya remove() menghapus semuanya.
        val dir = File(root, "m-${first.item.stageId}").apply { mkdirs() }
        try {
            val parts = ordered.map { (st, _) ->
                val target = File(dir, st.dir.name)
                if (!st.dir.renameTo(target)) {
                    throw IllegalStateException(t("Gagal menggabungkan split ${st.item.fileName}", "Couldn't merge split ${st.item.fileName}"))
                }
                val p = st.parts.single()
                Part(File(target, p.file.name), null, p.size, p.name)
            }
            return Stage(item, dir, parts, emptyList())
        } catch (e: Exception) {
            runCatching { dir.deleteRecursively() }
            throw e
        }
    }

    @Suppress("DEPRECATION")
    private fun archiveInfo(file: File): PackageInfo? =
        pm.getPackageArchiveInfo(file.absolutePath, PackageManager.GET_SIGNING_CERTIFICATES)?.also {
            it.applicationInfo?.sourceDir = file.absolutePath
            it.applicationInfo?.publicSourceDir = file.absolutePath
        }

    private fun buildItem(
        stageId: String,
        fileName: String,
        format: InstallFormat,
        info: PackageInfo,
        parts: List<Part>,
        obbs: List<ObbPart>,
        extraWarnings: List<String>,
    ): InstallStagedItem {
        val app = info.applicationInfo
        val pkg = info.packageName
        val targetSdk = app?.targetSdkVersion ?: 0
        val minSdk = app?.minSdkVersion ?: 0
        val installed = runCatching {
            pm.getPackageInfo(pkg, PackageManager.GET_SIGNING_CERTIFICATES)
        }.getOrNull()
        val installedCode = installed?.longVersionCode
        val mismatch = installed != null &&
            InstallerLogic.signaturesMismatch(certHashes(info, history = false), certHashes(installed, history = true))
        val bypass = InstallerLogic.needsLowSdkBypass(Build.VERSION.SDK_INT, targetSdk)
        val warnings = ArrayList<String>()
        if (minSdk > Build.VERSION.SDK_INT) {
            warnings.add(
                t(
                    "Butuh Android API $minSdk, HP ini API ${Build.VERSION.SDK_INT}: pemasangan bakal gagal.",
                    "Needs Android API $minSdk, this phone is API ${Build.VERSION.SDK_INT}: installing will fail.",
                ),
            )
        }
        warnings.addAll(extraWarnings)
        if (mismatch) {
            warnings.add(
                t(
                    "Signature berbeda dengan app yang terpasang: pemasangan bakal gagal kecuali app lama di-uninstall dulu (datanya hilang).",
                    "The signature doesn't match the installed app: installing will fail unless you uninstall the old app first (its data will be lost).",
                ),
            )
        }
        if (bypass) {
            warnings.add(
                t(
                    "App lama (targetSdk $targetSdk): Kakas pakai bypass blokir Android 14+.",
                    "Old app (targetSdk $targetSdk): Kakas uses the Android 14+ block bypass.",
                ),
            )
        }
        if (obbs.isNotEmpty()) {
            warnings.add(
                t(
                    "${obbs.size} file OBB akan disalin ke Android/obb/$pkg/.",
                    "${obbs.size} OBB ${if (obbs.size == 1) "file" else "files"} will be copied to Android/obb/$pkg/.",
                ),
            )
        }
        val label = runCatching { app?.loadLabel(pm)?.toString() }.getOrNull()?.takeIf { it.isNotBlank() } ?: pkg
        return InstallStagedItem(
            stageId = stageId,
            fileName = fileName,
            format = format,
            packageName = pkg,
            label = label,
            versionName = info.versionName ?: "",
            versionCode = info.longVersionCode,
            installedVersionCode = installedCode,
            kind = InstallerLogic.installKind(info.longVersionCode, installedCode),
            targetSdk = targetSdk,
            minSdk = minSdk,
            sizeBytes = parts.sumOf { it.size } + obbs.sumOf { it.size },
            splitNames = parts.map { it.name },
            obbCount = obbs.size,
            iconDataUrl = runCatching { iconDataUrl(info) }.getOrNull(),
            signatureMismatch = mismatch,
            needsLowSdkBypass = bypass,
            warnings = warnings,
        )
    }

    private fun certHashes(info: PackageInfo, history: Boolean): Set<String> {
        val si = info.signingInfo ?: return emptySet()
        val sigs = buildList {
            si.apkContentsSigners?.let { addAll(it) }
            if (history && !si.hasMultipleSigners()) si.signingCertificateHistory?.let { addAll(it) }
        }
        val md = MessageDigest.getInstance("SHA-256")
        return sigs.map { s -> md.digest(s.toByteArray()).joinToString("") { "%02x".format(it) } }.toSet()
    }

    private fun iconDataUrl(info: PackageInfo): String? {
        val drawable = info.applicationInfo?.loadIcon(pm) ?: return null
        val px = 96
        val bmp = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        drawable.setBounds(0, 0, px, px)
        drawable.draw(canvas)
        val out = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.PNG, 100, out)
        bmp.recycle()
        return "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
    }

    private fun displayName(uri: Uri): String {
        val fromQuery = runCatching {
            appContext.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        }.getOrNull()
        return (fromQuery ?: uri.lastPathSegment?.substringAfterLast('/') ?: "file").ifBlank { "file" }
    }

    // --- Pemasangan ---

    /**
     * [targetAdb] = sesi ADB tujuan (default HP ini). Saat [remote] (HP lain) semua perintah berjalan di
     * HP itu dan tidak ada cek tanda tangan lewat PackageManager HP ini (error `pm install` HP itu
     * dilaporkan apa adanya); bypass target-SDK dihitung ulang dari [remoteSdkInt] HP tujuan bila diketahui.
     */
    fun install(
        stageIds: List<String>,
        grantAll: Boolean,
        allowDowngrade: Boolean,
        targetAdb: KodokAdbManager = adb,
        remote: Boolean = false,
        remoteSdkInt: Int? = null,
        verifySession: () -> Unit = {},
    ): JSONObject {
        verifySession()
        require(stageIds.isNotEmpty()) { t("Pilih minimal satu app", "Pick at least one app") }
        val selected = stageIds.distinct().map { id ->
            stages[id] ?: throw IllegalArgumentException(t("Item nggak ketemu (mungkin sudah dihapus): $id", "Item not found (maybe already removed): $id"))
        }
        if (!targetAdb.isConnected) {
            throw IllegalStateException(
                if (remote) t("HP lain belum tersambung", "The other phone isn't connected yet")
                else t("ADB belum terhubung", "ADB isn't connected"),
            )
        }
        if (!busy.compareAndSet(false, true)) throw IllegalStateException(t("Sedang memasang aplikasi lain", "Another app is being installed"))
        val jobId = UUID.randomUUID().toString().substring(0, 12)
        scope.launch(Dispatchers.IO) {
            val results = JSONArray()
            try {
                for (s in selected) {
                    val r = runCatching { installOne(jobId, s, grantAll, allowDowngrade, targetAdb, remote, remoteSdkInt, verifySession) }.getOrElse { e ->
                        Log.w("KodokInstaller", "install failed ${s.item.packageName}", e)
                        InstallItemResult(s.item.stageId, s.item.packageName, false, null, e.message ?: t("Pemasangan gagal", "Install failed"))
                    }
                    if (r.ok) dropStage(s.item.stageId)
                    results.put(r.toJson())
                }
            } finally {
                busy.set(false)
                emitEvent("installer.done", JSONObject().put("jobId", jobId).put("results", results))
            }
        }
        return JSONObject().put("jobId", jobId)
    }

    private inline fun <T> open(file: File, zipEntry: String?, block: (InputStream) -> T): T =
        if (zipEntry == null) {
            file.inputStream().use { block(it) }
        } else {
            ZipFile(file).use { z ->
                val e = z.getEntry(zipEntry) ?: throw IllegalStateException(t("Entri hilang: $zipEntry", "Missing entry: $zipEntry"))
                z.getInputStream(e).use { block(it) }
            }
        }

    private suspend fun installOne(
        jobId: String,
        s: Stage,
        grantAll: Boolean,
        allowDowngrade: Boolean,
        adb: KodokAdbManager,
        remote: Boolean,
        remoteSdkInt: Int?,
        verifySession: () -> Unit = {},
    ): InstallItemResult {
        verifySession()
        val item = s.item
        fun fail(o: InstallOutcome) = InstallItemResult(item.stageId, item.packageName, false, o.code, o.message)

        // Bypass blokir target-SDK Android 14+ bergantung pada versi Android HP tujuan, bukan HP ini.
        val effectiveSdkInt = if (remote) {
            if (remoteSdkInt != null && remoteSdkInt > 0) {
                remoteSdkInt
            } else {
                verifySession()
                runCatching {
                    adb.exec("getprop ro.build.version.sdk", timeoutMs = 8_000L, detectMiuiBlock = false).stdout.trim().toIntOrNull()
                }.getOrNull() ?: 0
            }
        } else {
            Build.VERSION.SDK_INT
        }
        val lowSdkBypass = if (remote) {
            InstallerLogic.needsLowSdkBypass(effectiveSdkInt, item.targetSdk)
        } else {
            item.needsLowSdkBypass
        }

        // Untuk Mode HP Lain, pilih split ABI sesuai arsitektur CPU HP target.
        val effectiveParts = if (remote && s.sourceZip != null && s.allApkSizes.isNotEmpty()) {
            verifySession()
            val abiRaw = runCatching {
                adb.exec("getprop ro.product.cpu.abilist", timeoutMs = 8_000L, detectMiuiBlock = false).stdout.trim()
                    .ifBlank {
                        adb.exec("getprop ro.product.cpu.abi", timeoutMs = 8_000L, detectMiuiBlock = false).stdout.trim()
                    }
            }.getOrDefault("")
            val remoteAbis = abiRaw.split(',').map { it.trim() }.filter { it.isNotEmpty() }
            if (remoteAbis.isNotEmpty()) {
                val apkList = s.allApkSizes.keys.sorted()
                if (InstallerLogic.abiSplitMissing(apkList, remoteAbis)) {
                    return fail(
                        InstallOutcome(
                            false,
                            "INSTALL_FAILED_NO_MATCHING_ABIS",
                            t(
                                "Paket nggak punya split ABI buat CPU HP lain (${remoteAbis.firstOrNull()}).",
                                "The package has no ABI split for the other phone's CPU (${remoteAbis.firstOrNull()}).",
                            ),
                        ),
                    )
                }
                InstallerLogic.selectSplits(apkList, remoteAbis).map { entry ->
                    val sz = s.allApkSizes[entry] ?: -1L
                    if (sz < 0L) throw IllegalArgumentException(t("Ukuran entri zip nggak diketahui: $entry", "Unknown zip entry size: $entry"))
                    Part(s.sourceZip, entry, sz, InstallerLogic.baseName(entry))
                }
            } else {
                s.parts
            }
        } else {
            s.parts
        }

        val total = effectiveParts.sumOf { it.size }
        val progress = Progress(jobId, item.stageId, total + s.obbs.sumOf { it.size })

        progress.emit("create", t("Menyiapkan sesi pemasangan", "Setting up the install session"), 0L, force = true)
        verifySession()
        val createOut = adb.exec(
            InstallerLogic.buildInstallCreateCommand(total, grantAll, allowDowngrade, lowSdkBypass),
            timeoutMs = 30_000L,
        ).stdout
        val session = InstallerLogic.parseCreatedSession(createOut)
            ?: return fail(InstallerLogic.parseInstallResult(createOut))

        var committed = false
        try {
            var done = 0L
            for ((i, p) in effectiveParts.withIndex()) {
                verifySession()
                val label = t("Mengirim ${p.name} (${i + 1}/${effectiveParts.size})", "Sending ${p.name} (${i + 1}/${effectiveParts.size})")
                progress.emit("write", label, done, force = true)
                val sentBefore = done
                val out = open(p.file, p.zipEntry) { input ->
                    adb.execStreaming(
                        InstallerLogic.buildInstallWriteCommand(session, p.size, InstallerLogic.safeSplitName(p.name, i)),
                        p.size,
                        input,
                        onProgress = { n -> progress.emit("write", label, sentBefore + n) },
                        isComplete = { o ->
                            o.endsWith("\n") && o.lineSequence().any { l ->
                                l.contains("Success") || l.contains("Failure") || l.contains("Error")
                            }
                        },
                    ).stdout
                }
                if (!out.contains("Success")) {
                    val o = InstallerLogic.parseInstallResult(out)
                    return fail(if (out.isBlank()) InstallOutcome(false, null, t("Gagal mengirim ${p.name}", "Couldn't send ${p.name}")) else o)
                }
                done += p.size
            }
            verifySession()
            progress.emit(
                "commit",
                t("Menyelesaikan pemasangan (cek layar HP kalau diminta)", "Finishing the install (check the phone screen if asked)"),
                done,
                force = true,
            )
            val commitOut = adb.exec(InstallerLogic.buildInstallCommitCommand(session), timeoutMs = 180_000L).stdout
            committed = true
            val outcome = InstallerLogic.parseInstallResult(commitOut)
            if (!outcome.ok) return fail(outcome)

            var obbFailed = 0
            var obbDone = done
            for ((i, o) in s.obbs.withIndex()) {
                verifySession()
                val abs = "/sdcard/" + o.installPath
                val dir = abs.substringBeforeLast('/')
                val label = t("Menyalin OBB (${i + 1}/${s.obbs.size})", "Copying OBB (${i + 1}/${s.obbs.size})")
                progress.emit("obb", label, obbDone, force = true)
                val before = obbDone
                val ok = try {
                    val streamOut = open(o.file, o.zipEntry) { input ->
                        adb.execStreaming(
                            InstallerLogic.buildObbWriteCommand(dir, abs, o.size),
                            o.size,
                            input,
                            onProgress = { n -> progress.emit("obb", label, before + n) },
                            isComplete = { out ->
                                out.contains(InstallerLogic.OBB_END_MARKER) || out.contains(InstallerLogic.OBB_FAIL_MARKER)
                            },
                        ).stdout
                    }
                    verifySession()
                    val writeOk = streamOut.contains(InstallerLogic.OBB_END_MARKER) &&
                        !streamOut.contains(InstallerLogic.OBB_FAIL_MARKER)
                    val statOk = writeOk &&
                        adb.exec(InstallerLogic.buildObbStatCommand(abs), timeoutMs = 10_000L).stdout.trim().toLongOrNull() == o.size
                    if (!statOk) {
                        runCatching {
                            verifySession()
                            adb.exec("rm -f -- ${InstallerLogic.shellQuote(abs)}", timeoutMs = 10_000L, detectMiuiBlock = false)
                        }
                    }
                    statOk
                } catch (e: kotlinx.coroutines.CancellationException) {
                    throw e
                } catch (e: Exception) {
                    Log.w("KodokInstaller", "obb copy failed", e)
                    runCatching {
                        verifySession()
                        adb.exec("rm -f -- ${InstallerLogic.shellQuote(abs)}", timeoutMs = 10_000L, detectMiuiBlock = false)
                    }
                    false
                }
                if (!ok) obbFailed++
                obbDone += o.size
            }
            if (obbFailed > 0) {
                return InstallItemResult(
                    item.stageId,
                    item.packageName,
                    false,
                    "OBB_COPY_FAILED",
                    t(
                        "APK terpasang, tapi $obbFailed file OBB gagal disalin. Coba pasang ulang buat menyalin OBB.",
                        "The APK is installed, but $obbFailed OBB ${if (obbFailed == 1) "file" else "files"} failed to copy. " +
                            "Install again to copy the OBB.",
                    ),
                )
            }
            return InstallItemResult(item.stageId, item.packageName, true, null, t("Terpasang", "Installed"))
        } finally {
            if (!committed) {
                runCatching {
                    verifySession()
                    adb.exec(InstallerLogic.buildInstallAbandonCommand(session), timeoutMs = 10_000L)
                }
            }
        }
    }

    companion object {
        private const val MAX_MANIFEST_BYTES = 2 * 1024 * 1024
    }

    private inner class Progress(val jobId: String, val stageId: String, val total: Long) {
        private var lastAt = 0L

        fun emit(step: String, label: String, bytesDone: Long, force: Boolean = false) {
            val now = System.currentTimeMillis()
            if (!force && now - lastAt < 200L) return
            lastAt = now
            emitEvent("installer.progress", JSONObject().apply {
                put("jobId", jobId)
                put("stageId", stageId)
                put("step", step)
                put("label", label)
                put("bytesDone", bytesDone)
                put("bytesTotal", total)
            })
        }
    }
}
