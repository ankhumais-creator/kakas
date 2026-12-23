package id.kodok.bridge

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import org.conscrypt.Conscrypt
import java.security.Security

class KodokApp : Application() {

    companion object {
        const val CHANNEL_PAIRING = "kodok_pairing_channel"
        const val CHANNEL_STATUS = "kodok_status_channel"
    }

    override fun onCreate() {
        super.onCreate()
        installConscrypt()
        createNotificationChannels()
    }

    private fun installConscrypt() {
        runCatching {
            if (Security.getProvider("Conscrypt") == null) {
                Security.insertProviderAt(Conscrypt.newProvider(), 1)
            }
        }
    }

    private fun createNotificationChannels() {
        val nm = getSystemService(NotificationManager::class.java) ?: return
        val pairingChannel = NotificationChannel(
            CHANNEL_PAIRING,
            getString(R.string.pairing_channel_name),
            NotificationManager.IMPORTANCE_HIGH,
        ).apply {
            description = "Notifikasi input 6-digit kode Wireless Debugging"
        }
        val statusChannel = NotificationChannel(
            CHANNEL_STATUS,
            getString(R.string.status_channel_name),
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Status layanan discovery pairing Kakas"
        }
        nm.createNotificationChannel(pairingChannel)
        nm.createNotificationChannel(statusChannel)
    }
}
