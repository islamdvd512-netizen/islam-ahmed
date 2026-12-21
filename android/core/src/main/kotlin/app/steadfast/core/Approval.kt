package app.steadfast.core

import org.bouncycastle.crypto.params.Ed25519PublicKeyParameters
import org.bouncycastle.crypto.signers.Ed25519Signer
import java.time.Instant
import java.util.Base64

/** A partner this phone trusts: their approvals are accepted. */
data class Partner(val id: String, val name: String, val publicKey: String)

/** What the server says about a request; the phone checks the signature itself. */
data class ServerRequest(
    val id: String,
    val action: String,
    val status: String,
    val approval: Approval?,
)

data class Approval(val partnerId: String, val signature: String, val expiresAt: String)

sealed interface ApprovalCheck {
    data class Accepted(val partner: Partner, val expiresAt: Instant) : ApprovalCheck
    data class Refused(val reason: Reason) : ApprovalCheck

    enum class Reason { NOT_APPROVED, UNTRUSTED, EXPIRED, BAD_SIGNATURE }
}

/**
 * Remote approvals, exactly as on the desktop app (desktop/src/main/cloud.ts): the partner signs these lines with an
 * Ed25519 key that never leaves their browser. The server only carries the signature, so it can't make one up.
 */
object Approvals {
    private val KEY = Regex("^[A-Za-z0-9_-]{43}$")
    private val SIGNATURE = Regex("^[A-Za-z0-9_-]{86}$")
    private const val MAX_LIFETIME_SECONDS = 24 * 3600L + 60

    fun message(deviceId: String, requestId: String, action: String, expiresAt: String): String =
        listOf("steadfast-approval/1", deviceId, requestId, action, expiresAt).joinToString("\n")

    fun verify(publicKey: String, message: String, signature: String): Boolean {
        if (!KEY.matches(publicKey) || !SIGNATURE.matches(signature)) return false
        return try {
            val decoder = Base64.getUrlDecoder()
            val signer = Ed25519Signer()
            signer.init(false, Ed25519PublicKeyParameters(decoder.decode(publicKey), 0))
            val bytes = message.toByteArray(Charsets.UTF_8)
            signer.update(bytes, 0, bytes.size)
            signer.verifySignature(decoder.decode(signature))
        } catch (e: IllegalArgumentException) {
            false
        }
    }

    fun check(deviceId: String, trusted: List<Partner>, request: ServerRequest, now: Instant): ApprovalCheck {
        val approval = request.approval
        if (request.status != "approved" || approval == null) return ApprovalCheck.Refused(ApprovalCheck.Reason.NOT_APPROVED)
        val partner = trusted.firstOrNull { it.id == approval.partnerId }
            ?: return ApprovalCheck.Refused(ApprovalCheck.Reason.UNTRUSTED)
        val expires = try {
            Instant.parse(approval.expiresAt)
        } catch (e: Exception) {
            return ApprovalCheck.Refused(ApprovalCheck.Reason.EXPIRED)
        }
        if (!expires.isAfter(now)) return ApprovalCheck.Refused(ApprovalCheck.Reason.EXPIRED)
        // Never accept a long-lived approval, whatever the server says.
        if (expires.isAfter(now.plusSeconds(MAX_LIFETIME_SECONDS))) return ApprovalCheck.Refused(ApprovalCheck.Reason.BAD_SIGNATURE)
        val text = message(deviceId, request.id, request.action, approval.expiresAt)
        if (!verify(partner.publicKey, text, approval.signature)) return ApprovalCheck.Refused(ApprovalCheck.Reason.BAD_SIGNATURE)
        return ApprovalCheck.Accepted(partner, expires)
    }
}
