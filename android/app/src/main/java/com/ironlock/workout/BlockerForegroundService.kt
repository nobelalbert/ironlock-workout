package com.ironlock.workout

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat

/**
 * Shared preference storage synchronizing IronLock's earned screen-time vault
 * between the Capacitor WebView plugin, foreground monitor service, and lock gate.
 */
object VaultPrefs {
    private const val PREFS_NAME = "ironlock_vault_prefs"
    private const val KEY_BANK_SECONDS = "bank_seconds"
    private const val KEY_LOCK_ENABLED = "lock_enabled"
    private const val KEY_STRICTNESS = "strictness"
    private const val KEY_BLOCKED_PACKAGES = "blocked_packages"

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun saveState(
        context: Context,
        bankSeconds: Long,
        lockEnabled: Boolean,
        strictness: String,
        blockedPackages: Set<String>
    ) {
        prefs(context).edit()
            .putLong(KEY_BANK_SECONDS, bankSeconds.coerceAtLeast(0L))
            .putBoolean(KEY_LOCK_ENABLED, lockEnabled)
            .putString(KEY_STRICTNESS, strictness)
            .putStringSet(KEY_BLOCKED_PACKAGES, blockedPackages)
            .apply()
    }

    fun getBankSeconds(context: Context): Long =
        prefs(context).getLong(KEY_BANK_SECONDS, 300L).coerceAtLeast(0L)

    fun setBankSeconds(context: Context, bankSeconds: Long) {
        prefs(context).edit()
            .putLong(KEY_BANK_SECONDS, bankSeconds.coerceAtLeast(0L))
            .apply()
    }

    fun isLockEnabled(context: Context): Boolean =
        prefs(context).getBoolean(KEY_LOCK_ENABLED, true)

    fun getStrictness(context: Context): String =
        prefs(context).getString(KEY_STRICTNESS, "gate") ?: "gate"

    fun getBlockedPackages(context: Context): Set<String> =
        prefs(context).getStringSet(KEY_BLOCKED_PACKAGES, emptySet())?.toSet() ?: emptySet()
}

/**
 * Policy-compliant Android Foreground Service (`FOREGROUND_SERVICE_SPECIAL_USE`) that
 * polls `UsageStatsManager.queryEvents(...)` every 1.5s while the screen is interactive,
 * pauses on `ACTION_SCREEN_OFF`, decrements earned `bankSeconds`, and launches
 * `BlockerActivity` when a guarded app is foregrounded with `bankSeconds <= 0`.
 */
class BlockerForegroundService : Service() {

    private var workerThread: HandlerThread? = null
    private var workerHandler: Handler? = null
    private var isScreenInteractive: Boolean = true
    private var lastTrackedPackage: String? = null
    private var lastTickElapsedMs: Long = 0L
    private var accumulatedDrainMs: Long = 0L
    private var lastGateLaunchMs: Long = 0L

