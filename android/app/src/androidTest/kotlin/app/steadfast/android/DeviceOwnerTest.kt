package app.steadfast.android

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.os.Build
import android.os.UserManager
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import app.steadfast.core.GuessLimiter
import app.steadfast.core.PartnerCode
import app.steadfast.core.Policy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Runs on an emulator where the app was made device owner first
 * (adb shell dpm set-device-owner app.steadfast.android/.AdminReceiver): see .github/workflows/android.yml.
 */
@RunWith(AndroidJUnit4::class)
class DeviceOwnerTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val dpm = context.getSystemService(DevicePolicyManager::class.java)!!
    private val users = context.getSystemService(UserManager::class.java)!!
    private val admin = ComponentName(context, AdminReceiver::class.java)

    init {
        // Blocking USB debugging would end the test run itself, so only that one rule is left out here,
        // also by the app's own background check, which runs in this process too.
        Protection.testSkip = setOf("no_debugging_features")
    }

    private val protection = Protection(context)
    private val sync = Sync(context, protection)
    private val store = Store(context)

    @Test
    fun locksAndUnlocksWithThePartnersCode() {
        assertTrue("the app must be device owner", protection.isDeviceOwner)
        store.guesses = GuessLimiter.State()
        store.protectionOn = false
        store.partnerCodeHash = null
        assertFalse("no turning on without a partner's code", sync.turnOn())

        store.partnerCodeHash = PartnerCode.hash("TRUST-1234")
        // Android keeps some rules of its own on any device with an owner (no work or clone profiles):
        // turning off must return to exactly this.
        val before = Policy.RESTRICTIONS.map { it.key }.filter { users.hasUserRestriction(it) }.toSet()
        assertTrue(sync.turnOn())

        // Everything that keeps the protection in place.
        for (key in Policy.restrictionsFor(Build.VERSION.SDK_INT) - "no_debugging_features") {
            assertTrue("restriction $key", users.hasUserRestriction(key))
        }
        assertTrue("can't be uninstalled", dpm.isUninstallBlocked(admin, context.packageName))
        // None of the VPN apps or other browsers are on the test emulator, so nothing is counted as hidden.
        assertEquals(0, protection.status().hiddenApps)
        assertEquals("off", dpm.getApplicationRestrictions(admin, Policy.CHROME).getString("DnsOverHttpsMode"))
        assertEquals(1, dpm.getApplicationRestrictions(admin, Policy.CHROME).getInt("IncognitoModeAvailability"))
        assertEquals(DevicePolicyManager.PRIVATE_DNS_MODE_PROVIDER_HOSTNAME, dpm.getGlobalPrivateDnsMode(admin))
        assertEquals(Policy.Dns.CLEANBROWSING.privateDnsHost, dpm.getGlobalPrivateDnsHost(admin))
        assertFalse("can't give up device owner while on", protection.release())
        assertTrue(protection.isDeviceOwner)

        // A wrong code changes nothing.
        assertEquals(Sync.CodeResult.Wrong, sync.turnOffWithCode("TRUST-0000"))
        assertTrue(store.protectionOn)
        assertTrue(users.hasUserRestriction(UserManager.DISALLOW_FACTORY_RESET))

        // The right one (spaces, dashes and case don't matter) lifts every rule.
        assertEquals(Sync.CodeResult.Right, sync.turnOffWithCode("trust 1234"))
        assertFalse(store.protectionOn)
        val after = Policy.RESTRICTIONS.map { it.key }.filter { users.hasUserRestriction(it) }.toSet()
        assertEquals("rules lifted", before, after)
        assertFalse(users.hasUserRestriction(UserManager.DISALLOW_FACTORY_RESET))
        assertFalse(users.hasUserRestriction(UserManager.DISALLOW_CONFIG_PRIVATE_DNS))
        assertFalse(dpm.isUninstallBlocked(admin, context.packageName))
        assertTrue(dpm.getApplicationRestrictions(admin, Policy.CHROME).isEmpty)
        assertEquals(DevicePolicyManager.PRIVATE_DNS_MODE_OPPORTUNISTIC, dpm.getGlobalPrivateDnsMode(admin))
    }

    @Test
    fun ruleNamesAreAndroidsOwn() {
        // Each name must be the value of a real UserManager.DISALLOW_* constant (a wrong name is silently ignored).
        val android = UserManager::class.java.fields
            .filter { it.name.startsWith("DISALLOW_") && it.type == String::class.java }
            .map { it.get(null) as String }
            .toSet()
        for (r in Policy.RESTRICTIONS.filter { Build.VERSION.SDK_INT >= it.minSdk }) {
            assertTrue("${r.key} is not an Android restriction", r.key in android)
        }
    }

    @Test
    fun pausesAfterFiveWrongCodes() {
        store.protectionOn = false
        store.guesses = GuessLimiter.State()
        store.partnerCodeHash = PartnerCode.hash("TRUST-1234")
        repeat(4) { assertEquals(Sync.CodeResult.Wrong, sync.checkCode("nope-nope")) }
        assertTrue(sync.checkCode("nope-nope") is Sync.CodeResult.Paused)
        // Even the right code waits now.
        assertTrue(sync.checkCode("TRUST-1234") is Sync.CodeResult.Paused)
        store.guesses = GuessLimiter.State()
    }
}
