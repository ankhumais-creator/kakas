package id.kodok.bridge.akses

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Binder
import android.os.Bundle
import android.os.IBinder
import android.os.Process
import android.util.Log
import moe.shizuku.api.BinderContainer
import rikka.shizuku.Shizuku
import rikka.shizuku.ShizukuApiConstants.USER_SERVICE_ARG_TOKEN
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Pintu masuk bagi kakas_server: menerima binder server dan meneruskan layanan milik aplikasi klien. */
class AksesProvider : ContentProvider() {

    override fun onCreate(): Boolean = true

    override fun call(method: String, arg: String?, extras: Bundle?): Bundle? {
        val uid = Binder.getCallingUid()
        if (uid != Process.SHELL_UID && uid != Process.ROOT_UID) return null
        extras?.classLoader = BinderContainer::class.java.classLoader
        @Suppress("DEPRECATION")
        val binder = extras?.getParcelable<BinderContainer>(EXTRA_BINDER)?.binder ?: return null
        return when (method) {
            "sendBinder" -> {
                if (!Shizuku.pingBinder()) Shizuku.onBinderReceived(binder, requireContext().packageName)
                Bundle()
            }
            "sendUserService" -> attachUserService(binder, extras.getString(USER_SERVICE_ARG_TOKEN) ?: return null)
            else -> null
        }
    }

    private fun attachUserService(service: IBinder, token: String): Bundle? {
        // Proses Kakas bisa saja baru hidup karena panggilan ini; tunggu binder servernya datang.
        val ready = CountDownLatch(1)
        val listener = Shizuku.OnBinderReceivedListener { ready.countDown() }
        Shizuku.addBinderReceivedListenerSticky(listener)
        return try {
            if (!ready.await(5, TimeUnit.SECONDS)) return null
            Shizuku.attachUserService(service, Bundle().apply { putString(USER_SERVICE_ARG_TOKEN, token) })
            Bundle().apply { putParcelable(EXTRA_BINDER, BinderContainer(Shizuku.getBinder())) }
        } catch (e: Exception) {
            Log.w("KakasAkses", "attachUserService gagal", e)
            null
        } finally {
            Shizuku.removeBinderReceivedListener(listener)
        }
    }

    override fun query(uri: Uri, projection: Array<String>?, selection: String?, selectionArgs: Array<String>?, sortOrder: String?): Cursor? = null
    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?): Int = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<String>?): Int = 0

    private companion object {
        /** Nama tetap dari protokol Shizuku. */
        const val EXTRA_BINDER = "moe.shizuku.privileged.api.intent.extra.BINDER"
    }
}
