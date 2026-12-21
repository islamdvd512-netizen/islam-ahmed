package app.steadfast.core

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

/**
 * The partner's unlock code, stored only as a salted, slow hash: "pbkdf2$<iterations>$<salt>$<hash>".
 * (The desktop app uses scrypt; PBKDF2 is what every Android version has built in.)
 */
object PartnerCode {
    const val MIN_LENGTH = 6
    private const val ITERATIONS = 210_000
    private const val BYTES = 32
    private const val SEP = "$"

    fun hash(code: String, random: SecureRandom = SecureRandom(), iterations: Int = ITERATIONS): String {
        require(normalize(code).length >= MIN_LENGTH) { "The code needs at least $MIN_LENGTH characters." }
        val salt = ByteArray(16).also(random::nextBytes)
        val enc = Base64.getEncoder()
        return listOf("pbkdf2", iterations.toString(), enc.encodeToString(salt), enc.encodeToString(derive(normalize(code), salt, iterations)))
            .joinToString(SEP)
    }

    fun verify(code: String, stored: String): Boolean {
        val parts = stored.split(SEP)
        if (parts.size != 4 || parts[0] != "pbkdf2") return false
        val iterations = parts[1].toIntOrNull()?.takeIf { it in 1_000..10_000_000 } ?: return false
        return try {
            val dec = Base64.getDecoder()
            val expected = dec.decode(parts[3])
            MessageDigest.isEqual(derive(normalize(code), dec.decode(parts[2]), iterations), expected)
        } catch (e: IllegalArgumentException) {
            false
        }
    }

    /** Spaces and dashes don't count, and neither does letter case, so a code read aloud still works. */
    fun normalize(code: String): String = code.filterNot { it.isWhitespace() || it == '-' }.uppercase()

    private fun derive(code: String, salt: ByteArray, iterations: Int): ByteArray {
        val spec = PBEKeySpec(code.toCharArray(), salt, iterations, BYTES * 8)
        try {
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded
        } finally {
            spec.clearPassword()
        }
    }
}

/** Five wrong codes pause code entry for fifteen minutes, as on the desktop app. */
class GuessLimiter(
    private val maxWrong: Int = 5,
    private val pauseMillis: Long = 15 * 60_000L,
) {
    data class State(val wrong: Int = 0, val pausedUntil: Long = 0)

    fun canTry(state: State, now: Long): Boolean = now >= state.pausedUntil

    fun afterWrong(state: State, now: Long): State {
        val wrong = state.wrong + 1
        return if (wrong >= maxWrong) State(0, now + pauseMillis) else State(wrong, state.pausedUntil)
    }

    fun afterRight(): State = State()
}
