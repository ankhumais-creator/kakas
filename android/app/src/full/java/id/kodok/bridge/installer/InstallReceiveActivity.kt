package id.kodok.bridge.installer

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.widget.Toast
import id.kodok.bridge.MainActivity
import id.kodok.bridge.remote.KodokBridgeRuntime
import id.kodok.bridge.t
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * "Buka dengan Kodok" / "Bagikan ke Kodok" untuk file APK/APKS/XAPK/APKM. Menyalin file ke staging
 * selagi izin URI masih berlaku (izin berakhir bersama activity ini), lalu membuka MainActivity.
 */
class InstallReceiveActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val runtime = KodokBridgeRuntime.getInstance(this)
        val installer = runtime.installer
        val uris = extractUris(intent)
        if (installer == null || uris.isEmpty()) {
            openMain()
            return
        }
        Toast.makeText(this, t("Menyiapkan file buat dipasang…", "Getting files ready to install…"), Toast.LENGTH_SHORT).show()
        runtime.scope.launch {
            runCatching { installer.stage(uris) }.onFailure { err ->
                val msg = err.message ?: t("Gagal menyiapkan file", "Couldn't prepare the file")
                android.util.Log.w("KodokInstaller", "Receive stage failed", err)
                installer.recordStageError(msg)
                withContext(Dispatchers.Main) {
                    Toast.makeText(this@InstallReceiveActivity, msg, Toast.LENGTH_LONG).show()
                }
            }
            withContext(Dispatchers.Main) { openMain() }
        }
    }

    @Suppress("DEPRECATION")
    private fun extractUris(intent: Intent?): List<Uri> {
        intent ?: return emptyList()
        val raw = when (intent.action) {
            Intent.ACTION_VIEW -> listOfNotNull(intent.data)
            Intent.ACTION_SEND -> listOfNotNull(intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri)
            Intent.ACTION_SEND_MULTIPLE ->
                intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty().filterNotNull()
            else -> emptyList()
        }
        return raw.filter { it.scheme.equals("content", ignoreCase = true) }
    }

    private fun openMain() {
        if (isFinishing || isDestroyed) return
        startActivity(
            Intent(this, MainActivity::class.java).addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP,
            ),
        )
        finish()
    }
}