    private val screenStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    isScreenInteractive = false
                    lastTickElapsedMs = 0L
                    accumulatedDrainMs = 0L
                }
                Intent.ACTION_SCREEN_ON, Intent.ACTION_USER_PRESENT -> {
                    isScreenInteractive = true
                    lastTickElapsedMs = SystemClock.elapsedRealtime()
                    scheduleNextPoll(250L)
                }
            }
        }
    }

    private val pollRunnable = Runnable {
        pollForegroundUsage()
        if (isScreenInteractive && isRunning) {
            scheduleNextPoll(POLL_INTERVAL_MS)
        }
    }

    override fun onCreate() {
        super.onCreate()
        isRunning = true

        val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager
        isScreenInteractive = powerManager?.isInteractive ?: true

        ensureNotificationChannel()
        startAsSpecialUseForeground(buildNotification(VaultPrefs.getBankSeconds(this), null))

        val filter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_USER_PRESENT)
        }
        registerReceiver(screenStateReceiver, filter)

        workerThread = HandlerThread("IronLockBlockerWorker").apply { start() }
        workerHandler = Handler(workerThread!!.looper)
        lastTickElapsedMs = SystemClock.elapsedRealtime()
        if (isScreenInteractive) {
            scheduleNextPoll(POLL_INTERVAL_MS)
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        updateNotification(VaultPrefs.getBankSeconds(this), lastTrackedPackage)
        if (isScreenInteractive) {
            scheduleNextPoll(POLL_INTERVAL_MS)
        }
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        isRunning = false
        workerHandler?.removeCallbacks(pollRunnable)
        workerThread?.quitSafely()
        workerThread = null
        workerHandler = null
        try {
            unregisterReceiver(screenStateReceiver)
        } catch (_: IllegalArgumentException) {
            // Receiver was already unregistered
        }
        super.onDestroy()
    }

    private fun scheduleNextPoll(delayMs: Long) {
        val handler = workerHandler ?: return
        handler.removeCallbacks(pollRunnable)
        handler.postDelayed(pollRunnable, delayMs)
    }

    private fun pollForegroundUsage() {
        if (!isScreenInteractive) return
        if (!VaultPrefs.isLockEnabled(this)) return

        val blockedPackages = VaultPrefs.getBlockedPackages(this)
        if (blockedPackages.isEmpty()) return

        val detected = queryCurrentForegroundPackage()
        if (detected != null) {
            lastTrackedPackage = detected
        }

        val activePackage = lastTrackedPackage ?: return
        if (activePackage == packageName) {
            accumulatedDrainMs = 0L
            lastTickElapsedMs = SystemClock.elapsedRealtime()
            return
        }

        if (!blockedPackages.contains(activePackage)) {
            accumulatedDrainMs = 0L
            lastTickElapsedMs = SystemClock.elapsedRealtime()
            return
        }

        val nowElapsed = SystemClock.elapsedRealtime()
        val deltaMs = if (lastTickElapsedMs > 0L) {
            (nowElapsed - lastTickElapsedMs).coerceIn(0L, 5_000L)
        } else {
            POLL_INTERVAL_MS
        }
        lastTickElapsedMs = nowElapsed

        var bankSeconds = VaultPrefs.getBankSeconds(this)
        if (bankSeconds > 0L) {
            accumulatedDrainMs += deltaMs
            val wholeSeconds = accumulatedDrainMs / 1000L
            if (wholeSeconds > 0L) {
                accumulatedDrainMs %= 1000L
                bankSeconds = (bankSeconds - wholeSeconds).coerceAtLeast(0L)
                VaultPrefs.setBankSeconds(this, bankSeconds)
                updateNotification(bankSeconds, activePackage)
            }
        }

        if (bankSeconds <= 0L) {
            launchLockGate(activePackage, VaultPrefs.getStrictness(this))
        }
    }

    private fun queryCurrentForegroundPackage(): String? {
        val usageStatsManager =
            getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager ?: return null
        val endTime = System.currentTimeMillis()
        val startTime = endTime - USAGE_QUERY_WINDOW_MS
        val events = usageStatsManager.queryEvents(startTime, endTime) ?: return null

        val event = UsageEvents.Event()
        var latestPackage: String? = null
        var latestTimestamp = 0L

        while (events.hasNextEvent()) {
            events.getNextEvent(event)
            val isForegroundEvent =
                event.eventType == UsageEvents.Event.ACTIVITY_RESUMED ||
                    @Suppress("DEPRECATION")
                    (event.eventType == UsageEvents.Event.MOVE_TO_FOREGROUND)

            if (isForegroundEvent && event.timeStamp >= latestTimestamp && !event.packageName.isNullOrEmpty()) {
                latestTimestamp = event.timeStamp
                latestPackage = event.packageName
            }
        }
        return latestPackage
    }

    private fun launchLockGate(blockedPackage: String, strictness: String) {
        val now = SystemClock.elapsedRealtime()
        if (now - lastGateLaunchMs < GATE_LAUNCH_COOLDOWN_MS) {
            return
        }
        lastGateLaunchMs = now

        val intent = Intent(this, BlockerActivity::class.java).apply {
            addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP
            )
            putExtra(BlockerActivity.EXTRA_BLOCKED_PACKAGE, blockedPackage)
            putExtra(BlockerActivity.EXTRA_STRICTNESS, strictness)
        }
        startActivity(intent)
    }

    private fun startAsSpecialUseForeground(notification: Notification) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceCompat.startForeground(
                this,
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = getSystemService(NotificationManager::class.java) ?: return
            val channel = NotificationChannel(
                CHANNEL_ID,
                "IronLock Screen-Time Guardian",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Monitors guarded apps against your earned IronLock workout screen-time balance."
                setShowBadge(false)
            }
            manager.createNotificationChannel(channel)
        }
    }

    private fun updateNotification(bankSeconds: Long, activePackage: String?) {
        val manager = getSystemService(NotificationManager::class.java) ?: return
        manager.notify(NOTIFICATION_ID, buildNotification(bankSeconds, activePackage))
    }

    private fun buildNotification(bankSeconds: Long, activePackage: String?): Notification {
        val openAppIntent = Intent(this, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val formattedTime = formatDuration(bankSeconds)
        val statusLine = if (activePackage != null && VaultPrefs.getBlockedPackages(this).contains(activePackage)) {
            "Guarding $activePackage • $formattedTime remaining"
        } else {
            "Vault balance: $formattedTime • Complete reps to earn more"
        }

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_lock)
            .setContentTitle("IronLock Vault Active")
            .setContentText(statusLine)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(pendingIntent)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    private fun formatDuration(totalSeconds: Long): String {
        val mins = totalSeconds / 60L
        val secs = totalSeconds % 60L
        return String.format("%02d:%02d", mins, secs)
    }

    companion object {
        private const val CHANNEL_ID = "ironlock_vault_monitor"
        private const val NOTIFICATION_ID = 7401
        private const val POLL_INTERVAL_MS = 1_500L
        private const val USAGE_QUERY_WINDOW_MS = 6_000L
        private const val GATE_LAUNCH_COOLDOWN_MS = 2_500L

        @Volatile
        var isRunning: Boolean = false
            private set
    }
}
