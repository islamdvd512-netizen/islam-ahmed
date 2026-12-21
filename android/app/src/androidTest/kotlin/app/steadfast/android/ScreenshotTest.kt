package app.steadfast.android

import android.content.Intent
import android.graphics.Bitmap
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import app.steadfast.core.GuessLimiter
import app.steadfast.core.PartnerCode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * Pictures of the real screens, in English and Arabic, for the setup guide. Runs after DeviceOwnerTest on the
 * emulator, with the app already device owner. Ends with protection off again.
 */
@RunWith(AndroidJUnit4::class)
class ScreenshotTest {
    init {
        Protection.testSkip = setOf("no_debugging_features")
    }

    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val store = Store(context)
    private val sync = Sync(context)
    private val dir = File(context.filesDir, "shots").apply { mkdirs() }

    @Test
    fun screens() {
        assertTrue(Protection(context).isDeviceOwner)
        store.protectionOn = false
        store.guesses = GuessLimiter.State()
        for (lang in listOf("en", "ar")) {
            store.lang = lang
            store.partnerCodeHash = null
            show("$lang-1-before-code")
            store.partnerCodeHash = PartnerCode.hash("TRUST-1234")
            show("$lang-2-ready")
            assertTrue(sync.turnOn())
            show("$lang-3-on")
            assertEquals(Sync.CodeResult.Right, sync.turnOffWithCode("TRUST-1234"))
        }
        store.lang = ""
        store.partnerCodeHash = null
        store.streakStart = 0
    }

    private fun show(name: String) {
        context.startActivity(
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK),
        )
        instrumentation.waitForIdleSync()
        // Let the screen draw and the first background check finish.
        Thread.sleep(3_000)
        instrumentation.waitForIdleSync()
        val full = instrumentation.uiAutomation.takeScreenshot()
        val small = Bitmap.createScaledBitmap(full, full.width / 2, full.height / 2, true)
        File(dir, "$name.png").outputStream().use { small.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }
}
