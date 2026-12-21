package app.steadfast.core

import java.security.MessageDigest
import java.util.Base64

/** The partner's safety code, computed from their key here rather than trusted from the server. Same as server/src/ids.ts. */
object SafetyCode {
    private const val ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

    fun of(publicKey: String): String {
        val digest = MessageDigest.getInstance("SHA-256").digest(Base64.getUrlDecoder().decode(publicKey))
        var bits = 0L
        for (i in 0 until 8) bits = (bits shl 8) or (digest[i].toLong() and 0xff)
        bits = bits ushr 4
        val out = CharArray(12)
        for (i in 11 downTo 0) {
            out[i] = ALPHABET[(bits and 31).toInt()]
            bits = bits ushr 5
        }
        val s = String(out)
        return "${s.substring(0, 4)} ${s.substring(4, 8)} ${s.substring(8)}"
    }
}
