# Steadfast: business plan (draft)

## 1. The idea

Many people want to stop watching pornography and can't, because every block they set up they can also remove in a weak moment. Steadfast closes the loopholes on every device and lets a trusted person hold the key. It also helps in the moment an urge hits.

**Promise:** "Real protection on all your devices, a lock you can't undo alone, and help when it's hard."

## 2. Who it's for

1. **Individuals in recovery** (main paying user): adults who want to quit and want accountability.
2. **Accountability partners**: friend, spouse, mentor, sponsor or counselor. They don't pay, but they bring new users.
3. **Families**: parents protecting their children's devices (the same technology, sold as a family plan).
4. **Later, organisations**: counselors, recovery programs, religious communities, schools (bulk licences).

## 3. Why people would pick us

Competitors exist (accountability and blocker apps such as Covenant Eyes, Ever Accountable, Canopy, BlockerX and Qustodio). Where we can stand out:

| Gap | Steadfast |
|---|---|
| Mostly English-only, Western-focused | **Arabic and English from day one**, regional pricing for the Middle East and North Africa |
| Some accountability apps send screenshots of your screen | **Privacy first**: partners see *status* (protected, weakened, offline), never browsing history or screenshots |
| Blocking only, or reports only | **Blocking + lock + recovery tools** (urge helper, streaks, reasons, trigger journal) |
| Easy to bypass with VPN, DoH, router or another browser | **Loophole checklist** across router, desktop and mobile, with a watchdog that alerts the partner |
| Expensive monthly plans | **Useful free tier**, low-cost Pro, family plan |
| Generic tone | Optional **faith-friendly mode** (for example Islamic reminders and supplications), off by default |

## 4. Product and pricing

| Plan | Price (to test) | What's in it |
|---|---|---|
| **Free** | $0 | Desktop app: filter, browser locks, block list, waiting-time lock, partner code typed on the device, urge helper, streak |
| **Pro** | ~$4.99/month or ~$39/year | Partner app and alerts (tamper, VPN, device offline, uninstall), unlimited devices, mobile apps, weekly status email, partner-approved turn-off requests from a distance |
| **Family** | ~$7.99/month | Up to 6 people, parent dashboard, schedules |
| **Organisations** | per seat | Counselor/program dashboard for many clients |

Regional prices (purchasing-power pricing) for lower-income markets. Run a 14-day Pro trial.

## 5. How the SaaS works

```
 Desktop app ──┐                                 ┌── Partner (web + phone)
 Android app ──┼── HTTPS ──>  Steadfast API  ────┤    alerts, approve/deny turn-off
 iOS app    ───┘   status     (auth, devices,    └── User dashboard
                   heartbeats  partners, billing)
```

- **Device heartbeat**: every few minutes each device sends *only* its health (protected / which check failed / VPN detected). No URLs and no history.
- **Partner alerts**: when a device weakens, stops reporting (uninstalled or killed), or asks to turn off.
- **Remote unlock**: the user asks; the partner approves in their app. This replaces typing the code on the device.
- **Tamper resistance (desktop)**: a small privileged background service (Windows Service / macOS LaunchDaemon) owns the settings and re-applies the filter. The UI can't weaken it without permission from the server.
- **Stack suggestion**: TypeScript everywhere. API on Node (Fastify) + PostgreSQL, hosted on a managed platform. Email via a transactional provider, push via Firebase Cloud Messaging / Apple Push.
- **Payments**: Stripe where it is available to your business. If it isn't available in your country, a merchant of record (Paddle, Lemon Squeezy) handles cards, VAT and payouts. App Store and Google Play billing are required for purchases inside mobile apps.

## 6. Mobile: what's possible

| | Android | iPhone / iPad |
|---|---|---|
| Filtering | Local VPN service (VpnService) doing DNS filtering on Wi-Fi **and mobile data** | System DNS settings (NEDNSSettingsManager) + Screen Time API web filter |
| Stop uninstall / bypass | Device Admin + Accessibility (strict Google Play policy: needs a declaration and a clear disclosure) | Screen Time API (FamilyControls) with the partner holding the passcode. Needs Apple's Family Controls entitlement |
| VPN apps | Our filter occupies the VPN slot, so another VPN app turns ours off, and the partner gets an alert | Block app installs through Screen Time |

Store reviews for this category are strict. Budget time for them, and write the privacy disclosures carefully.

## 7. Roadmap

| Phase | Goal | Deliverable |
|---|---|---|
| **0. Now** | Working desktop MVP | `desktop/` — filter, locks, block list, watchdog, urge helper (done) |
| **1. Weeks 1–4** | Release-ready desktop | Test on real Windows/macOS, code signing, auto-update, Arabic translation (RTL UI), installer, landing page |
| **2. Weeks 5–10** | SaaS core | Accounts, partner invite, heartbeats, alerts, remote unlock, privileged desktop service, billing |
| **3. Weeks 10–18** | Android app | VPN-based filter, uninstall protection, partner alerts |
| **4. Weeks 18–26** | iOS app | Screen Time + DNS settings, partner alerts |
| **5. Later** | Growth | Family and organisation dashboards, counselor marketplace, browser extension, router guide/partnerships |

## 8. Getting users

- **Content in Arabic and English**: short videos and articles on how to quit and how to block every loophole. The router and VPN guides alone are strong search content.
- **Partners bring users**: every partner invite is a new person who sees the product.
- **Communities**: mosques and churches, youth programs, university groups, recovery groups, counselors and therapists (offer free counselor accounts).
- **App-store search**: "porn blocker", "حجب المواقع الإباحية", "accountability".
- **Referral**: a free month for both people.

## 9. Costs to start

| Item | Rough cost |
|---|---|
| Apple Developer Program | $99/year |
| Google Play developer account | $25 once |
| Windows code-signing certificate | about $200–400/year (cloud signing services can be cheaper) |
| Hosting, database, email | about $20–50/month at the start |
| Domain + landing page | about $20/year |

## 10. Trust, privacy and law

- Collect the minimum. Health and recovery data is **sensitive**: encrypt it, never sell it, delete it on request, and publish a clear privacy policy.
- No screenshots and no browsing history, as a product principle and a selling point.
- Respect the store rules on VPN, Accessibility and Device Admin use, and on Family Controls.
- Follow GDPR (EU users) and the local data-protection laws in the markets you sell in.
- Never use explicit material to build or test the product. Rely on the filter providers' lists and on safe test domains.

## 11. Risks

| Risk | Answer |
|---|---|
| Store rejection (mobile) | Start with desktop + Android outside the Play Store if needed, follow the policies closely, and offer the web dashboard |
| Bypass by tech-savvy users | Layered defence + partner alerts: a bypass becomes visible, which is the real deterrent |
| Filter provider changes terms | Support several DNS providers; later run our own filtering resolver |
| Small team | Ship desktop first, then add the SaaS in thin slices |

## 12. Success measures

- Week-4 retention of active users; share of users who add a partner (target: over 40%)
- Free → Pro conversion (target: 3–5%)
- Average streak length, and the share of urge-helper sessions that end with "I'm okay now"
