package id.kodok.bridge.autopilot

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.util.Log
import id.kodok.bridge.remote.KodokBridgeRuntime
import kotlinx.coroutines.launch
import java.time.ZoneId

object AutopilotAlarms {
    const val ACTION_ALARM = "id.kodok.bridge.AUTOPILOT_ALARM"
    const val EXTRA_RULE_ID = "rule_id"
    private const val TAG = "KodokAutopilot"

    private val scheduled = mutableSetOf<String>()

    private fun pendingIntent(context: Context, ruleId: String): PendingIntent = PendingIntent.getBroadcast(
        context,
        ruleId.hashCode(),
        Intent(context, AutopilotAlarmReceiver::class.java).apply {
            action = ACTION_ALARM
            data = Uri.parse("kodok://autopilot/rule/$ruleId")
            putExtra(EXTRA_RULE_ID, ruleId)
        },
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    /** Schedules the next occurrence of one enabled time rule (no-op for other rules). */
    @Synchronized
    fun schedule(context: Context, rule: AutopilotRule) {
        val trigger = rule.trigger as? AutopilotTrigger.Time
        if (!rule.enabled || trigger == null) {
            cancel(context, rule.id)
            return
        }
        val am = context.getSystemService(AlarmManager::class.java) ?: return
        val at = AutopilotLogic.nextFireAt(trigger, System.currentTimeMillis(), ZoneId.systemDefault())
        val pi = pendingIntent(context, rule.id)
        val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
        try {
            if (exact) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
            }
        } catch (e: SecurityException) {
            Log.w(TAG, "Alarm exact ditolak, pakai alarm biasa: ${e.message}")
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        }
        scheduled.add(rule.id)
    }

    @Synchronized
    fun cancel(context: Context, ruleId: String) {
        val am = context.getSystemService(AlarmManager::class.java) ?: return
        am.cancel(pendingIntent(context, ruleId))
        scheduled.remove(ruleId)
    }

    /** (Re)schedules every enabled time rule and cancels alarms of rules that are gone/disabled. */
    @Synchronized
    fun scheduleAll(context: Context, rules: List<AutopilotRule>) {
        val live = rules.filter { it.enabled && it.trigger is AutopilotTrigger.Time }
        for (id in scheduled.toList()) {
            if (live.none { it.id == id }) cancel(context, id)
        }
        for (r in live) schedule(context, r)
    }
}

class AutopilotAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != AutopilotAlarms.ACTION_ALARM) return
        val ruleId = intent.getStringExtra(AutopilotAlarms.EXTRA_RULE_ID) ?: return
        val rule = AutopilotStore(context).snapshot().rules.firstOrNull { it.id == ruleId }
        if (rule == null || !rule.enabled || rule.trigger !is AutopilotTrigger.Time) {
            AutopilotAlarms.cancel(context, ruleId)
            return
        }
        // Chain the next occurrence first so a failure below never breaks the schedule.
        AutopilotAlarms.schedule(context, rule)
        runCatching {
            context.startForegroundService(
                Intent(context, AutopilotService::class.java).apply {
                    action = AutopilotService.ACTION_FIRE_RULE
                    putExtra(AutopilotAlarms.EXTRA_RULE_ID, ruleId)
                },
            )
        }.onFailure {
            Log.w("KodokAutopilot", "Service tidak bisa dimulai dari alarm, jalankan langsung: ${it.message}")
            val rt = KodokBridgeRuntime.getInstance(context)
            val pro = rt.proFeatures as? FullProFeatures ?: return
            val pending = goAsync()
            val pm = context.getSystemService(PowerManager::class.java)
            val wl = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "kodok:alarm_fallback")?.apply {
                setReferenceCounted(false)
                runCatching { acquire(35_000L) }
            }
            rt.scope.launch {
                try {
                    pro.fireRule(ruleId)
                } finally {
                    runCatching { if (wl != null && wl.isHeld) wl.release() }
                    pending.finish()
                }
            }
        }
    }
}
