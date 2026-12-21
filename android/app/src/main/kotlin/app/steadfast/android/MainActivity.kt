package app.steadfast.android

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.text.InputType
import android.text.format.DateUtils
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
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
    private lateinit var root: LinearLayout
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
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(24), dp(16), dp(32))
        }
        setContentView(ScrollView(this).apply { addView(root) })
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

    // ----- screen -----

    private fun render() {
        root.removeAllViews()
        val status = protection.status()
        val arabic = resources.configuration.locales[0].language == "ar"
        root.addView(LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            addView(text(getString(R.string.app_name), 26f, bold = true), LinearLayout.LayoutParams(0, WRAP_CONTENT, 1f))
            addView(Button(this@MainActivity).apply {
                text = getString(R.string.other_language)
                isAllCaps = false
                setOnClickListener {
                    store.lang = if (arabic) "en" else "ar"
                    recreate()
                }
            })
        })
        val headline = when {
            !status.owner -> getString(R.string.status_not_owner)
            status.on -> getString(R.string.status_on)
            else -> getString(R.string.status_off)
        }
        root.addView(text(headline, 18f, color = if (status.on) R.color.good else R.color.bad, bold = true))
        if (status.on && store.streakStart > 0) {
            val days = ((System.currentTimeMillis() - store.streakStart) / 86_400_000L).toInt() + 1
            root.addView(text(getString(R.string.days, days), 15f, color = R.color.muted))
        }
        message?.let { root.addView(text(it, 15f, color = R.color.brand_dark, bold = true)) }
        if (busy) root.addView(text(getString(R.string.working), 15f, color = R.color.muted))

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
        val command = text(getString(R.string.setup_command), 14f, mono = true).apply { setTextIsSelectable(true) }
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
                setOnClickListener { store.dns = dns }
            })
        }
        c.addView(group)
        c.addView(CheckBox(this).apply {
            text = getString(R.string.hide_browsers)
            isChecked = store.hideOtherBrowsers
            setOnCheckedChangeListener { _, checked -> store.hideOtherBrowsers = checked }
        })

        c.addView(text(getString(R.string.code_title), 17f, bold = true))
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
        val c = card(R.string.status_on)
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
                val reason = EditText(this).apply { hint = getString(R.string.off_reason_hint) }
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
            val server = EditText(this).apply {
                hint = getString(R.string.cloud_server_hint)
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
                setSingleLine()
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
            setPadding(dp(16), dp(12), dp(16), dp(12))
            background = GradientDrawable().apply {
                setColor(getColor(R.color.card))
                cornerRadius = dp(12).toFloat()
            }
            layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(16) }
        }
        c.addView(text(getString(title), 18f, bold = true))
        root.addView(c)
        return c
    }

    private fun text(value: String, size: Float = 15f, color: Int = R.color.text, bold: Boolean = false, mono: Boolean = false) =
        TextView(this).apply {
            text = value
            textSize = size
            setTextColor(getColor(color))
            typeface = when {
                mono -> Typeface.MONOSPACE
                bold -> Typeface.DEFAULT_BOLD
                else -> Typeface.DEFAULT
            }
            textAlignment = View.TEXT_ALIGNMENT_VIEW_START
            setPadding(0, dp(4), 0, dp(4))
        }

    private fun secret(hintRes: Int) = EditText(this).apply {
        hint = getString(hintRes)
        inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        setSingleLine()
        // Password fields default to a wide monospace font, which cuts the hint off.
        typeface = Typeface.DEFAULT
    }

    private fun button(label: Int, primary: Boolean = false, onClick: () -> Unit) = Button(this).apply {
        text = getString(label)
        isAllCaps = false
        if (primary) {
            setTextColor(getColor(android.R.color.white))
            background = GradientDrawable().apply {
                setColor(getColor(R.color.brand))
                cornerRadius = dp(8).toFloat()
            }
        }
        gravity = Gravity.CENTER
        layoutParams = LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { topMargin = dp(8) }
        setOnClickListener { if (!busy) onClick() }
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
