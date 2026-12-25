package id.kodok.bridge.akses

import android.content.DialogInterface
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import rikka.shizuku.Shizuku
import rikka.shizuku.ShizukuApiConstants.REQUEST_PERMISSION_REPLY_ALLOWED
import rikka.shizuku.ShizukuApiConstants.REQUEST_PERMISSION_REPLY_IS_ONETIME

/** Jendela "Izinkan aplikasi ini?". Hanya bisa dibuka proses shell (lihat android:permission di manifest). */
class AksesIzinActivity : AppCompatActivity() {

    private var dialog: AlertDialog? = null
    private var answered = false
    private val handler = Handler(Looper.getMainLooper())
    private val onBinder = Shizuku.OnBinderReceivedListener { if (dialog == null && !isFinishing) ask() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Proses Kakas bisa saja baru hidup karena jendela ini; tunggu binder servernya datang.
        handler.postDelayed({ if (dialog == null) finish() }, 5_000L)
        Shizuku.addBinderReceivedListenerSticky(onBinder, handler)
    }

    private fun ask() {
        val packages = packageManager.getPackagesForUid(intent.getIntExtra("uid", -1))
        if (packages.isNullOrEmpty()) return finish()
        val label = runCatching {
            packageManager.getApplicationLabel(packageManager.getApplicationInfo(packages[0], 0)).toString()
        }.getOrDefault(packages[0])

        dialog = MaterialAlertDialogBuilder(this)
            .setTitle("Izinkan $label pakai akses ADB?")
            .setMessage(
                "Aplikasi ini jadi bisa mengubah setelan, memasang, dan menghapus aplikasi tanpa nanya lagi. " +
                    "Izinkan cuma kalau kamu percaya. Bisa dicabut kapan aja di Kakas.\n\n" +
                    packages.joinToString("\n"),
            )
            .setPositiveButton("Izinkan") { _, _ -> answer(true) }
            .setNegativeButton("Jangan") { _, _ -> answer(false) }
            .setCancelable(false)
            .setOnDismissListener { finish() }
            .show()
            .apply {
                // Ketukan diabaikan kalau ada lapisan aplikasi lain di atas jendela ini.
                getButton(DialogInterface.BUTTON_POSITIVE).filterTouchesWhenObscured = true
            }
    }

    private fun answer(allowed: Boolean) {
        if (answered) return
        answered = true
        runCatching {
            Shizuku.dispatchPermissionConfirmationResult(
                intent.getIntExtra("uid", -1),
                intent.getIntExtra("pid", -1),
                intent.getIntExtra("requestCode", -1),
                Bundle().apply {
                    putBoolean(REQUEST_PERMISSION_REPLY_ALLOWED, allowed)
                    // "Jangan" cuma buat kali ini, supaya aplikasinya masih bisa minta lagi.
                    putBoolean(REQUEST_PERMISSION_REPLY_IS_ONETIME, !allowed)
                },
            )
        }
    }

    override fun onDestroy() {
        Shizuku.removeBinderReceivedListener(onBinder)
        handler.removeCallbacksAndMessages(null)
        if (isFinishing && dialog != null) answer(false)
        dialog?.dismiss()
        super.onDestroy()
    }
}
