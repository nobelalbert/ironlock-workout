package com.ironlock.workout

import android.app.AppOpsManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Process
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "ScreenLock")
class ScreenLockPlugin : Plugin() {

    @PluginMethod
    override fun checkPermissions(call: PluginCall) {
        val result = JSObject()
        result.put("usageStats", hasUsageStatsPermission(context))
        result.put("overlay", hasOverlayPermission(context))
        result.put("serviceRunning", BlockerForegroundService.isRunning)
        call.resolve(result)
    }

    @PluginMethod
    fun requestUsageStatsPermission(call: PluginCall) {
        try {
            val intent = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                data = Uri.parse("package:${context.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            if (intent.resolveActivity(context.packageManager) != null) {
                context.startActivity(intent)
            } else {
                val fallback = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(fallback)
            }
            call.resolve(JSObject().put("opened", true))
        } catch (ex: Exception) {
            call.reject("Unable to open Usage Access settings: ${ex.message}", ex)
        }
    }

    @PluginMethod
    fun requestOverlayPermission(call: PluginCall) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                val intent = Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:${context.packageName}")
                ).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                context.startActivity(intent)
            }
            call.resolve(JSObject().put("opened", true))
        } catch (ex: Exception) {
            call.reject("Unable to open Display Over Other Apps settings: ${ex.message}", ex)
        }
    }

    @PluginMethod
    fun syncVaultState(call: PluginCall) {
        val currentBank = VaultPrefs.getBankSeconds(context)
        val bankSeconds = (call.getInt("bankSeconds") ?: currentBank.toInt()).coerceAtLeast(0).toLong()
        val lockEnabled = call.getBoolean("lockEnabled", VaultPrefs.isLockEnabled(context)) ?: true
        val strictness = call.getString("strictness", VaultPrefs.getStrictness(context)) ?: "gate"

        val packages = mutableSetOf<String>()
        val rawArray = call.getArray("blockedPackages")
        if (rawArray != null) {
            for (i in 0 until rawArray.length()) {
                val pkg = rawArray.optString(i, "").trim()
                if (pkg.isNotEmpty()) {
                    packages.add(pkg)
                }
            }
        } else {
            packages.addAll(VaultPrefs.getBlockedPackages(context))
        }

        VaultPrefs.saveState(
            context = context,
            bankSeconds = bankSeconds,
            lockEnabled = lockEnabled,
            strictness = strictness,
            blockedPackages = packages
        )

        if (lockEnabled && packages.isNotEmpty() && hasUsageStatsPermission(context)) {
            startServiceInternal()
        } else if (!lockEnabled && BlockerForegroundService.isRunning) {
            stopServiceInternal()
        }

        val result = JSObject()
        result.put("synced", true)
        result.put("bankSeconds", bankSeconds)
        result.put("lockEnabled", lockEnabled)
        result.put("strictness", strictness)
        result.put("blockedCount", packages.size)
        result.put("serviceRunning", BlockerForegroundService.isRunning)
        call.resolve(result)
    }

    @PluginMethod
    fun startBlockerService(call: PluginCall) {
        if (!hasUsageStatsPermission(context)) {
            val result = JSObject()
            result.put("started", false)
            result.put("reason", "PACKAGE_USAGE_STATS permission is required")
            call.resolve(result)
            return
        }

        startServiceInternal()
        val result = JSObject()
        result.put("started", true)
        result.put("serviceRunning", true)
        call.resolve(result)
    }

    @PluginMethod
    fun stopBlockerService(call: PluginCall) {
        stopServiceInternal()
        val result = JSObject()
        result.put("stopped", true)
        result.put("serviceRunning", false)
        call.resolve(result)
    }

    private fun startServiceInternal() {
        val intent = Intent(context, BlockerForegroundService::class.java)
        ContextCompat.startForegroundService(context, intent)
    }

    private fun stopServiceInternal() {
        val intent = Intent(context, BlockerForegroundService::class.java)
        context.stopService(intent)
    }

    companion object {
        fun hasUsageStatsPermission(context: Context): Boolean {
            val appOps = context.getSystemService(Context.APP_OPS_SERVICE) as? AppOpsManager
                ?: return false
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                appOps.unsafeCheckOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName
                )
            } else {
                @Suppress("DEPRECATION")
                appOps.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    context.packageName
                )
            }
            return mode == AppOpsManager.MODE_ALLOWED
        }

        fun hasOverlayPermission(context: Context): Boolean {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Settings.canDrawOverlays(context)
            } else {
                true
            }
        }
    }
}
