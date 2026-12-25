package id.kodok.bridge.autopilot

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import id.kodok.bridge.MainActivity
import id.kodok.bridge.remote.KodokBridgeRuntime
import id.kodok.bridge.t
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.atomic.AtomicBoolean

abstract class KodokTileBase(private val slot: Int) : TileService() {

    private val pro get() = KodokBridgeRuntime.getInstance(applicationContext).proFeatures as? FullProFeatures
    private val inFlight = AtomicBoolean(false)

    override fun onStartListening() {
        render(busy = inFlight.get())
    }

    private fun render(busy: Boolean) {
        val tile = qsTile ?: return
        val info = pro?.tileInfo(slot)
        tile.label = info?.name ?: "Kakas $slot"
        // Not UNAVAILABLE when empty: the system never delivers clicks to unavailable tiles, and a click
        // on an unassigned tile should open the app.
        tile.state = if (info != null && info.active) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            tile.subtitle = when {
                busy -> t("Memproses…", "Working…")
                info == null || !info.assigned -> t("Atur di Kakas", "Set up in Kakas")
                info.script -> t("Skrip", "Script")
                info.active -> t("Aktif", "On")
                else -> t("Mati", "Off")
            }
        }
        tile.updateTile()
    }

    override fun onClick() {
        val p = pro
        val info = p?.tileInfo(slot)
        if (p == null || info == null || !info.assigned) {
            openApp()
            return
        }
        if (!inFlight.compareAndSet(false, true)) return
        render(busy = true)
        KodokBridgeRuntime.getInstance(applicationContext).scope.launch {
            try {
                p.toggleTile(slot)
            } finally {
                inFlight.set(false)
                withContext(Dispatchers.Main) {
                    runCatching { render(busy = false) }
                }
            }
        }
    }

    private fun openApp() {
        val intent = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startActivityAndCollapse(
                PendingIntent.getActivity(this, 300 + slot, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT),
            )
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }
}

class KodokTile1Service : KodokTileBase(1)
class KodokTile2Service : KodokTileBase(2)
class KodokTile3Service : KodokTileBase(3)
