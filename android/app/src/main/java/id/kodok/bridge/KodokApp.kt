package id.kodok.bridge

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import org.conscrypt.Conscrypt
import java.security.Security

class KodokApp : Application() {

    companion object {
        const val CHANNEL_PAIRING = "kodok_pairing_channel"
        const val CHANNEL_STATUS = "kodok_status_channel"

        /** Dipanggil lagi saat bahasa diganti: nama dan keterangan kanal ikut diperbarui. */
        fun createNotificationChannels(context: Context) {
            val nm = context.getSystemService(NotificationManager::class.java) ?: return
            val pairingChannel = NotificationChannel(
                CHANNEL_PAIRING,
                t("Pairing Wireless ADB", "Wireless ADB pairing"),
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = t(
                    "Notifikasi buat isi kode 6 digit Debugging nirkabel",
                    "Notification for typing the 6-digit Wireless debugging code",
                )
            }
            val statusChannel = NotificationChannel(
                CHANNEL_STATUS,
                t("Status Bridge Kakas", "Kakas bridge status"),
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = t("Status layanan pencarian pairing Kakas", "Status of the Kakas pairing discovery service")
            }
            nm.createNotificationChannel(pairingChannel)
            nm.createNotificationChannel(statusChannel)
        }
    }

    override fun onCreate() {
        super.onCreate()
        Bahasa.muat(this)
        installConscrypt()
        createNotificationChannels(this)
    }

    private fun installConscrypt() {
        runCatching {
            if (Security.getProvider("Conscrypt") == null) {
                Security.insertProviderAt(Conscrypt.newProvider(), 1)
            }
        }
    }
}
