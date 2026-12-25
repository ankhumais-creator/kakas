package id.kodok.bridge.autopilot

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import id.kodok.bridge.akses.AksesManager
import id.kodok.bridge.firewall.FirewallBackend

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val data = AutopilotStore(context).snapshot()
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
                val shouldRun = AutopilotLogic.shouldServiceRun(
                    enabledRuleCount = data.rules.count { it.enabled },
                    blockedCount = data.blockedPackages.size,
                    backend = FirewallBackend.UNKNOWN, // backend is unknown until ADB connects after boot
                )
                if (data.config.startOnBoot && (shouldRun || AksesManager.isEnabled(context))) AutopilotService.sync(context, true)
            }
            Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED -> {
                // Jadwalkan ulang alarm langsung meski AutopilotService sedang tidak aktif.
                AutopilotAlarms.scheduleAll(context, data.rules)
                AutopilotService.sync(context, false)
            }
        }
    }
}
