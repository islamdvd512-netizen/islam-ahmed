package app.steadfast.core

import java.security.SecureRandom
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Vectors made with Node's crypto, the same code the server and desktop app use. */
private const val KEY = "6kpsY-KcUgq-9VB7Ey7F-ZVHdq6-vnuSQh7qaRRG0iw"
private const val SIGNATURE = "T8VfFH0amWFwEEzd9n0I8j52Hy24wTa86UjzENl2LfAKXB_fXy-KRYDZrGXYDAnwbU69F19WeESyuKx3tQ0-Dw"
private const val EXPIRES = "2026-12-21T12:30:00.000Z"

class SafetyCodeTest {
    @Test
    fun `matches the server and partner app`() {
        assertEquals("CSM7 NBFR CAYQ", SafetyCode.of("A".repeat(43)))
        assertEquals("ZT0J R4QK ND6E", SafetyCode.of(KEY))
    }
}

class ApprovalTest {
    private val partner = Partner("par_1", "Omar", KEY)
    private val now = Instant.parse("2026-12-21T12:00:00Z")
    private fun request(
        status: String = "approved",
        action: String = "disable",
        id: String = "req_123",
        signature: String = SIGNATURE,
        expires: String = EXPIRES,
        partnerId: String = "par_1",
    ) = ServerRequest(id, action, status, Approval(partnerId, signature, expires))

    @Test
    fun `accepts a good signature from a trusted partner`() {
        val result = Approvals.check("dev_abc", listOf(partner), request(), now)
        assertIs<ApprovalCheck.Accepted>(result)
        assertEquals("Omar", result.partner.name)
    }

    @Test
    fun `refuses anything else`() {
        fun reason(r: ServerRequest, device: String = "dev_abc", trusted: List<Partner> = listOf(partner), at: Instant = now) =
            (Approvals.check(device, trusted, r, at) as ApprovalCheck.Refused).reason

        assertEquals(ApprovalCheck.Reason.NOT_APPROVED, reason(request(status = "pending")))
        assertEquals(ApprovalCheck.Reason.NOT_APPROVED, reason(ServerRequest("req_123", "disable", "approved", null)))
        assertEquals(ApprovalCheck.Reason.UNTRUSTED, reason(request(), trusted = emptyList()))
        assertEquals(ApprovalCheck.Reason.UNTRUSTED, reason(request(partnerId = "par_2")))
        assertEquals(ApprovalCheck.Reason.EXPIRED, reason(request(), at = Instant.parse("2026-12-21T12:30:00Z")))
        assertEquals(ApprovalCheck.Reason.EXPIRED, reason(request(expires = "soon")))
        // Signed for another device, request or action.
        assertEquals(ApprovalCheck.Reason.BAD_SIGNATURE, reason(request(), device = "dev_other"))
        assertEquals(ApprovalCheck.Reason.BAD_SIGNATURE, reason(request(id = "req_124")))
        assertEquals(ApprovalCheck.Reason.BAD_SIGNATURE, reason(request(action = "remove-service")))
        // A changed expiry breaks the signature.
        assertEquals(ApprovalCheck.Reason.BAD_SIGNATURE, reason(request(expires = "2026-12-21T12:31:00.000Z")))
        assertEquals(ApprovalCheck.Reason.BAD_SIGNATURE, reason(request(signature = "x")))
        val flipped = (if (SIGNATURE[0] == 'A') "B" else "A") + SIGNATURE.substring(1)
        assertEquals(ApprovalCheck.Reason.BAD_SIGNATURE, reason(request(signature = flipped)))
        // Too far ahead: never trusted, even with a good signature.
        assertEquals(ApprovalCheck.Reason.BAD_SIGNATURE, reason(request(), at = Instant.parse("2026-12-20T12:00:00Z")))
    }

    @Test
    fun `message is the shared format`() {
        assertEquals("steadfast-approval/1\nd\nr\ndisable\nt", Approvals.message("d", "r", "disable", "t"))
        assertFalse(Approvals.verify("bad", "m", SIGNATURE))
    }
}

class PartnerCodeTest {
    @Test
    fun `hashes and checks codes`() {
        val stored = PartnerCode.hash("ab12-cd34", SecureRandom(), iterations = 2_000)
        assertTrue(stored.startsWith("pbkdf2$2000$"))
        assertTrue(PartnerCode.verify("AB12 CD34", stored))
        assertTrue(PartnerCode.verify("ab12cd34", stored))
        assertFalse(PartnerCode.verify("ab12cd35", stored))
        assertFalse(PartnerCode.verify("ab12cd34", "plain"))
        assertFalse(PartnerCode.verify("ab12cd34", "pbkdf2\$5\$x\$y"))
        assertFalse(PartnerCode.verify("ab12cd34", "pbkdf2\$2000\$%%%\$y"))
    }

    @Test
    fun `refuses short codes`() {
        val error = runCatching { PartnerCode.hash("abc-12") }.exceptionOrNull()
        assertIs<IllegalArgumentException>(error)
    }

    @Test
    fun `pauses after five wrong codes`() {
        val limiter = GuessLimiter()
        var state = GuessLimiter.State()
        repeat(4) { state = limiter.afterWrong(state, 1_000) }
        assertTrue(limiter.canTry(state, 1_000))
        state = limiter.afterWrong(state, 1_000)
        assertFalse(limiter.canTry(state, 1_000 + 14 * 60_000))
        assertTrue(limiter.canTry(state, 1_000 + 15 * 60_000))
        assertEquals(GuessLimiter.State(), limiter.afterRight())
    }
}

class PolicyTest {
    @Test
    fun `restrictions depend on the Android version`() {
        val old = Policy.restrictionsFor(29)
        assertTrue("disallow_config_private_dns" in old)
        assertFalse("no_add_clone_profile" in old)
        assertFalse("no_add_clone_profile" in Policy.restrictionsFor(34))
        assertTrue("no_add_clone_profile" in Policy.restrictionsFor(35))
        assertTrue(Policy.restrictionsFor(35).containsAll(listOf("no_factory_reset", "no_safe_boot", "no_config_vpn", "no_debugging_features")))
    }

    @Test
    fun `dns choices`() {
        assertEquals("family-filter-dns.cleanbrowsing.org", Policy.Dns.of(null).privateDnsHost)
        assertEquals("family.cloudflare-dns.com", Policy.Dns.of("cloudflare").privateDnsHost)
    }

    @Test
    fun `never hides Chrome, and lists have no repeats`() {
        val all = Policy.appsToHide(true)
        assertFalse(Policy.CHROME in all)
        assertEquals(all.size, all.toSet().size)
        assertTrue(Policy.appsToHide(false).size < all.size)
        assertEquals("off", Policy.CHROME_POLICY["DnsOverHttpsMode"])
    }

    @Test
    fun `server addresses`() {
        assertEquals("https://alerts.example.org", Protocol.normalizeServer(" https://alerts.example.org/ "))
        assertEquals("https://example.org:8443/api", Protocol.normalizeServer("https://example.org:8443/api/"))
        assertEquals("http://10.0.2.2:8080", Protocol.normalizeServer("http://10.0.2.2:8080"))
        assertNull(Protocol.normalizeServer("http://example.org"))
        assertNull(Protocol.normalizeServer("https://user:pw@example.org"))
        assertNull(Protocol.normalizeServer("https://example.org/?x=1"))
        assertNull(Protocol.normalizeServer("not a url"))
    }
}
