# Making protection hard to remove, on every device

The honest starting point: **no software can be made impossible to remove by the person who owns the device.** Whoever holds the device's top-level password, or can erase it and start again, can always get rid of any app. Anything that claims otherwise is either malware or not telling the truth.

What Steadfast does instead, on every device:

1. **Removing it needs your partner.** The partner holds a code or password you don't know. Uninstalling, turning protection off or loosening it asks for that code, or for their approval sent from their own phone.
2. **If it is removed anyway, your partner finds out.** The device tells the partner server when protection is turned off or something goes around it, and the partner is alerted when a device goes quiet.
3. **The ways around it are closed one by one**: other DNS, VPNs, proxies, private windows, other browsers, new user accounts, safe mode, erasing the device, where the system allows it.

The table shows what each device can reach today.

| Device | What locks it | Removing it without the partner | Partner alerted |
|---|---|---|---|
| **Android phone or tablet** | Steadfast app as **device owner** ([`android/`](../android/)) | Blocked: uninstalling, turning off, safe mode, erasing from Settings, new users, VPNs, Private DNS changes, USB debugging. Left open: erasing with the hardware buttons in recovery mode | Yes (when connected to a partner server), and when the device goes quiet |
| **iPhone or iPad** | Lock profile from the partner app, plus a Screen Time passcode the partner holds | Profile removal needs the partner's password. Deleting apps, changing accounts and erasing can be locked with Screen Time. A **supervised** iPad or iPhone can't remove the profile at all | When the device goes quiet (iPhone app planned) |
| **Mac** | Desktop app + its background service, plus the Mac lock profile | Needs the partner's code (app) and password (profile), if **you use a standard account and the partner holds the admin password** | Yes |
| **Windows PC or laptop** | Desktop app + its background service (runs as SYSTEM) | Uninstalling needs the partner's code, if **you use a standard account and the partner holds the admin password** | Yes, including "service removed" |
| **Linux** | Desktop app + systemd service | Same rule: the partner holds the root password | Yes |
| **Chrome, Edge, Brave, Firefox** | Browser extension, force-installed by policy | Can't be removed from the browser when installed by policy | Through the desktop app |
| **Home Wi-Fi** | Family DNS on the router, router password held by the partner | Needs the router password | No |

## The one rule that matters most on computers

On Windows, macOS and Linux, **an administrator can undo anything**. So:

1. Make a new **standard** (non-admin) account for daily use.
2. Install Steadfast from the admin account, turn on the background service and the partner lock.
3. Let your partner change the **admin password** to one you don't know, and keep it.
4. Use only the standard account from then on.

With that done, uninstalling, stopping the service, changing DNS or editing the hosts file all need the partner.

## Android phones and tablets

Steadfast becomes the phone's **device owner**, the strongest level Android gives an app. It is set once, from a computer. Full steps are in [`android/README.md`](../android/README.md).

While protection is on:

- The app can't be uninstalled or have its data cleared, and its rules stay in force even while it isn't running.
- **Private DNS** is set to a family filter and locked. It covers Wi-Fi and mobile data.
- VPNs can't be set up or started, and known VPN, proxy and Tor apps are hidden.
- Other browsers are hidden (an option). Chrome is locked: no private tabs, no secure-DNS bypass, no proxy, forced safe search, YouTube restricted mode.
- Erasing the phone from Settings, safe mode, new users, guest mode, work or clone profiles, USB debugging, apps from unknown sources and changing the clock are all blocked.
- Turning off needs the partner's code, or their approval signed on their own phone and checked on yours.

**What stays open:** erasing the phone with the hardware buttons in recovery mode. No app can block that. After such an erase, Google's Factory Reset Protection asks for the Google account that was on the phone. If your partner holds that account's password, the phone can't be set up again without them. Either way, the partner is alerted when the phone goes quiet.

## iPhone and iPad

1. **Lock profile** (in the partner app, under "Lock iPhone, iPad or Mac"): turns on the family DNS and blocks explicit content. Removing it asks for a password only the partner knows.
2. **Screen Time**, set by the partner with a passcode you don't know: Settings → Screen Time → Content & Privacy Restrictions.
   - iTunes & App Store Purchases → Deleting Apps: Don't Allow.
   - Content Restrictions → Web Content: Limit Adult Websites.
   - Account Changes: Don't Allow. Passcode Changes: Don't Allow.
   - Erasing the device from Settings then also asks for the Screen Time passcode.
3. **Strongest: supervised.** An iPhone or iPad supervised with Apple Configurator (on a Mac; it erases the device first) can't remove the profile at all, and the profile also turns on Apple's own adult-content filter and blocks VPN setup and erasing.

What stays open: erasing through a computer in recovery mode. Activation Lock then asks for the Apple ID password, and the partner is alerted when the device goes quiet.

## Browsers

The desktop app can force-install the browser extension through browser policy (planned, once it is in the stores). A force-installed extension can't be removed or turned off from the browser. Until then, the desktop app's browser policies already turn off private windows and the browsers' own secure DNS, so the family DNS can't be skipped.

## Your router

Set the router's DNS to the same family filter (CleanBrowsing Family: 185.228.168.168 and 185.228.169.168), and let your partner change the router's admin password. This covers every device on your Wi-Fi, including ones without Steadfast (smart TVs, consoles, guests).
