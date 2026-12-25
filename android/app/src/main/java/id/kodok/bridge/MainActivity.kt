package id.kodok.bridge

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.View
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.PopupMenu
import android.widget.Toast
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import id.kodok.bridge.adb.AdbPairingService
import id.kodok.bridge.adb.AdbState
import id.kodok.bridge.adb.KodokAdbManager
import id.kodok.bridge.bridge.AppIconProvider
import id.kodok.bridge.bridge.KodokRpcRouter
import id.kodok.bridge.databinding.ActivityMainBinding
import id.kodok.bridge.remote.KodokBridgeRuntime
import id.kodok.bridge.snapshot.ProfileExecutor
import id.kodok.bridge.snapshot.SnapshotStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayInputStream

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var runtime: KodokBridgeRuntime
    private lateinit var adbManager: KodokAdbManager
    private lateinit var snapshotStore: SnapshotStore
    private lateinit var profileExecutor: ProfileExecutor
    private lateinit var rpcRouter: KodokRpcRouter
    private lateinit var appIconProvider: AppIconProvider
    private var uiEventListener: KodokBridgeRuntime.EventListener? = null

    private var activeReplyProxy: JavaScriptReplyProxy? = null
    private var fallbackTriggered = false
    private val prefs by lazy { getSharedPreferences("kodok_ui", MODE_PRIVATE) }

    private val notificationPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission(),
    ) { granted ->
        if (granted) {
            launchPairingService()
        } else {
            Toast.makeText(
                this,
                t(
                    "Izinkan notifikasi biar kamu bisa ketik kode pairing 6 digit.",
                    "Allow notifications so you can type the 6-digit pairing code.",
                ),
                Toast.LENGTH_LONG,
            ).show()
        }
    }

    private val installPickLauncher = registerForActivityResult(
        ActivityResultContracts.OpenMultipleDocuments(),
    ) { uris ->
        val inst = runtime.installer ?: return@registerForActivityResult
        if (uris.isNotEmpty()) runtime.scope.launch { inst.stage(uris) }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Bahasa atau zona waktu HP bisa berubah selama prosesnya masih hidup.
        Bahasa.muat(this)
        KodokApp.createNotificationChannels(this)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { view, windowInsets ->
            val bars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            windowInsets
        }

        runtime = KodokBridgeRuntime.getInstance(this)
        adbManager = runtime.adbManager
        snapshotStore = runtime.snapshotStore
        profileExecutor = runtime.profileExecutor
        rpcRouter = runtime.rpcRouter
        appIconProvider = AppIconProvider(applicationContext)

        runtime.attachUiCallbacks(
            getWebSource = { currentWebSource() },
            startPairing = { runOnUiThread { startPairingFlow() } },
        )
        runtime.installer?.picker = {
            runOnUiThread { runCatching { installPickLauncher.launch(arrayOf("*/*")) } }
        }

        uiEventListener = KodokBridgeRuntime.EventListener { payload ->
            runOnUiThread {
                runCatching { activeReplyProxy?.postMessage(payload) }
                refreshNativeTopBar()
            }
        }.also { runtime.registerListener(it) }

        setupTopBar()
        setupWebView()
        observeAdbState()

        // Tombol Kembali menutup lembar yang terbuka dulu, baru keluar.
        onBackPressedDispatcher.addCallback(this) {
            binding.webView.evaluateJavascript(TUTUP_LEMBAR_JS) { ditutup ->
                if (ditutup != "true") {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                    isEnabled = true
                }
            }
        }

        // Try silent auto-connect when Wireless Debugging is already ON
        lifecycleScope.launch {
            adbManager.autoConnectLocal(timeoutMs = 3500L, skipIfBusy = true)
        }
    }

    private fun setupTopBar() {
        refreshNativeTopBar()
        binding.ivKodokLogo.contentDescription = t("Logo Kakas", "Kakas logo")
        binding.btnMenu.contentDescription = t("Menu Sumber Web", "Web source menu")

        binding.btnPanicRestore.setOnClickListener {
            AlertDialog.Builder(this)
                .setTitle(t("Panic Restore Offline", "Offline Panic Restore"))
                .setMessage(
                    t(
                        "Pulihkan semua aplikasi yang dibekukan dan kembalikan layar ke kondisi sebelum Dumbphone Mode?",
                        "Unfreeze every frozen app and put the screen back the way it was before Dumbphone mode?",
                    ),
                )
                .setPositiveButton(t("Pulihkan Sekarang", "Restore now")) { _, _ ->
                    executePanicRestore()
                }
                .setNegativeButton(t("Batal", "Cancel"), null)
                .show()
        }

        binding.btnMenu.setOnClickListener { anchor ->
            val popup = PopupMenu(this, anchor)
            if (BuildConfig.DEBUG) {
                popup.menu.add(0, 1, 0, t("Sumber Web: Offline Bundled", "Web source: Offline bundled"))
                popup.menu.add(0, 3, 2, t("Sumber Web: LAN Dev (${BuildConfig.LAN_DEV_URL})", "Web source: LAN Dev (${BuildConfig.LAN_DEV_URL})"))
            }
            popup.menu.add(0, 4, 3, t("Buka Opsi Pengembang", "Open Developer options"))
            popup.setOnMenuItemClickListener { item ->
                when (item.itemId) {
                    1 -> {
                        prefs.edit().putString(KEY_WEB_SOURCE, "bundled").apply()
                        loadConfiguredWebSource()
                    }
                    3 -> {
                        prefs.edit().putString(KEY_WEB_SOURCE, "lan").apply()
                        loadConfiguredWebSource()
                    }
                    4 -> {
                        startActivity(Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS))
                    }
                }
                true
            }
            popup.show()
        }
    }

    private fun executePanicRestore() {
        binding.btnPanicRestore.isEnabled = false
        lifecycleScope.launch(Dispatchers.IO) {
            if (!adbManager.isConnected) {
                adbManager.autoConnectLocal(timeoutMs = 4000L)
            }
            val result = runCatching { profileExecutor.rollback(null) }
            withContext(Dispatchers.Main) {
                binding.btnPanicRestore.isEnabled = true
                refreshNativeTopBar()
                result.onSuccess { summary ->
                    val msg = if (summary.failedCount > 0) {
                        t(
                            "Sebagian pulih (${summary.restoredCount} kembali, ${summary.failedCount} gagal).",
                            "Partly restored (${summary.restoredCount} back, ${summary.failedCount} failed).",
                        )
                    } else {
                        t(
                            "Pulih! ${summary.restoredCount} item dikembalikan.",
                            "Restored. ${summary.restoredCount} ${if (summary.restoredCount == 1) "item" else "items"} put back.",
                        )
                    }
                    Toast.makeText(
                        this@MainActivity,
                        msg,
                        Toast.LENGTH_LONG,
                    ).show()
                    val remainingActiveId = snapshotStore.getActiveSnapshotId()
                    runCatching {
                        activeReplyProxy?.postMessage(
                            JSONObject().apply {
                                put("jsonrpc", "2.0")
                                put("event", "snapshot.changed")
                                put("params", JSONObject().put("snapshotId", remainingActiveId ?: JSONObject.NULL))
                            }.toString(),
                        )
                    }
                }.onFailure { err ->
                    Toast.makeText(
                        this@MainActivity,
                        t(
                            "Panic Restore butuh Debugging nirkabel aktif: ${err.message}",
                            "Panic Restore needs Wireless debugging on: ${err.message}",
                        ),
                        Toast.LENGTH_LONG,
                    ).show()
                }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain(BUNDLED_DOMAIN)
            .addPathHandler("/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        binding.webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
        }

        binding.webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest,
            ): WebResourceResponse? {
                if (request.url.host == BUNDLED_DOMAIN) {
                    val path = request.url.path ?: "/"
                    if (path.startsWith("/app-icon/") && path.endsWith(".png")) {
                        val encodedPkg = path.removePrefix("/app-icon/").removeSuffix(".png")
                        val pkg = runCatching { Uri.decode(encodedPkg) }.getOrNull().orEmpty()
                        val png = appIconProvider.getIconPng(pkg)
                        return if (png != null) {
                            WebResourceResponse(
                                "image/png",
                                null,
                                200,
                                "OK",
                                mapOf("Cache-Control" to "public, max-age=3600"),
                                ByteArrayInputStream(png),
                            )
                        } else {
                            WebResourceResponse(
                                "text/plain",
                                "utf-8",
                                404,
                                "Not Found",
                                emptyMap(),
                                ByteArrayInputStream(ByteArray(0)),
                            )
                        }
                    }
                    val normalized = if (path == "/" || path.isEmpty()) "/web/index.html"
                    else "/web$path"
                    val mappedUri = request.url.buildUpon().path(normalized).build()
                    return assetLoader.shouldInterceptRequest(mappedUri)
                }
                return super.shouldInterceptRequest(view, request)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest,
            ): Boolean {
                val url = request.url
                if (url.host == BUNDLED_DOMAIN) return false
                val origin = Uri.Builder()
                    .scheme(url.scheme)
                    .encodedAuthority(url.encodedAuthority)
                    .build()
                if (isOriginAllowed(origin, computeAllowedOrigins())) {
                    return false
                }
                runCatching {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                }
                return true
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError,
            ) {
                super.onReceivedError(view, request, error)
                if (request.isForMainFrame && request.url.host != BUNDLED_DOMAIN && !fallbackTriggered) {
                    fallbackTriggered = true
                    Toast.makeText(
                        this@MainActivity,
                        t("Koneksi LAN Dev gagal. Pakai UI offline dari APK.", "LAN Dev connection failed. Using the offline UI in the APK."),
                        Toast.LENGTH_SHORT,
                    ).show()
                    view.loadUrl("https://$BUNDLED_DOMAIN/index.html$parameterBahasa")
                }
            }
        }

        registerWebMessageBridge()
        loadConfiguredWebSource()
    }

    private fun computeAllowedOrigins(): Set<String> {
        val allowedOrigins = mutableSetOf("https://$BUNDLED_DOMAIN")
        if (BuildConfig.DEBUG) {
            runCatching {
                val lan = Uri.parse(BuildConfig.LAN_DEV_URL)
                if (!lan.host.isNullOrBlank()) {
                    val portPart = if (lan.port > 0) ":${lan.port}" else ""
                    allowedOrigins.add("${lan.scheme}://${lan.host}$portPart")
                }
            }
        }
        return allowedOrigins
    }

    private fun registerWebMessageBridge() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        val allowedOrigins = computeAllowedOrigins()
        runCatching { WebViewCompat.removeWebMessageListener(binding.webView, "KodokBridge") }
        WebViewCompat.addWebMessageListener(
            binding.webView,
            "KodokBridge",
            allowedOrigins,
        ) { _, message, sourceOrigin, isMainFrame, replyProxy ->
            if (!isMainFrame) return@addWebMessageListener
            if (!isOriginAllowed(sourceOrigin, allowedOrigins)) return@addWebMessageListener

            activeReplyProxy = replyProxy
            val raw = message.data ?: return@addWebMessageListener
            rpcRouter.handleIncomingMessage(raw) { replyJson ->
                runOnUiThread {
                    runCatching { replyProxy.postMessage(replyJson) }
                }
            }
        }
    }

    private fun isOriginAllowed(origin: Uri, allowed: Set<String>): Boolean {
        val originStr = origin.toString()
        return originStr in allowed
    }

    // Sumber "lan" hanya berlaku di build debug; nilai lain (termasuk "remote" lama) = bundled.
    private fun currentWebSource(): String {
        val mode = prefs.getString(KEY_WEB_SOURCE, "bundled")
        return if (mode == "lan" && BuildConfig.DEBUG) "lan" else "bundled"
    }

    /** Dibaca web/src/logic/bahasa.ts. */
    private val parameterBahasa get() = "?bahasa=${Bahasa.kode}&pilihan=${Bahasa.pilihan}"

    private fun loadConfiguredWebSource() {
        fallbackTriggered = false
        val targetUrl = when (currentWebSource()) {
            "lan" -> "${BuildConfig.LAN_DEV_URL}/app.html"
            else -> "https://$BUNDLED_DOMAIN/index.html"
        } + parameterBahasa
        binding.webView.loadUrl(targetUrl)
    }

    private fun startPairingFlow() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS,
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                notificationPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                return
            }
        }
        launchPairingService()
    }

    private fun launchPairingService() {
        val intent = Intent(this, AdbPairingService::class.java).apply {
            action = AdbPairingService.ACTION_START
        }
        ContextCompat.startForegroundService(this, intent)
    }

    private fun observeAdbState() {
        lifecycleScope.launch {
            adbManager.status.collect {
                refreshNativeTopBar()
            }
        }
    }

    private fun refreshNativeTopBar() {
        val st = adbManager.status.value
        val activeSnapshot = snapshotStore.getActiveSnapshotId()
        binding.btnPanicRestore.visibility = if (activeSnapshot != null) View.VISIBLE else View.GONE

        val brandTitle = "Kakas"
        val (dotRes, text) = when (st.state) {
            AdbState.CONNECTED -> {
                val addr = st.host ?: "127.0.0.1"
                val suffix = st.port?.let { ":$it" } ?: ""
                R.drawable.kodok_dot_online to t("$brandTitle · Terhubung ($addr$suffix)", "$brandTitle · Connected ($addr$suffix)")
            }
            AdbState.PAIRING, AdbState.DISCOVERING ->
                R.drawable.kodok_dot_away to t("$brandTitle · Pairing Aktif", "$brandTitle · Pairing on")
            AdbState.DISCONNECTED ->
                R.drawable.kodok_dot_offline to t("$brandTitle · Terputus", "$brandTitle · Disconnected")
        }
        binding.statusDot.setBackgroundResource(dotRes)
        binding.tvBridgeStatus.text = text
    }

    override fun onDestroy() {
        runtime.detachUiCallbacks()
        runtime.installer?.picker = null
        uiEventListener?.let { runtime.unregisterListener(it) }
        uiEventListener = null
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            runCatching { WebViewCompat.removeWebMessageListener(binding.webView, "KodokBridge") }
        }
        super.onDestroy()
    }

    companion object {
        private const val BUNDLED_DOMAIN = "appassets.kodok.local"
        private const val KEY_WEB_SOURCE = "web_source"

        /** Menekan tombol tutup lembar teratas; true kalau memang ada lembar yang terbuka. */
        private const val TUTUP_LEMBAR_JS =
            "(function(){var t=document.querySelectorAll('[role=dialog] button[aria-label=\"Tutup dialog\"]," +
                "[role=dialog] button[aria-label=\"Close dialog\"]');" +
                "if(!t.length)return false;t[t.length-1].click();return true})()"
    }
}
