# Steadfast for desktop

Blocks adult content on Windows, macOS and Linux, and helps the person using it stay on track.

## What it does

| Loophole | How Steadfast closes it |
|---|---|
| Adult sites | Family-safe DNS filter (CleanBrowsing Family or Cloudflare for Families) on every network adapter |
| Search and YouTube | SafeSearch forced (by the filter and by browser policy), YouTube restricted mode |
| Browser "secure DNS" (DoH) | Turned off and locked by policy in Chrome, Edge, Brave, Chromium and Firefox |
| Other DoH servers (Opera, Vivaldi, apps) | Well-known DoH hostnames blocked in the hosts file |
| Private / Incognito windows | Turned off by browser policy |
| Social media and other sites | The user's own block list (one-click groups for Reddit, X, Telegram Web, Tumblr, Instagram, TikTok) |
| Someone changes the DNS, edits the hosts file, removes policies | Watchdog every 5 minutes and on window focus, desktop notification, one-click **Fix it now** |
| VPNs and proxies | Detected by the watchdog (adapters, system VPN connections, system proxy); the filter also blocks most VPN/proxy sites |
| Turning it off in a weak moment | Lock: none, **waiting time** (ask, wait 1–72 h, then a 24 h window to confirm), or **accountability partner** code. Removing sites from the block list needs the same lock |

**Arabic and English.** The app starts in Arabic when the computer is set to Arabic, with a full right-to-left layout and correct Arabic plurals. You can switch languages from the top bar. All text, including errors, watchdog warnings and notifications, lives in `src/shared/i18n.ts`. A test makes sure every language has every text with the same `{placeholders}`.

Plus recovery tools: a streak counter (a slip keeps your best streak), an **urge helper** (guided breathing, 90-second timer, your own reasons, ideas), and step-by-step guides for the router, Android, iPhone/iPad and mobile data.

Protection is set at the operating-system level, so it stays on when the app is closed. While it is on, the app starts with the computer (Windows, macOS) and keeps watching in the background.

## Run it

```bash
npm install
npm start            # real mode: asks for the administrator password when you turn protection on
npm run start:dry    # development: prints the scripts instead of running them, changes nothing
npm test
npm run dist         # installers in ./release (NSIS on Windows, DMG on macOS, AppImage on Linux)
```

Build installers on the operating system they target. Signed installers need a code-signing certificate (Windows) and an Apple Developer ID (macOS).

## How it works

```
src/
  main/
    main.ts            Electron app, IPC, background watchdog, login item
    service.ts         All decisions (enable, disable, lock, block list, health); tested without Electron
    lock.ts            Lock rules; partner code stored as a salted scrypt hash
    streak.ts          Streak counting
    sites.ts           Block-list validation and one-click groups
    health.ts          Watchdog probes (no admin rights) and their evaluation
    elevate.ts         Runs a generated script once with the OS admin prompt
    enforcement/       Script builders for Windows (PowerShell), macOS and Linux (sh)
  shared/i18n.ts       All text, in English and Arabic (used by the UI and the main process)
  preload/preload.ts   The only bridge between UI and main process (contextIsolation + sandbox)
  renderer/            The UI (plain TypeScript, strict Content-Security-Policy)
```

Safety rules in the code:
- Only constants and validated domain names reach a generated script, and every value is quoted.
- Turning protection off removes only what Steadfast added: its own registry values, policy files and hosts-file block. Other policies and hosts entries stay.
- A refused admin prompt leaves the app's state unchanged.

## Known limits (next steps)

- **The lock lives in the user's own settings file.** Someone determined could edit it, or uninstall the app. The fix is a privileged background service that owns the settings, plus partner alerts when a device stops reporting. Both are planned for the SaaS version (see `../docs/BUSINESS.md`).
- DNS-over-HTTPS to an unknown server by IP address can't be blocked by hostname.
- Linux support is experimental: it uses systemd-resolved, and other per-link DNS can still answer.
- The Windows and macOS scripts are syntax-checked and their hosts-file logic is tested, but they still need a test pass on real Windows and macOS machines before release.
