package app.steadfast.android

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Bundle
import android.util.Log
import app.steadfast.core.Policy

/**
 * Applies the protection as device owner. Only the device owner app can lift these rules, so they hold even if
 * this app is force-stopped: a restart, the 15-minute check or an app update puts anything missing back.
 */
class Protection(
    private val context: Context,
    /** Rules left out. Only the emulator test uses this: blocking USB debugging would cut off the test itself. */
    private val skip: Set<String> = testSkip,
) {
    private val dpm = context.getSystemService(DevicePolicyManager::class.java)!!
    private val admin = ComponentName(context, AdminReceiver::class.java)
    private val store = Store(context)

    data class Status(
        val owner: Boolean,
        val on: Boolean,
        val dnsOk: Boolean,
        val problems: List<String>,
        val hiddenApps: Int,
    )

    val isDeviceOwner: Boolean get() = dpm.isDeviceOwnerApp(context.packageName)

    /** Turns everything on (or puts back what is missing). Does network work: never call on the main thread. */
    fun apply(): Status = synchronized(LOCK) { applyLocked() }

    private fun applyLocked(): Status {
        // Checked inside the lock: a check that started just before turning off must not put the rules back.
        if (!isDeviceOwner || !store.protectionOn) return status()
        for (key in Policy.restrictionsFor(Build.VERSION.SDK_INT) - skip) safely("restriction $key") { dpm.addUserRestriction(admin, key) }
        safely("uninstall") { dpm.setUninstallBlocked(admin, context.packageName, true) }
        safely("chrome uninstall") { dpm.setUninstallBlocked(admin, Policy.CHROME, true) }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) safely("auto time") { dpm.setAutoTimeEnabled(admin, true) }
        safely("dns") {
            val host = store.dns.privateDnsHost
            if (dpm.getGlobalPrivateDnsMode(admin) != DevicePolicyManager.PRIVATE_DNS_MODE_PROVIDER_HOSTNAME ||
                dpm.getGlobalPrivateDnsHost(admin) != host
            ) {
                val result = dpm.setGlobalPrivateDnsModeSpecifiedHost(admin, host)
                if (result != DevicePolicyManager.PRIVATE_DNS_SET_NO_ERROR) Log.w(TAG, "Private DNS not set yet ($result)")
            }
        }
        safely("chrome") { dpm.setApplicationRestrictions(admin, Policy.CHROME, chromeBundle()) }
        val hidden = store.hiddenApps.toMutableSet()
        for (pkg in Policy.appsToHide(store.hideOtherBrowsers)) {
            safely("hide $pkg") {
                // false when the app isn't installed: nothing to hide. (isApplicationHidden can't tell, since it
                // also says true for apps that aren't installed.)
                if (dpm.setApplicationHidden(admin, pkg, true)) hidden += pkg
            }
        }
        store.hiddenApps = hidden
        return status()
    }

    /** Lifts every rule. Only called once the partner agreed (their code or their signed approval). */
    fun lift(): Unit = synchronized(LOCK) { liftLocked() }

    private fun liftLocked() {
        if (!isDeviceOwner) return
        for (r in Policy.RESTRICTIONS) safely("clear ${r.key}") { dpm.clearUserRestriction(admin, r.key) }
        safely("uninstall") { dpm.setUninstallBlocked(admin, context.packageName, false) }
        safely("chrome uninstall") { dpm.setUninstallBlocked(admin, Policy.CHROME, false) }
        safely("dns") { dpm.setGlobalPrivateDnsModeOpportunistic(admin) }
        safely("chrome") { dpm.setApplicationRestrictions(admin, Policy.CHROME, Bundle()) }
        for (pkg in store.hiddenApps) safely("show $pkg") { dpm.setApplicationHidden(admin, pkg, false) }
        store.hiddenApps = emptySet()
    }

    /**
     * Gives up device owner, so the app can be uninstalled normally. Only once protection is off.
     * Device owner is only ever given back by the app itself (or by erasing the phone, which is blocked while on).
     */
    @Suppress("DEPRECATION")
    fun release(): Boolean {
        if (!isDeviceOwner || store.protectionOn) return false
        lift()
        return try {
            dpm.clearDeviceOwnerApp(context.packageName)
            true
        } catch (e: SecurityException) {
            Log.w(TAG, "Couldn't give up device owner", e)
            false
        }
    }

    fun status(): Status {
        val owner = isDeviceOwner
        val on = owner && store.protectionOn
        val dnsOk = owner && dpm.getGlobalPrivateDnsMode(admin) == DevicePolicyManager.PRIVATE_DNS_MODE_PROVIDER_HOSTNAME &&
            dpm.getGlobalPrivateDnsHost(admin) == store.dns.privateDnsHost
        val problems = mutableListOf<String>()
        if (on) {
            if (!dnsOk) problems += "dns"
            val cm = context.getSystemService(ConnectivityManager::class.java)!!
            val caps = cm.activeNetwork?.let { cm.getNetworkCapabilities(it) }
            if (caps?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true) problems += "vpn"
            if (cm.defaultProxy != null) problems += "proxy"
        }
        return Status(owner, on, dnsOk, problems, store.hiddenApps.size)
    }

    private fun chromeBundle(): Bundle {
        val bundle = Bundle()
        for ((key, value) in Policy.CHROME_POLICY) {
            when (value) {
                is Boolean -> bundle.putBoolean(key, value)
                is Int -> bundle.putInt(key, value)
                is String -> bundle.putString(key, value)
            }
        }
        return bundle
    }

    private inline fun safely(what: String, block: () -> Unit) {
        try {
            block()
        } catch (e: RuntimeException) {
            // One rule failing (say, on an older Android) mustn't stop the others.
            Log.w(TAG, "Couldn't apply $what", e)
        }
    }

    companion object {
        const val TAG = "Steadfast"
        private val LOCK = Any()

        /**
         * Set only by the emulator test, in memory: the 15-minute check runs in the same process and must leave out
         * the same rules. Never stored, so nothing outside the app can set it.
         */
        @Volatile
        var testSkip: Set<String> = emptySet()
    }
}
