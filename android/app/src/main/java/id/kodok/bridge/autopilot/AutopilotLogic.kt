package id.kodok.bridge.autopilot

import id.kodok.bridge.firewall.FirewallBackend
import java.time.ZoneId

data class BatteryStep(val armed: Boolean, val fire: Boolean)

/** Pure scheduling / debounce logic (no Android framework). */
object AutopilotLogic {

    /** Next instant strictly after [nowMillis] at hour:minute on an allowed ISO day (empty = every day). */
    fun nextFireAt(trigger: AutopilotTrigger.Time, nowMillis: Long, zone: ZoneId): Long {
        val today = java.time.Instant.ofEpochMilli(nowMillis).atZone(zone).toLocalDate()
        for (offset in 0L..7L) {
            val date = today.plusDays(offset)
            if (trigger.days.isNotEmpty() && date.dayOfWeek.value !in trigger.days) continue
            val candidate = date.atTime(trigger.hour, trigger.minute).atZone(zone).toInstant().toEpochMilli()
            if (candidate > nowMillis) return candidate
        }
        // Unreachable for a validated trigger (days is a non-empty subset of 1..7 or empty).
        return today.plusDays(1).atTime(trigger.hour, trigger.minute).atZone(zone).toInstant().toEpochMilli()
    }

    const val BATTERY_REARM_MARGIN = 2
    const val CHARGING_DEBOUNCE_MS = 30_000L

    /** A battery rule created while already below the threshold is not armed until it is re-armed. */
    fun batteryInitialArmed(level: Int, percent: Int): Boolean = level >= percent

    fun batteryStep(armed: Boolean, level: Int, charging: Boolean, percent: Int): BatteryStep {
        if (charging) return BatteryStep(armed = true, fire = false)
        if (level >= percent + BATTERY_REARM_MARGIN) return BatteryStep(armed = true, fire = false)
        if (armed && level < percent) return BatteryStep(armed = false, fire = true)
        return BatteryStep(armed = armed, fire = false)
    }

    fun chargingDebounceAllows(lastFiredAt: Long?, nowMillis: Long, windowMs: Long = CHARGING_DEBOUNCE_MS): Boolean =
        lastFiredAt == null || nowMillis - lastFiredAt >= windowMs

    /**
     * The Autopilot service runs iff there is at least one enabled rule, or blocked packages exist while the
     * firewall backend is still unknown or chain3 (chain3 rules vanish on reboot and must be re-applied).
     */
    fun shouldServiceRun(enabledRuleCount: Int, blockedCount: Int, backend: FirewallBackend): Boolean {
        if (enabledRuleCount > 0) return true
        return blockedCount > 0 && (backend == FirewallBackend.UNKNOWN || backend == FirewallBackend.CHAIN3)
    }
}
