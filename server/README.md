# Steadfast partner server

The server behind **partner alerts**: someone the user trusts (an *accountability partner*) gets told when protection on the user's computer is weakened, and can approve requests from their phone.

It has two parts:

- **An API** for the desktop app (check-ins, events, approval requests) and for partners.
- **The partner app**: a small web app (`public/`) that works in any modern browser and can be added to a phone's home screen. It shows alerts as phone notifications through Web Push.

## What partners see, and what they never see

Partners see whether protection is working, never what the user does.

| Partners see | Never sent to the server |
|---|---|
| Device name, last check-in, protection on/off, lock type, background service on/off | Web history, visited sites, searches |
| Problems the watchdog found: DNS changed, VPN, proxy, part of the filter removed | Screenshots, screen contents, messages |
| Events: protection turned off, lock loosened, sites removed from the block list, background protection removed, too many wrong codes | The user's block list or reasons |
| Approval requests and the reason the user typed | The partner code |
| Streak days (only if the user chooses to share it) | |

A new partner only sees alerts from after they joined.

## How it stays trustworthy

- **Approvals are signed on the partner's phone.** When a partner joins, their browser makes an Ed25519 key. The private half is stored so that even the page can't read it out. Each approval is a signature over *device, request, action and end time*. The desktop app checks that signature with the key it saved at pairing, so a hacked or lying server can't approve anything.
- **Safety code.** Both apps show a short code made from the partner's key. If the codes match, the server didn't swap the key.
- **Proof of key.** Joining needs a signature from the new key, so nobody can register someone else's key.
- **Tokens** are random 256-bit values. Only their SHA-256 is stored.
- **Invite codes** are single-use, last 24 hours, carry 50 bits, and guesses are limited per address. The invite link puts the code after `#`, which browsers never send to servers or logs.
- **Push messages** are encrypted for the partner's browser (Web Push), so Google, Apple or Mozilla can't read them. They carry only the alert kind and device name; the phone writes the words in the partner's language.
- **Going quiet is an alert too.** If a device stops checking in (switched off, app removed, internet blocked), each partner is told after the time they choose (2 hours to a week; 24 hours by default), and told again when it's back.
- The web app has a strict Content-Security-Policy (no inline code), no third-party scripts, fonts or trackers.

## Locking iPhones, iPads and Macs

The partner app also makes an Apple settings profile (`public/profile.js`). It is built in the partner's browser, so the removal password never reaches the server.

| Device | What the profile does |
|---|---|
| iPhone or iPad | Encrypted family DNS on Wi-Fi and mobile data, explicit content off. Removing the profile needs the partner's password. The steps shown also set up Screen Time with a passcode only the partner knows (adult websites limited, no passcode, account or app-deletion changes). |
| Supervised iPhone or iPad | All of the above, plus: the profile can't be removed at all, DNS can't be turned off, Apple's adult-website filter, and no erasing from Settings, no VPN apps, no other profiles. The device has to be supervised once with Apple Configurator (this erases it). |
| Mac | Encrypted family DNS for every app, which can't be turned off, removable only with the partner's password. The everyday account should be a standard user. |

The `.mobileconfig` file holds the password in readable form (profiles can only be encrypted by an MDM server), so the partner installs it on the device themselves and deletes the file. Profiles are unsigned, so devices show them as "Unverified"; that doesn't change what they do.

## Run it

Node 22.13 or newer (it uses the built-in `node:sqlite`).

```bash
npm ci
npm run build
PUBLIC_URL=https://partners.example.com npm start
```

Or with Docker:

```bash
docker build -t steadfast-server .
docker run -d -p 8787:8787 -v steadfast-data:/data -e PUBLIC_URL=https://partners.example.com steadfast-server
```

Put it behind HTTPS (Caddy, nginx, a platform's load balancer): browsers allow push notifications and signing keys only on secure pages.

| Setting | Default | Meaning |
|---|---|---|
| `PORT` | `8787` | Port to listen on |
| `HOST` | `0.0.0.0` | Address to listen on |
| `DATA_DIR` | `./data` | Folder for the SQLite database. Back it up. |
| `PUBLIC_URL` | `http://localhost:PORT` | Address people open; used in invite links |
| `PUSH_CONTACT` | `PUBLIC_URL` | Contact for push services (`mailto:` or `https:`) |
| `TRUST_PROXY` | off | Set to `1` behind a reverse proxy, so rate limits use `X-Forwarded-For` |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | made on first start and kept in the database | Push keys. Changing them unsubscribes every phone. |

## API

All requests and answers are JSON. Devices and partners send `Authorization: Bearer <token>`.

**Device (desktop app)**

| Call | What it does |
|---|---|
| `POST /v1/devices` `{name, platform, lang}` | Register; returns `{deviceId, token}` |
| `GET /v1/device` | The device and its partners |
| `PATCH /v1/device` `{name?, lang?}` | Rename |
| `DELETE /v1/device` | Delete (partners are told first) |
| `POST /v1/device/heartbeat` `{protection, lockMode, service, problems[], version, streakDays?}` | Check in (every 10 minutes) |
| `POST /v1/device/events` `{events: [{kind, at?, params?}]}` | Report up to 50 events, including ones queued while offline |
| `POST /v1/device/invites` | New invite: `{code, display, link, expiresAt}` |
| `GET /v1/device/partners` | Partners with `publicKey` and `fingerprint` |
| `DELETE /v1/device/partners/:id` | Remove a partner (every partner is told) |
| `POST /v1/device/requests` `{action, reason?}` | Ask partners to approve `disable`, `remove-service`, `loosen-lock` or `remove-sites` |
| `GET /v1/device/requests/:id` | Status; when approved, includes `{partnerId, expiresAt, signature}` |
| `POST /v1/device/requests/:id/cancel` | Cancel |

**Partner (web app)**

| Call | What it does |
|---|---|
| `POST /v1/partners/join` `{code, name, publicKey, proof, lang}` | Join with an invite. An existing partner sends their token instead of a key to add another device |
| `GET /v1/partner` | Devices with live status and open requests |
| `PATCH /v1/partner` `{name?, lang?}` | Update |
| `DELETE /v1/partner` | Delete account (devices are told) |
| `GET /v1/partner/alerts?device=&before=&limit=` | Alerts, newest first |
| `PATCH /v1/partner/devices/:id` `{offlineHours}` | When to be told a device went quiet |
| `DELETE /v1/partner/devices/:id` | Stop being a partner for a device |
| `POST /v1/partner/requests/:id/approve` `{expiresAt, signature}` | Approve (signature over the approval text, up to 24 hours) |
| `POST /v1/partner/requests/:id/deny` | Decline |
| `GET /v1/push/key`, `POST/DELETE /v1/partner/push` | Phone notifications |

The approval text is these lines joined by `\n`: `steadfast-approval/1`, device id, request id, action, end time (ISO 8601 with milliseconds, UTC). The join proof signs `steadfast-join/1\n<CODE>`.

## Tests

```bash
npm test            # logic and HTTP API (34 tests)
npm run build && npm run e2e   # the partner app in a real Chromium, English and Arabic
```

CI also builds the Docker image and checks that it answers.

## Not yet done

- Email and SMS alerts (only phone/browser push for now).
- Billing (the plan in `docs/BUSINESS.md`).
- Native phone apps; the web app covers partners for now.
