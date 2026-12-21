# Roadmap: the most complete product in this space

The goal: more complete than any blocker or accountability app, on every device, in the user's language, and private.

✅ done · 🔜 next · 📋 planned

One honest rule shapes everything below. **No blocker can be 100% impossible to bypass on a device its owner controls.** The most complete product makes bypassing *hard, slow and visible*: layered blocking, a lock held by someone else, alerts when anything changes, and real help in the moment of an urge.

## 1. Blocking on the computer

| Feature | Status |
|---|---|
| Family DNS filter on every network adapter | ✅ |
| Browser "secure DNS" turned off and locked (Chrome, Edge, Brave, Chromium, Firefox) | ✅ |
| SafeSearch and YouTube restricted mode forced | ✅ |
| Private / Incognito windows turned off | ✅ |
| Other secure-DNS servers blocked (hosts file) | ✅ |
| User's own block list, with one-click social media groups | ✅ |
| Watchdog: changed DNS, VPN, proxy, removed blocks, with a notification and one-click fix | ✅ |
| **Privileged background service**: re-applies protection by itself with no prompt, owns the settings (the user can't edit them), survives the app being closed | ✅ |
| **Uninstall protection**: uninstalling needs the lock (Windows installer) | ✅ |
| Partner alerted when the app or service is removed anyway | ✅ (removal event, plus an alert when the computer goes quiet) |
| Partner codes paused after 5 wrong guesses | ✅ |
| Browser extension: blurs explicit images and videos *inside* allowed sites (Reddit, X), using an on-device AI model | ✅ (`extension/`) |
| Keyword blocking in searches and site names (English, Arabic, Franco-Arabic; help searches allowed) | ✅ (in the extension) |
| Block VPN and proxy apps from being installed or run (known executables) | 📋 |
| App blocking (for example Telegram Desktop) and schedules (for example no internet after midnight) | 📋 |
| Our own filtering DNS resolver with custom categories, as a backup to the outside providers | 📋 |

## 2. Every device

| Platform | Status |
|---|---|
| Windows, macOS | ✅ (needs testing on real machines before release) |
| Linux | ✅ experimental |
| Android phones and tablets: device-owner app, locked family DNS on Wi-Fi **and** mobile data, uninstall, reset, safe mode, VPN and new-user blocking, Chrome locked down, turn-off by partner code or signed approval | ✅ (`android/`; tested on an emulator in CI, real phones still to try) |
| Android: install from a QR code at first setup (no computer needed), Play Store listing | 📋 |
| iPhone / iPad / Mac: lock profile from the partner app (family DNS, explicit content off, removal needs the partner's password; supervised devices can't remove it) | ✅ |
| iPhone / iPad app: Screen Time API, alerts | 📋 |
| Guide to making removal need the partner on every device ([docs/LOCKDOWN.md](LOCKDOWN.md)) | ✅ |
| Browser extension (Chrome, Edge, Brave, Opera, Firefox, Firefox for Android): also covers ChromeOS and school computers | ✅ (store listing to do) |
| Desktop app force-installs and locks the extension through browser policy | 📋 (needs the store ID) |
| Router: guided setup for common routers, later a router app or partnership | 📋 |

## 3. Accountability

| Feature | Status |
|---|---|
| Partner code typed on the device | ✅ |
| Waiting-time lock (1–72 hours, then a 24-hour window to confirm) | ✅ |
| Removing blocked sites or loosening the lock needs the same permission | ✅ |
| Partner app (web, installs on a phone) with one-time invites | ✅ |
| Alerts to the partner: protection weakened, VPN found, device offline, app uninstalled | ✅ (phone push) |
| Remote turn-off requests: the partner approves or declines from a distance | ✅ (signed on the partner's phone, checked on the computer) |
| "I'm struggling" button that messages the partner | 📋 |
| Several partners (up to 5) | ✅ |
| Weekly status summary (status only, never history), email alerts | 📋 |

## 4. Recovery support

| Feature | Status |
|---|---|
| Streak counter (a slip keeps the best streak) | ✅ |
| Urge helper: guided breathing, 90-second timer, personal reasons, ideas | ✅ |
| Slip notes (kept only on the device) | ✅ |
| Trigger insights: times and situations when slips happen, from the user's own notes | 📋 |
| Daily check-in (mood, sleep, stress) and milestone celebrations (7, 30, 90, 365 days) | 📋 |
| A short course: how habits and urges work, and how recovery works, with practical exercises | 📋 |
| Personal relapse-prevention plan builder | 📋 |
| Optional faith mode: Quran verses, supplications, prayer-time reminders (off by default) | 📋 |
| Directory of counselors and support groups, and crisis resources by country | 📋 |
| Moderated anonymous community | 📋 |

## 5. Languages

| Language | Status |
|---|---|
| English, Arabic (right-to-left, Arabic plurals, starts in the system language) | ✅ |
| French, Turkish, Urdu, Persian, Indonesian, Malay, Spanish, and more | 📋 (one new `i18n.ts` dictionary each; a test checks completeness) |

## 6. Privacy and trust

| Feature | Status |
|---|---|
| Local-first: no browsing history or screenshots, ever | ✅ |
| Partner code stored only as a salted hash | ✅ |
| Partner approvals signed end to end; the server can't fake them | ✅ |
| End-to-end encryption of alert contents | 📋 |
| Open-source blocking core and an independent security audit | 📋 |
| Clear privacy policy; delete-my-data | 📋 |

## 7. Families and organisations

| Feature | Status |
|---|---|
| Parent dashboard, child profiles, schedules | 📋 |
| Counselor and organisation console (many clients, status only) | 📋 |

## 8. Release quality

| Feature | Status |
|---|---|
| Unit tests, CI on Windows, macOS and Linux | ✅ |
| Real install and removal tested in CI on Windows, macOS and Linux | ✅ (home machines still to try) |
| Release workflow, automatic updates | ✅ |
| Signed and notarized installers | 🔜 (workflow ready; needs the owner's certificates) |
| Accessibility review (keyboard, screen readers, contrast) | 📋 |
| Opt-in crash reports | 📋 |

## Recommended build order

1. ~~Privileged background service + uninstall protection~~ ✅ done.
2. ~~Partner alerts: partner app, alerts, remote approval~~ ✅ done (server in `server/`). Billing for the paid tier is still to do.
3. ~~Release workflow and auto-update~~ ✅ done. Signing needs the owner's certificates.
4. ~~Browser extension with on-device image filtering~~ ✅ done. Store listings still to do.
5. ~~Android~~ ✅ done (device owner). ~~iPhone/iPad lock profile~~ ✅ done. An iPhone app with Screen Time is next.
6. **Recovery program** (insights, course, faith mode), then more languages.
