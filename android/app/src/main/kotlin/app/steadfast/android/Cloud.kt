package app.steadfast.android

import app.steadfast.core.Approval
import app.steadfast.core.SafetyCode
import app.steadfast.core.ServerRequest
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection

class CloudError(val status: Int, val code: String, message: String) : Exception(message)

/** The partner alerts server (server/ in this repository). It only relays: approvals are checked on the phone. */
class CloudClient(private val server: String, private val token: String? = null) {
    fun call(method: String, path: String, body: JSONObject? = null): JSONObject {
        val connection = try {
            java.net.URI(server + path).toURL().openConnection() as HttpURLConnection
        } catch (e: IOException) {
            throw CloudError(0, "network", e.message ?: "network")
        }
        try {
            connection.requestMethod = method
            connection.connectTimeout = 15_000
            connection.readTimeout = 15_000
            connection.instanceFollowRedirects = false
            connection.setRequestProperty("Accept", "application/json")
            if (token != null) connection.setRequestProperty("Authorization", "Bearer $token")
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toString().toByteArray(Charsets.UTF_8)) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            val json = try {
                JSONObject(text.ifEmpty { "{}" })
            } catch (e: Exception) {
                JSONObject()
            }
            if (status !in 200..299) {
                throw CloudError(status, json.optString("error", "error"), json.optString("message", "HTTP $status"))
            }
            return json
        } catch (e: IOException) {
            throw CloudError(0, "network", e.message ?: "network")
        } finally {
            connection.disconnect()
        }
    }

    fun register(name: String, lang: String): Pair<String, String> {
        val r = call("POST", "/v1/devices", JSONObject().put("name", name).put("platform", "android").put("lang", lang))
        return r.getString("deviceId") to r.getString("token")
    }

    fun heartbeat(protection: Boolean, problems: List<String>, version: String, streakDays: Int?) {
        val body = JSONObject()
            .put("protection", protection)
            .put("lockMode", "partner")
            .put("service", protection)
            .put("problems", JSONArray(problems))
            .put("version", version)
        if (streakDays != null) body.put("streakDays", streakDays)
        call("POST", "/v1/device/heartbeat", body)
    }

    fun sendEvents(events: JSONArray) {
        call("POST", "/v1/device/events", JSONObject().put("events", events))
    }

    fun invite(): String = call("POST", "/v1/device/invites").getString("display")

    fun partners(): List<CloudPartner> {
        val list = call("GET", "/v1/device/partners").optJSONArray("partners") ?: JSONArray()
        return (0 until list.length()).map {
            val o = list.getJSONObject(it)
            val key = o.getString("publicKey")
            // The safety code is worked out here, never taken from the server.
            CloudPartner(o.getString("id"), o.optString("name", "?"), key, SafetyCode.of(key))
        }
    }

    fun request(action: String, reason: String): String =
        call("POST", "/v1/device/requests", JSONObject().put("action", action).put("reason", reason)).getString("id")

    fun getRequest(id: String): ServerRequest {
        val o = call("GET", "/v1/device/requests/$id")
        val a = o.optJSONObject("approval")
        val approval = a?.let { Approval(it.getString("partnerId"), it.getString("signature"), it.getString("expiresAt")) }
        return ServerRequest(o.getString("id"), o.getString("action"), o.getString("status"), approval)
    }

    fun cancel(id: String) {
        call("POST", "/v1/device/requests/$id/cancel")
    }

    fun deleteDevice() {
        call("DELETE", "/v1/device")
    }
}
