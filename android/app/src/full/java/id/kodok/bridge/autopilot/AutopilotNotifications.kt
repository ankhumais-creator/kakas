package id.kodok.bridge.autopilot

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import id.kodok.bridge.MainActivity
import id.kodok.bridge.R
import id.kodok.bridge.t

object AutopilotNotifications {
    const val CHANNEL_SERVICE = "kodok_autopilot_service"
    const val CHANNEL_RESULT = "kodok_autopilot_result"
    const val SERVICE_ID = 4203
    const val RESULT_ID_BASE = 4300

    fun ensureChannels(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_SERVICE, t("Autopilot Kakas", "Kakas Autopilot"), NotificationManager.IMPORTANCE_MIN).apply {
                description = t("Layanan latar belakang buat aturan otomatis dan firewall", "Background service for automatic rules and the firewall")
            },
        )
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_RESULT, t("Hasil Autopilot", "Autopilot results"), NotificationManager.IMPORTANCE_LOW).apply {
                description = t("Hasil aturan otomatis dan tile panel cepat", "Results from automatic rules and Quick Settings tiles")
            },
        )
    }

    private fun openApp(context: Context): PendingIntent = PendingIntent.getActivity(
        context,
        203,
        Intent(context, MainActivity::class.java),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    fun buildServiceNotification(context: Context, ruleCount: Int) =
        NotificationCompat.Builder(context, CHANNEL_SERVICE)
            .setSmallIcon(R.drawable.ic_tile_kakas)
            .setContentTitle(
                if (ruleCount > 0) {
                    t("Autopilot aktif · $ruleCount aturan", "Autopilot on · $ruleCount ${if (ruleCount == 1) "rule" else "rules"}")
                } else {
                    t("Menunggu ADB tersambung", "Waiting for ADB")
                },
            )
            .setContentIntent(openApp(context))
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .build()

    fun postResult(context: Context, id: Int, title: String, text: String) {
        val nm = context.getSystemService(NotificationManager::class.java) ?: return
        ensureChannels(context)
        nm.notify(
            id,
            NotificationCompat.Builder(context, CHANNEL_RESULT)
                .setSmallIcon(R.drawable.ic_tile_kakas)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(NotificationCompat.BigTextStyle().bigText(text))
                .setContentIntent(openApp(context))
                .setAutoCancel(true)
                .build(),
        )
    }
}
