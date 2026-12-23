package id.kodok.bridge.bridge

import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.util.LruCache
import id.kodok.bridge.safety.SafetyGuard
import java.io.ByteArrayOutputStream

class AppIconProvider(private val context: Context) {

    private val cache = object : LruCache<String, ByteArray>(4 * 1024 * 1024) {
        override fun sizeOf(key: String, value: ByteArray): Int = value.size
    }

    fun getIconPng(packageName: String): ByteArray? {
        if (!SafetyGuard.isValidPackageName(packageName)) return null
        cache.get(packageName)?.let { return it }

        val pm = context.packageManager
        val drawable: Drawable = runCatching {
            pm.getApplicationIcon(packageName)
        }.getOrElse {
            runCatching {
                val appInfo = pm.getApplicationInfo(
                    packageName,
                    PackageManager.MATCH_DISABLED_COMPONENTS or PackageManager.MATCH_UNINSTALLED_PACKAGES,
                )
                appInfo.loadIcon(pm)
            }.getOrNull() ?: return null
        }

        val png = renderToPng(drawable) ?: return null
        cache.put(packageName, png)
        return png
    }

    private fun renderToPng(drawable: Drawable): ByteArray? {
        return runCatching {
            val size = ICON_SIZE_PX
            val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            try {
                val canvas = Canvas(bitmap)
                if (drawable is BitmapDrawable && drawable.bitmap != null) {
                    drawable.setBounds(0, 0, size, size)
                    drawable.draw(canvas)
                } else {
                    drawable.setBounds(0, 0, size, size)
                    drawable.draw(canvas)
                }
                val out = ByteArrayOutputStream()
                bitmap.compress(Bitmap.CompressFormat.PNG, 90, out)
                out.toByteArray()
            } finally {
                bitmap.recycle()
            }
        }.getOrNull()
    }

    companion object {
        private const val ICON_SIZE_PX = 96
    }
}
