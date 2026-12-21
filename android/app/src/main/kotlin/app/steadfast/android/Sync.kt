package app.steadfast.android

import android.content.Context
import android.os.Build
import android.util.Log
import app.steadfast.core.ApprovalCheck
import app.steadfast.core.Approvals
import app.steadfast.core.GuessLimiter
import app.steadfast.core.PartnerCode
import java.time.Instant
import java.util.Locale

/**
 * Turning protection on and off, and the regular check. Turning off always needs the partner:
 * their code, typed on this phone, or their approval, signed on their own phone and checked here.
 */
class Sync(context: Context, private val protection: Protection = Protection(context.applicationContext)) {
    private val app = context.applicationContext
    private val store = Store(app)
    private val limiter = GuessLimiter()

    /** The regular check: put the rules back, note new problems, tell the partner server. Not on the main thread. */
    fun run() {
        val status = protection.apply()
        val problems = status.problems.toSet()
        for (p in problems - store.lastProblems) store.queue(p)
        store.lastProblems = problems
        if (store.connected) syncCloud(status)
    }

    // ----- protection -----

    /** The partner's code is always needed: it is the way back even if the partner server is gone. */
    val canTurnOn: Boolean get() = protection.isDeviceOwner && store.partnerCodeHash != null

    fun turnOn(): Boolean {
        if (!canTurnOn) return false
        store.protectionOn = true
        if (store.streakStart == 0L) store.streakStart = System.currentTimeMillis()
        store.queue("protection-on")
        CheckJob.schedule(app)
        run()
        return true
    }

    sealed interface CodeResult {
        data object Right : CodeResult
        data object Wrong : CodeResult
        data class Paused(val untilMillis: Long) : CodeResult
        data object NoCode : CodeResult
    }

    /** Checks the partner's code (slowly, on purpose) with a pause after five wrong tries. Not on the main thread. */
    fun checkCode(code: String): CodeResult {
        val stored = store.partnerCodeHash ?: return CodeResult.NoCode
        val now = System.currentTimeMillis()
        val state = store.guesses
        if (!limiter.canTry(state, now)) return CodeResult.Paused(state.pausedUntil)
        return if (PartnerCode.verify(code, stored)) {
            store.guesses = limiter.afterRight()
            CodeResult.Right
        } else {
            val next = limiter.afterWrong(state, now)
            store.guesses = next
            if (next.pausedUntil > now) {
                store.queue("locked-out")
                CodeResult.Paused(next.pausedUntil)
            } else {
                CodeResult.Wrong
            }
        }
    }

    fun turnOffWithCode(code: String): CodeResult {
        val result = checkCode(code)
        if (result == CodeResult.Right) turnOff()
        return result
    }

    private fun turnOff() {
        store.protectionOn = false
        store.streakStart = 0
        store.request = null
        protection.lift()
        store.queue("protection-off")
        if (store.connected) syncCloud(protection.status())
    }

    // ----- asking the partner -----

    fun askPartner(reason: String) {
        val client = client() ?: throw CloudError(0, "not-connected", "Not connected")
        val id = client.request("disable", reason)
        store.request = PendingRequest(id, "disable", System.currentTimeMillis())
    }

    enum class Answer { WAITING, APPROVED, DENIED, REFUSED, NONE }

    /** Looks for the partner's answer. An approval only counts if its signature checks out here. */
    fun checkAnswer(): Answer {
        val pending = store.request ?: return Answer.NONE
        val client = client() ?: return Answer.NONE
        val request = client.getRequest(pending.id)
        when (request.status) {
            "pending" -> return Answer.WAITING
            "denied", "cancelled", "expired" -> {
                store.request = null
                return Answer.DENIED
            }
        }
        if (request.id != pending.id || request.action != pending.action || pending.id in store.usedRequests) return Answer.REFUSED
        val check = Approvals.check(store.deviceId!!, store.trusted.map { it.toPartner() }, request, Instant.now())
        if (check !is ApprovalCheck.Accepted) {
            Log.w(Protection.TAG, "Approval refused: $check")
            return Answer.REFUSED
        }
        store.usedRequests = store.usedRequests + pending.id
        turnOff()
        return Answer.APPROVED
    }

    fun cancelRequest() {
        val pending = store.request ?: return
        try {
            client()?.cancel(pending.id)
        } finally {
            store.request = null
        }
    }

    // ----- partner server -----

    fun connect(server: String) {
        val name = (Build.MANUFACTURER.replaceFirstChar { it.titlecase(Locale.ROOT) } + " " + Build.MODEL).trim().take(60)
        val lang = if (Locale.getDefault().language == "ar") "ar" else "en"
        val (deviceId, token) = CloudClient(server).register(name, lang)
        store.server = server
        store.deviceId = deviceId
        store.token = token
        syncCloud(protection.status())
    }

    fun invite(): String {
        val code = (client() ?: throw CloudError(0, "not-connected", "Not connected")).invite()
        store.inviteDisplay = code
        return code
    }

    /** Trusting a partner while protection is on needs the current partner's code (else anyone could approve). */
    fun trust(partnerId: String) {
        val partner = store.pending.firstOrNull { it.id == partnerId } ?: return
        store.trusted = store.trusted.filter { it.id != partnerId } + partner
        store.pending = store.pending.filter { it.id != partnerId }
        store.inviteDisplay = null
    }

    fun disconnect() {
        try {
            client()?.deleteDevice()
        } catch (e: CloudError) {
            Log.w(Protection.TAG, "Couldn't delete the device on the server", e)
        }
        store.disconnect()
    }

    private fun version(): String = try {
        app.packageManager.getPackageInfo(app.packageName, 0).versionName ?: ""
    } catch (e: Exception) {
        ""
    }

    private fun client(): CloudClient? {
        val server = store.server ?: return null
        val token = store.token ?: return null
        return CloudClient(server, token)
    }

    private fun syncCloud(status: Protection.Status) {
        val client = client() ?: return
        val events = store.takeQueue()
        try {
            if (events.length() > 0) client.sendEvents(events)
        } catch (e: CloudError) {
            // Kept for next time, unless the server refused them outright.
            if (e.status == 0 || e.status >= 500 || e.status == 429) store.putBack(events)
            store.lastError = e.message
            return
        }
        try {
            val streak = if (status.on && store.streakStart > 0) ((System.currentTimeMillis() - store.streakStart) / 86_400_000L).toInt() else null
            client.heartbeat(status.on, status.problems, version(), streak)
            val listed = client.partners()
            val trustedIds = store.trusted.map { it.id }.toSet()
            // Names can change on the server; keys can't (a new key is a new partner to check).
            store.trusted = store.trusted.mapNotNull { t -> listed.firstOrNull { it.id == t.id && it.publicKey == t.publicKey }?.let { t.copy(name = it.name) } }
            store.pending = listed.filter { it.id !in trustedIds }
            store.lastSync = System.currentTimeMillis()
            store.lastError = null
        } catch (e: CloudError) {
            store.lastError = e.message
        }
    }
}
