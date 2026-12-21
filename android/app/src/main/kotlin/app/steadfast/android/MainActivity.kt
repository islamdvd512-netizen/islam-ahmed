package app.steadfast.android

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.graphics.drawable.StateListDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.InputType
import android.text.format.DateUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import app.steadfast.core.PartnerCode
import app.steadfast.core.Policy
import app.steadfast.core.Protocol
import java.util.concurrent.Executors

/** One screen, built in code: status, set-up, the partner's code, turning on and off, and partner alerts. */
class MainActivity : Activity() {
    private val worker = Executors.newSingleThreadExecutor()
    private lateinit var store: Store
    private lateinit var protection: Protection
    private lateinit var sync: Sync
    private lateinit var scroll: ScrollView
    private lateinit var header: LinearLayout
    private lateinit var root: LinearLayout
    private var barsBottom = 0
    private var message: String? = null
    private var busy = false

    override fun attachBaseContext(base: Context) {
        // The language chosen in the app, if any; otherwise the phone's.
        val lang = Store(base).lang
        if (lang.isEmpty()) return super.attachBaseContext(base)
        val config = android.content.res.Configuration(base.resources.configuration)
        config.setLocale(java.util.Locale.forLanguageTag(lang))
        super.attachBaseContext(base.createConfigurationContext(config))
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)
        protection = Protection(this)
        sync = Sync(this)
        header = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(20), dp(20), dp(28))
        }
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(4), dp(16), dp(32))
        }
        scroll = ScrollView(this).apply {
            isFillViewport = true
            setBackgroundColor(getColor(R.color.background))
            addView(LinearLayout(this@MainActivity).apply {
                orientation = LinearLayout.VERTICAL
                addView(header)
                addView(root)
            })
        }
        setContentView(scroll)
        edgeToEdge()
        if (protection.isDeviceOwner) CheckJob.schedule(this)
    }

    override fun onResume() {
        super.onResume()
        render()
        background({ sync.run() })
    }

    override fun onDestroy() {
        worker.shutdown()
        super.onDestroy()
    }

    /**
     * Draws behind the status and navigation bars (Android 15 does this for every app), and keeps the header,
     * the last card and the field being typed in clear of the bars and the keyboard.
     */
    private fun edgeToEdge() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
        window.setDecorFitsSystemWindows(false)
        @Suppress("DEPRECATION")
        window.statusBarColor = Color.TRANSPARENT
        @Suppress("DEPRECATION")
        window.navigationBarColor = Color.TRANSPARENT
        // Light icons on the dark header, dark icons over the light page at the bottom.
        window.insetsController?.setSystemBarsAppearance(
            WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
            WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
        )
        scroll.setOnApplyWindowInsetsListener { _, insets ->
            val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            val ime = insets.getInsets(WindowInsets.Type.ime())
            header.setPadding(dp(20) + bars.left, dp(16) + bars.top, dp(20) + bars.right, dp(28))
            root.setPadding(dp(16) + bars.left, dp(4), dp(16) + bars.right, dp(32) + if (ime.bottom > 0) 0 else bars.bottom)
            barsBottom = bars.bottom
            // A shorter scroll view keeps the focused field above the keyboard.
            val params = scroll.layoutParams as FrameLayout.LayoutParams
            if (params.bottomMargin != ime.bottom) {
                params.bottomMargin = ime.bottom
                scroll.layoutParams = params
            }
            insets
        }
    }

    // ----- screen -----

    private fun render() {
        root.removeAllViews()
        header.removeAllViews()
        val status = protection.status()
        val arabic = resources.configuration.locales[0].language == "ar"

        // The header: the shield, the name, the language switch, then the state in large type.
        header.background = GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            if (status.on) intArrayOf(getColor(R.color.brand_dark), getColor(R.color.brand)) else intArrayOf(getColor(R.color.off_dark), getColor(R.color.off)),
        )
        header.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(ImageView(this@MainActivity).apply {
                setImageResource(R.drawable.shield)
                imageTintList = ColorStateList.valueOf(getColor(if (status.on) R.color.dawn else android.R.color.white))
                contentDescription = null
            }, LinearLayout.LayoutParams(dp(36), dp(36)))
            addView(text(getString(R.string.app_name), 20f, color = android.R.color.white, weight = MEDIUM).apply {
                setPadding(dp(10), 0, dp(10), 0)
            }, LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
            addView(pill(getString(R.string.other_language)) {
                store.lang = if (arabic) "en" else "ar"
                recreate()
            })
        })
        val headline = when {
            !status.owner -> getString(R.string.status_not_owner)
            status.on -> getString(R.string.status_on)
            else -> getString(R.string.status_off)
        }
        header.addView(text(headline, 30f, color = android.R.color.white, weight = MEDIUM).apply {
            setPadding(0, dp(28), 0, 0)
            setLineSpacing(0f, 1.05f)
        })
        if (status.on && store.streakStart > 0) {
            val days = ((System.currentTimeMillis() - store.streakStart) / 86_400_000L).toInt() + 1
            header.addView(text(getString(R.string.days, days), 17f, color = R.color.dawn, weight = MEDIUM))
        }

        message?.let { root.addView(notice(it)) }
        if (busy) root.addView(notice(getString(R.string.working)))

        when {
            !status.owner -> setupCard()
            status.on -> {
                onCard(status)
                offCard()
            }
            else -> {
                settingsCard()
                turnOnButton()
            }
        }
        cloudCard(status.on)
        if (status.owner && !status.on) removeCard()
    }

    private fun setupCard() {
        val c = card(R.string.setup_title)
        c.addView(text(getString(R.string.setup_body)))
        c.addView(text(getString(R.string.setup_steps)))
        val command = text(getString(R.string.setup_command), 14f, color = R.color.brand_dark, mono = true).apply {
            setTextIsSelectable(true)
            background = rounded(R.color.brand_soft, 12)
            setPadding(dp(14), dp(12), dp(14), dp(12))
            textDirection = View.TEXT_DIRECTION_LTR
            layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(10) }
        }
        c.addView(command)
        c.addView(button(R.string.copy) {
            val clipboard = getSystemService(ClipboardManager::class.java)!!
            clipboard.setPrimaryClip(ClipData.newPlainText("adb", getString(R.string.setup_command)))
            Toast.makeText(this, R.string.copied, Toast.LENGTH_SHORT).show()
        })
        c.addView(button(R.string.setup_check) { render() })
    }

    private fun settingsCard() {
        val c = card(R.string.settings_title)
        c.addView(text(getString(R.string.dns_title), bold = true))
        val group = RadioGroup(this)
        for (dns in Policy.Dns.entries) {
            group.addView(RadioButton(this).apply {
                id = View.generateViewId()
                text = getString(if (dns == Policy.Dns.CLEANBROWSING) R.string.dns_cleanbrowsing else R.string.dns_cloudflare)
                isChecked = store.dns == dns
                textSize = 16f
                buttonTintList = ColorStateList.valueOf(getColor(R.color.brand))
                setPadding(dp(8), dp(10), 0, dp(10))
                setOnClickListener { store.dns = dns }
            })
        }
        c.addView(group)
        c.addView(CheckBox(this).apply {
            text = getString(R.string.hide_browsers)
            isChecked = store.hideOtherBrowsers
            textSize = 16f
            buttonTintList = ColorStateList.valueOf(getColor(R.color.brand))
            setPadding(dp(8), dp(10), 0, dp(10))
            setOnCheckedChangeListener { _, checked -> store.hideOtherBrowsers = checked }
        })

        c.addView(text(getString(R.string.code_title), 17f, bold = true).apply { setPadding(0, dp(18), 0, dp(4)) })
        c.addView(text(getString(R.string.code_body)))
        if (store.partnerCodeHash != null) c.addView(text(getString(R.string.code_saved), color = R.color.good, bold = true))
        val code = secret(R.string.code_hint)
        val repeat = secret(R.string.code_repeat_hint)
        c.addView(code)
        c.addView(repeat)
        c.addView(button(R.string.code_save) {
            val a = code.text.toString()
            val b = repeat.text.toString()
            when {
                PartnerCode.normalize(a).length < PartnerCode.MIN_LENGTH -> say(getString(R.string.code_short))
                PartnerCode.normalize(a) != PartnerCode.normalize(b) -> say(getString(R.string.code_mismatch))
                else -> background({ store.partnerCodeHash = PartnerCode.hash(a) }) { say(getString(R.string.code_saved)) }
            }
        })
    }

    private fun turnOnButton() {
        val enabled = sync.canTurnOn
        root.addView(button(R.string.turn_on, primary = true) {
            background({ sync.turnOn() }) { ok -> if (!ok) say(getString(R.string.turn_on_needs_code)) }
        }.apply { isEnabled = enabled && !busy })
        if (!enabled) root.addView(text(getString(R.string.turn_on_needs_code), color = R.color.muted))
    }

    private fun onCard(status: Protection.Status) {
        val c = card(R.string.on_title)
        c.addView(text(getString(if (status.dnsOk) R.string.on_dns_ok else R.string.on_dns_bad), color = if (status.dnsOk) R.color.good else R.color.bad))
        if ("vpn" in status.problems) c.addView(text(getString(R.string.on_vpn), color = R.color.bad))
        if ("proxy" in status.problems) c.addView(text(getString(R.string.on_proxy), color = R.color.bad))
        c.addView(text(getString(R.string.on_locked)))
        if (status.hiddenApps > 0) c.addView(text(getString(R.string.on_hidden, status.hiddenApps), color = R.color.muted))
    }

    private fun offCard() {
        val c = card(R.string.off_title)
        c.addView(text(getString(R.string.off_body)))
        val code = secret(R.string.off_code_hint)
        c.addView(code)
        c.addView(button(R.string.off_with_code) {
            val typed = code.text.toString()
            background({ sync.turnOffWithCode(typed) }) { result -> sayCode(result, R.string.off_done) }
        })

        if (store.connected && store.trusted.isNotEmpty()) {
            val pending = store.request
            if (pending == null) {
                val reason = field(R.string.off_reason_hint)
                c.addView(reason)
                c.addView(button(R.string.off_ask) {
                    val why = reason.text.toString().take(280)
                    background({ sync.askPartner(why) }) { say(getString(R.string.off_waiting)) }
                })
            } else {
                c.addView(text(getString(R.string.off_waiting), bold = true))
                c.addView(button(R.string.off_check) {
                    background({ sync.checkAnswer() }) { answer ->
                        say(
                            getString(
                                when (answer) {
                                    Sync.Answer.APPROVED -> R.string.off_done
                                    Sync.Answer.DENIED -> R.string.off_denied
                                    Sync.Answer.REFUSED -> R.string.off_refused
                                    else -> R.string.off_waiting
                                },
                            ),
                        )
                    }
                })
                c.addView(button(R.string.off_cancel) { background({ sync.cancelRequest() }) })
            }
        }
    }

    private fun cloudCard(on: Boolean) {
        val c = card(R.string.cloud_title)
        c.addView(text(getString(R.string.cloud_body)))
        if (!store.connected) {
            val server = field(R.string.cloud_server_hint).apply {
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            }
            c.addView(server)
            c.addView(button(R.string.cloud_connect) {
                val url = Protocol.normalizeServer(server.text.toString())
                if (url == null) say(getString(R.string.cloud_bad_server)) else background({ sync.connect(url) })
            })
            return
        }
        val last = if (store.lastSync > 0) DateUtils.getRelativeTimeSpanString(store.lastSync).toString() else getString(R.string.cloud_never)
        c.addView(text(getString(R.string.cloud_connected, last), color = R.color.muted))
        store.lastError?.let { c.addView(text(getString(R.string.cloud_error, it), color = R.color.bad)) }
        for (p in store.trusted) c.addView(text(getString(R.string.cloud_trusted, p.name, p.fingerprint), bold = true))

        val pending = store.pending
        val code = if (on && pending.isNotEmpty()) secret(R.string.off_code_hint) else null
        if (code != null) {
            c.addView(text(getString(R.string.cloud_trust_needs_code), color = R.color.muted))
            c.addView(code)
        }
        for (p in pending) {
            c.addView(text(getString(R.string.cloud_pending, p.name, p.fingerprint)))
            c.addView(button(R.string.cloud_trust) {
                if (code == null) {
                    sync.trust(p.id)
                    render()
                } else {
                    val typed = code.text.toString()
                    background({
                        val result = sync.checkCode(typed)
                        if (result == Sync.CodeResult.Right) sync.trust(p.id)
                        result
                    }) { result -> sayCode(result, R.string.cloud_trust) }
                }
            })
        }

        store.inviteDisplay?.let { c.addView(text(getString(R.string.cloud_invite_code, it), 17f, bold = true, mono = true).apply { setTextIsSelectable(true) }) }
        c.addView(button(R.string.cloud_invite) { background({ sync.invite() }) })
        if (on) {
            c.addView(text(getString(R.string.cloud_disconnect_locked), color = R.color.muted))
        } else {
            c.addView(button(R.string.cloud_disconnect) { background({ sync.disconnect() }) })
        }
    }

    private fun removeCard() {
        val c = card(R.string.remove_title)
        c.addView(text(getString(R.string.remove_body)))
        c.addView(button(R.string.remove_button) {
            background({ protection.release() }) { ok ->
                if (ok) {
                    startActivity(Intent(Intent.ACTION_DELETE, Uri.parse("package:$packageName")))
                } else {
                    say(getString(R.string.remove_failed))
                }
            }
        })
    }

    // ----- helpers -----

    private fun sayCode(result: Sync.CodeResult, rightMessage: Int) {
        say(
            when (result) {
                Sync.CodeResult.Right -> getString(rightMessage)
                Sync.CodeResult.Wrong, Sync.CodeResult.NoCode -> getString(R.string.off_wrong)
                is Sync.CodeResult.Paused -> getString(
                    R.string.off_paused,
                    DateUtils.formatDateTime(this, result.untilMillis, DateUtils.FORMAT_SHOW_TIME),
                )
            },
        )
    }

    private fun say(text: String) {
        message = text
        render()
    }

    /** Runs work off the main thread, then shows the result (or the error) and redraws. */
    private fun <T> background(work: () -> T, done: (T) -> Unit = {}) {
        busy = true
        message = null
        render()
        worker.execute {
            val result = runCatching(work)
            runOnUiThread {
                busy = false
                if (isDestroyed) return@runOnUiThread
                result.fold(
                    onSuccess = { value ->
                        render()
                        done(value)
                    },
                    onFailure = { error -> say(getString(R.string.cloud_error, error.message ?: error.javaClass.simpleName)) },
                )
            }
        }
    }

    private fun card(title: Int): LinearLayout {
        val c = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(18), dp(20), dp(20))
            background = rounded(R.color.card, 20)
            elevation = dp(1).toFloat()
            layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(14) }
        }
        c.addView(text(getString(title), 19f, weight = MEDIUM).apply { setPadding(0, 0, 0, dp(6)) })
        root.addView(c)
        return c
    }

    private fun notice(value: String) = text(value, 15f, color = R.color.brand_dark, weight = MEDIUM).apply {
        background = rounded(R.color.brand_soft, 14)
        setPadding(dp(16), dp(12), dp(16), dp(12))
        layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(14) }
    }

    private fun text(value: String, size: Float = 15f, color: Int = R.color.text, bold: Boolean = false, mono: Boolean = false, weight: Int = if (bold) MEDIUM else REGULAR) =
        TextView(this).apply {
            text = value
            textSize = size
            setTextColor(getColor(color))
            typeface = when {
                mono -> Typeface.MONOSPACE
                weight == MEDIUM -> Typeface.create("sans-serif-medium", Typeface.NORMAL)
                else -> Typeface.DEFAULT
            }
            if (color == R.color.text && size <= 16f && !bold) setTextColor(getColor(R.color.muted))
            setLineSpacing(0f, 1.2f)
            textAlignment = View.TEXT_ALIGNMENT_VIEW_START
            setPadding(0, dp(4), 0, dp(4))
        }

    private fun secret(hintRes: Int) = field(hintRes).apply {
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        // Password fields default to a wide monospace font, which cuts the hint off.
        typeface = Typeface.DEFAULT
    }

    /** A framed text field: a thin border, and the brand colour while typing. */
    private fun field(hintRes: Int) = EditText(this).apply {
        hint = getString(hintRes)
        textSize = 16f
        setSingleLine()
        setTextColor(getColor(R.color.text))
        setHintTextColor(getColor(R.color.muted))
        background = StateListDrawable().apply {
            addState(intArrayOf(android.R.attr.state_focused), rounded(R.color.card, 12, stroke = R.color.brand, strokeWidth = 2))
            addState(intArrayOf(), rounded(R.color.field, 12, stroke = R.color.line, strokeWidth = 1))
        }
        setPadding(dp(14), dp(12), dp(14), dp(12))
        minHeight = dp(52)
        layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(10) }
    }

    private fun button(label: Int, primary: Boolean = false, onClick: () -> Unit) = Button(this).apply {
        text = getString(label)
        isAllCaps = false
        textSize = 16f
        typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
        stateListAnimator = null
        setTextColor(getColor(if (primary) android.R.color.white else R.color.brand_dark))
        val shape = rounded(if (primary) R.color.brand else R.color.brand_soft, 14)
        background = RippleDrawable(ColorStateList.valueOf(getColor(if (primary) R.color.brand_dark else R.color.line)), shape, null)
        gravity = Gravity.CENTER
        minHeight = dp(52)
        layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(12) }
        setOnClickListener { if (!busy) onClick() }
    }

    /** A small outlined button on the dark header. */
    private fun pill(label: String, onClick: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        textSize = 15f
        stateListAnimator = null
        setTextColor(getColor(android.R.color.white))
        background = RippleDrawable(
            ColorStateList.valueOf(0x33FFFFFF),
            GradientDrawable().apply {
                cornerRadius = dp(22).toFloat()
                setStroke(dp(1), 0x99FFFFFF.toInt())
            },
            null,
        )
        minHeight = dp(44)
        minimumHeight = dp(44)
        setPadding(dp(16), 0, dp(16), 0)
        setOnClickListener { onClick() }
    }

    private fun rounded(fill: Int, radius: Int, stroke: Int? = null, strokeWidth: Int = 1) = GradientDrawable().apply {
        setColor(getColor(fill))
        cornerRadius = dp(radius).toFloat()
        if (stroke != null) setStroke(dp(strokeWidth), getColor(stroke))
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private companion object {
        const val REGULAR = 400
        const val MEDIUM = 500
    }
}
