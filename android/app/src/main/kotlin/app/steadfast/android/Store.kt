package app.steadfast.android

import android.content.Context
import android.content.SharedPreferences
import app.steadfast.core.GuessLimiter
import app.steadfast.core.Partner
import app.steadfast.core.Policy
import app.steadfast.core.Protocol
import org.json.JSONArray
import org.json.JSONObject

/** A partner the server lists, with the safety code worked out on this phone. */
data class CloudPartner(val id: String, val name: String, val publicKey: String, val fingerprint: String) {
    fun toPartner() = Partner(id, name, publicKey)

    fun toJson(): JSONObject = JSONObject().put("id", id).put("name", name).put("publicKey", publicKey).put("fingerprint", fingerprint)

    companion object {
        fun fromJson(o: JSONObject) = CloudPartner(o.getString("id"), o.getString("name"), o.getString("publicKey"), o.getString("fingerprint"))
    }
}

data class PendingRequest(val id: String, val action: String, val createdAt: Long)

/** Everything the app keeps, in its private storage (never backed up: see data_extraction_rules.xml). */
class Store(context: Context) {
    private val prefs: SharedPreferences = context.getSharedPreferences("steadfast", Context.MODE_PRIVATE)

    var protectionOn: Boolean
        get() = prefs.getBoolean("protectionOn", false)
        set(value) = prefs.edit().putBoolean("protectionOn", value).apply()

    var dns: Policy.Dns
        get() = Policy.Dns.of(prefs.getString("dns", null))
        set(value) = prefs.edit().putString("dns", value.id).apply()

    var hideOtherBrowsers: Boolean
        get() = prefs.getBoolean("hideOtherBrowsers", true)
        set(value) = prefs.edit().putBoolean("hideOtherBrowsers", value).apply()

    /** The partner's code, as a slow salted hash (PartnerCode.hash). */
    var partnerCodeHash: String?
        get() = prefs.getString("partnerCodeHash", null)
        set(value) = prefs.edit().putString("partnerCodeHash", value).apply()

    var guesses: GuessLimiter.State
        get() = GuessLimiter.State(prefs.getInt("wrongCodes", 0), prefs.getLong("pausedUntil", 0))
        set(value) = prefs.edit().putInt("wrongCodes", value.wrong).putLong("pausedUntil", value.pausedUntil).apply()

    /** Apps this app hid, so exactly those are shown again when protection is turned off. */
    var hiddenApps: Set<String>
        get() = prefs.getStringSet("hiddenApps", emptySet())!!.toSet()
        set(value) = prefs.edit().putStringSet("hiddenApps", value).apply()

    /** "en", "ar", or empty for the phone's own language. */
    var lang: String
        get() = prefs.getString("lang", "")!!
        set(value) {
            // Written at once: the screen is rebuilt in the new language right after.
            prefs.edit().putString("lang", value).commit()
        }

    var streakStart: Long
        get() = prefs.getLong("streakStart", 0)
        set(value) = prefs.edit().putLong("streakStart", value).apply()

    var lastProblems: Set<String>
        get() = prefs.getStringSet("lastProblems", emptySet())!!.toSet()
        set(value) = prefs.edit().putStringSet("lastProblems", value).apply()

    // ----- partner server -----

    var server: String?
        get() = prefs.getString("server", null)
        set(value) = prefs.edit().putString("server", value).apply()

    var deviceId: String?
        get() = prefs.getString("deviceId", null)
        set(value) = prefs.edit().putString("deviceId", value).apply()

    var token: String?
        get() = prefs.getString("token", null)
        set(value) = prefs.edit().putString("token", value).apply()

    val connected: Boolean get() = server != null && deviceId != null && token != null

    var trusted: List<CloudPartner>
        get() = partners("trusted")
        set(value) = putPartners("trusted", value)

    var pending: List<CloudPartner>
        get() = partners("pending")
        set(value) = putPartners("pending", value)

    var inviteDisplay: String?
        get() = prefs.getString("inviteDisplay", null)
        set(value) = prefs.edit().putString("inviteDisplay", value).apply()

    var request: PendingRequest?
        get() {
            val id = prefs.getString("requestId", null) ?: return null
            return PendingRequest(id, prefs.getString("requestAction", "disable")!!, prefs.getLong("requestAt", 0))
        }
        set(value) {
            val e = prefs.edit()
            if (value == null) e.remove("requestId").remove("requestAction").remove("requestAt")
            else e.putString("requestId", value.id).putString("requestAction", value.action).putLong("requestAt", value.createdAt)
            e.apply()
        }

    /** Requests already used, so one approval can't be used twice (even with the clock set back). */
    var usedRequests: Set<String>
        get() = prefs.getStringSet("usedRequests", emptySet())!!.toSet()
        set(value) = prefs.edit().putStringSet("usedRequests", value.toList().takeLast(50).toSet()).apply()

    var lastSync: Long
        get() = prefs.getLong("lastSync", 0)
        set(value) = prefs.edit().putLong("lastSync", value).apply()

    var lastError: String?
        get() = prefs.getString("lastError", null)
        set(value) = prefs.edit().putString("lastError", value).apply()

    /** Events waiting to be sent (kept while offline). */
    @Synchronized
    fun queue(kind: String, params: JSONObject? = null) {
        if (kind !in Protocol.EVENTS) return
        val list = JSONArray(prefs.getString("queue", "[]"))
        val event = JSONObject().put("kind", kind).put("at", java.time.Instant.now().toString())
        if (params != null) event.put("params", params)
        list.put(event)
        while (list.length() > Protocol.MAX_QUEUE) list.remove(0)
        prefs.edit().putString("queue", list.toString()).commit()
    }

    @Synchronized
    fun takeQueue(): JSONArray {
        val list = JSONArray(prefs.getString("queue", "[]"))
        prefs.edit().putString("queue", "[]").commit()
        return list
    }

    @Synchronized
    fun putBack(events: JSONArray) {
        val now = JSONArray(prefs.getString("queue", "[]"))
        val merged = JSONArray()
        for (i in 0 until events.length()) merged.put(events.get(i))
        for (i in 0 until now.length()) merged.put(now.get(i))
        while (merged.length() > Protocol.MAX_QUEUE) merged.remove(0)
        prefs.edit().putString("queue", merged.toString()).commit()
    }

    fun disconnect() {
        prefs.edit().remove("server").remove("deviceId").remove("token").remove("trusted").remove("pending")
            .remove("inviteDisplay").remove("requestId").remove("requestAction").remove("requestAt").remove("queue")
            .remove("lastError").apply()
    }

    private fun partners(key: String): List<CloudPartner> {
        val list = JSONArray(prefs.getString(key, "[]"))
        return (0 until list.length()).map { CloudPartner.fromJson(list.getJSONObject(it)) }
    }

    private fun putPartners(key: String, value: List<CloudPartner>) {
        val list = JSONArray()
        value.forEach { list.put(it.toJson()) }
        prefs.edit().putString(key, list.toString()).apply()
    }
}
