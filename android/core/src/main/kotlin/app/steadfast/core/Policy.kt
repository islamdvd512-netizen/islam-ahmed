package app.steadfast.core

/**
 * What the phone app enforces as device owner. Plain data, so it is tested here and the Android side only applies it.
 */
object Policy {
    enum class Dns(val id: String, val privateDnsHost: String) {
        CLEANBROWSING("cleanbrowsing", "family-filter-dns.cleanbrowsing.org"),
        CLOUDFLARE("cloudflare", "family.cloudflare-dns.com");

        companion object {
            fun of(id: String?): Dns = entries.firstOrNull { it.id == id } ?: CLEANBROWSING
        }
    }

    /** A user restriction (UserManager.DISALLOW_*), by its string value, and the Android version that has it. */
    data class Restriction(val key: String, val minSdk: Int, val why: String)

    val RESTRICTIONS: List<Restriction> = listOf(
        Restriction("no_factory_reset", 22, "Erasing the phone from Settings would remove everything."),
        Restriction("no_safe_boot", 23, "Safe mode starts the phone without this app."),
        Restriction("disallow_config_private_dns", 29, "The family DNS can't be changed or turned off."),
        Restriction("no_config_vpn", 21, "A VPN would go around the family DNS; this also stops VPN apps from starting."),
        Restriction("no_add_user", 21, "A new user or guest wouldn't be protected."),
        Restriction("no_add_managed_profile", 26, "A work profile wouldn't be protected."),
        Restriction("no_add_clone_profile", 34, "A clone profile wouldn't be protected."),
        Restriction("no_remove_user", 21, "Keeps the protected user in place."),
        Restriction("no_debugging_features", 21, "USB debugging could be used to take the protection off."),
        Restriction("no_install_unknown_sources_globally", 29, "Apps from outside the store could bring a way around it."),
        Restriction("no_config_date_time", 28, "Changing the clock could make an old approval look new."),
        Restriction("no_config_tethering", 21, "Keeps other devices from sharing this phone's connection unfiltered."),
    )

    fun restrictionsFor(sdk: Int): List<String> = RESTRICTIONS.filter { sdk >= it.minSdk }.map { it.key }

    const val CHROME = "com.android.chrome"

    /**
     * Chrome's managed settings (the same policy names as on the desktop). Values are Bundle-friendly:
     * Boolean, Int or String.
     */
    val CHROME_POLICY: Map<String, Any> = linkedMapOf(
        // Chrome's own secure DNS would go around the family DNS.
        "DnsOverHttpsMode" to "off",
        "ForceGoogleSafeSearch" to true,
        // 2 = strict restricted mode on YouTube.
        "ForceYouTubeRestrict" to 2,
        // 1 = private (incognito) tabs can't be opened.
        "IncognitoModeAvailability" to 1,
        // 1 = Chrome's own adult-site filter.
        "SafeSitesFilterBehavior" to 1,
        // A proxy would go around the family DNS: Chrome connects directly.
        "ProxyMode" to "direct",
    )

    /**
     * Apps hidden while protection is on: they'd go around the family DNS (VPNs, Tor, proxies)
     * or are browsers that can't be locked down the way Chrome can.
     * Hidden apps stay installed; they come back when protection is turned off with the partner's agreement.
     */
    val BYPASS_APPS: List<String> = listOf(
        // Tor
        "org.torproject.torbrowser", "org.torproject.torbrowser_alpha", "org.torproject.android", "info.guardianproject.orfox",
        // VPNs and proxies
        "com.cloudflare.onedotonedotonedotone", "com.psiphon3", "com.psiphon3.subscription", "com.expressvpn.vpn",
        "com.nordvpn.android", "net.openvpn.openvpn", "de.blinkt.openvpn", "com.wireguard.android", "ch.protonvpn.android",
        "free.vpn.unblock.proxy.turbovpn", "hotspotshield.android.vpn", "com.tunnelbear.android", "com.surfshark.vpnclient.android",
        "com.windscribe.vpn", "org.getlantern.lantern", "com.github.shadowsocks", "com.v2ray.ang", "com.anchorfree.hssvpn",
        "com.privateinternetaccess.android", "com.ixolit.ipvanish", "com.vpn.free.hotspot.secure.vpnify", "com.fast.free.unblock.secure.vpn",
        "com.opera.max.global", "org.outline.android.client", "com.adguard.vpn", "com.adguard.android", "app.intra",
        "com.urbanvpn.android", "com.kaspersky.secure.connection", "com.avast.android.secureline", "com.zaz.vpn",
    )

    val OTHER_BROWSERS: List<String> = listOf(
        "org.mozilla.firefox", "org.mozilla.firefox_beta", "org.mozilla.fenix", "org.mozilla.focus", "org.mozilla.klar",
        "org.mozilla.fennec_fdroid", "org.mozilla.rocket", "com.opera.browser", "com.opera.mini.native", "com.opera.gx",
        "com.brave.browser", "com.brave.browser_beta", "com.duckduckgo.mobile.android", "com.microsoft.emmx",
        "com.sec.android.app.sbrowser", "com.UCMobile.intl", "com.uc.browser.en", "com.kiwibrowser.browser",
        "com.vivaldi.browser", "com.yandex.browser", "mark.via.gp", "com.ecosia.android", "org.chromium.chrome",
        "com.android.chrome.beta", "com.chrome.beta", "com.chrome.dev", "com.chrome.canary", "com.mi.globalbrowser",
        "com.huawei.browser", "com.hsv.freeadblockerbrowser", "com.cloudmosa.puffinFree", "com.aloha.browser",
        "com.tenta.android", "com.stoutner.privacybrowser.standard", "us.spotco.fennec_dos", "io.github.forkmaintainers.iceraven",
    )

    fun appsToHide(hideOtherBrowsers: Boolean): List<String> =
        if (hideOtherBrowsers) BYPASS_APPS + OTHER_BROWSERS else BYPASS_APPS
}

/** Words shared with the partner server (server/src/hub.ts). */
object Protocol {
    const val PLATFORM = "android"
    val ACTIONS = listOf("disable", "remove-service", "loosen-lock", "remove-sites")
    val EVENTS = listOf(
        "protection-on", "protection-off", "disable-requested", "disable-cancelled", "lock-loosened",
        "locked-out", "sites-removed", "vpn", "proxy", "dns", "filter-removed", "service-removed",
    )
    val PROBLEMS = listOf("dns", "vpn", "proxy", "filter-removed")
    const val SYNC_MINUTES = 15
    const val MAX_QUEUE = 200

    /** Only https, except a server on this machine (for development). Same rule as the desktop app. */
    fun normalizeServer(input: String): String? {
        val uri = try {
            java.net.URI(input.trim())
        } catch (e: Exception) {
            return null
        }
        val scheme = uri.scheme?.lowercase() ?: return null
        val host = uri.host ?: return null
        val local = host == "localhost" || host == "127.0.0.1" || host == "[::1]" || host == "::1" || host == "10.0.2.2"
        if (scheme != "https" && !(scheme == "http" && local)) return null
        if (uri.rawUserInfo != null || uri.rawQuery != null || uri.rawFragment != null) return null
        val port = if (uri.port == -1) "" else ":${uri.port}"
        val path = (uri.rawPath ?: "").trimEnd('/')
        return "$scheme://$host$port$path"
    }
}
