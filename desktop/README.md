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

## Background protection

One administrator prompt installs a small **background service** that runs with system rights:

| | Windows | macOS | Linux |
|---|---|---|---|
| Runs as | Scheduled task as SYSTEM: at startup, every 5 minutes if not running, restart on failure | LaunchDaemon (root), `KeepAlive` | systemd service (root), `Restart=always` |
| Settings | `%ProgramData%\Steadfast` (SYSTEM and Administrators only) | `/Library/Application Support/Steadfast` (root, 0700) | `/var/lib/steadfast` (root, 0700) |
| App connects over | `127.0.0.1:47621` | `/var/run/steadfast.sock` | `/run/steadfast.sock` |

What it adds:
- **Self-repair.** Every 2 minutes it checks protection and silently re-applies anything that was changed (DNS, hosts block, browser policies), with no prompt. Each repair is counted, shown in the app, and logged to `events.jsonl` for future partner alerts.
- **The lock moves into the service.** The app asks the service; the service checks the lock. Editing a settings file no longer helps, because a standard user can't read or write the service's files.
- **Code guessing is paused.** After 5 wrong partner codes, codes are refused for 15 minutes.
- **Uninstall protection (Windows).** The uninstaller asks the app first (`build/installer.nsh`). The app allows it only with the lock's permission, then turns protection off and removes the service. Updates skip this check.
- **Removing the service** needs the same permission as turning protection off. The app then takes the settings back.

The service is the app's own executable run as plain Node (`ELECTRON_RUN_AS_NODE=1`) on `dist/main/daemon/daemon.js`, which is unpacked from `app.asar` for this. To try it during development without changing the system:

```bash
npm run daemon:dev   # dry run, settings in ./.dev-daemon
STEADFAST_DRY_RUN=1 STEADFAST_ENDPOINT=.dev-daemon/steadfast.sock npx electron .   # in another terminal
```

CI installs the real service on Windows, macOS and Linux runners, turns protection on through it, checks the lock, and removes it again (`scripts/ci-e2e.cjs`).

## Partner alerts

Connect to a partner server (see `../server`) in the **Partner alerts** card, invite a partner with a one-time code, and they get alerts on their phone. Partners see only whether protection works, never browsing.

- **What is reported:** protection on/off, waiting time started or cancelled, lock loosened, sites removed from the block list, too many wrong codes, DNS changed, VPN or proxy found, part of the filter removed, background protection removed. Plus a check-in every 10 minutes: if it stops, partners hear that the computer went quiet.
- **Who reports:** the background service when it is installed (so it keeps reporting when the app is closed), otherwise the app. Events wait in the settings while offline and are sent later.
- **Asking a partner:** with a lock on, "Ask my partner to approve" sends a request with your reason. The partner's phone signs the approval with a key that never leaves it; this computer checks the signature with the key it saved when you trusted that partner, so the server can't forge one. An approval works once, for one action, for up to an hour.
- **Trusting a partner** adds a way through the lock, so it needs the lock's permission. Compare the safety code with the one on their phone first. Removing a trusted partner or disconnecting also needs the lock, and partners are told.

For development, `STEADFAST_SERVER=http://localhost:8787` fills in the server address. `scripts/partner-e2e.cjs` runs the app's partner features against the real server.

Protection is set at the operating-system level, so it stays on when the app is closed. While it is on, the app starts with the computer (Windows, macOS) and keeps watching in the background.

## Run it

```bash
npm install
npm start            # real mode: asks for the administrator password when you turn protection on
npm run start:dry    # development: prints the scripts instead of running them, changes nothing
npm test
npm run dist         # installers in ./release (NSIS on Windows, DMG on macOS, AppImage on Linux)
```

Build installers on the operating system they target.

## Releases and updates

- Push a tag such as `v0.2.0` (it must match `version` in `package.json`). The **Release** workflow builds the installers on Windows, macOS and Linux and uploads them to a **draft** GitHub release, together with the update files (`latest.yml`, `latest-mac.yml`, `latest-linux.yml`). It also publishes the partner server image to `ghcr.io`.
- Check the draft and publish it. Installed copies look for updates a minute after starting and then every 6 hours, download in the background, and install when the app quits (or when the "update ready" notice is clicked). On Linux only the AppImage updates itself; the .deb is updated by installing the new one.
- Updates are off in development, and when `STEADFAST_NO_UPDATES=1` is set.
- After an update on Windows the installer restarts the background service, so protection isn't left without its watchdog.

**Signing.** The workflow signs only when these repository secrets exist, and builds unsigned installers otherwise:

| Secret | For |
|---|---|
| `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | Windows code-signing certificate (base64 .pfx) and its password |
| `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD` | Apple Developer ID Application certificate (base64 .p12) and its password |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` | Apple notarization |

Unsigned builds work, but Windows SmartScreen and macOS Gatekeeper warn about them, and macOS won't update an unsigned app automatically. Certificates come from the project owner's own Apple Developer and code-signing accounts; never commit them.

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
    daemon/            The background service: entry point, socket protocol, install/remove scripts, paths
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

- **An administrator can still remove anything.** Someone with the admin password can delete the scheduled task, LaunchDaemon or service by hand. Nothing on a computer can stop its own administrator. With **partner alerts** on, this is no longer silent: the partner hears that the computer stopped checking in. Keep your daily account a standard user and give the admin password to your partner.
- In background-service mode, a proxy set in the user's own session is shown in the app but not yet reported to partners (the service runs outside the user session).
- On macOS and Linux there is no uninstaller to hook: deleting the app leaves the DNS protection in place, but stops the self-repair.
- Without the background service, the lock lives in the user's own settings file.
- DNS-over-HTTPS to an unknown server by IP address can't be blocked by hostname.
- Linux support is experimental: it uses systemd-resolved, and other per-link DNS can still answer. The background service needs the .deb (or a source install), not the AppImage.
- CI installs and removes protection for real on Windows, macOS and Linux runners, and checks that blocked sites stop resolving. A pass on ordinary home computers (different network adapters, VPN clients, antivirus) is still worth doing before a wide release.
