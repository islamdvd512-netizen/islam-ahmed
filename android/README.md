# Steadfast for Android phones and tablets

Locks the family filter on an Android phone or tablet (Android 10 or newer) so that it can't be uninstalled or turned off without a partner. Arabic and English.

It works as the phone's **device owner**, the strongest control Android gives an app. While protection is on:

| Locked | How |
|---|---|
| Family DNS on Wi-Fi **and** mobile data | Private DNS set to CleanBrowsing Family or Cloudflare for Families, and locked |
| Uninstalling Steadfast | Blocked (a device owner app can't be removed; uninstall also blocked) |
| Erasing the phone from Settings, safe mode | Blocked |
| VPNs | Can't be set up or started; known VPN, proxy and Tor apps hidden |
| Other browsers | Hidden (an option), so Chrome is the only browser |
| Chrome | No private tabs, no built-in secure DNS, no proxy, safe search, YouTube restricted mode, Chrome's own adult-site filter |
| New users, guest, work and clone profiles | Blocked |
| USB debugging, apps from unknown sources, changing the clock | Blocked |

**Turning it off** needs the partner: the code they typed in when setting it up (five wrong codes pause entry for 15 minutes), or their approval through the partner app, signed on their own phone and checked on this one. Only then can Steadfast give up device owner and be uninstalled.

**What no app can block:** erasing the phone with the hardware buttons in recovery mode. See [docs/LOCKDOWN.md](../docs/LOCKDOWN.md) for what helps there (Factory Reset Protection, and the partner being alerted when the phone goes quiet).

## Setting it up

Android only lets an app become device owner from a computer, while no account is signed in on the phone.

1. Install the app (see "Building" below, or the `android-app` file from the latest build).
2. On the phone, **remove every account** for now: Settings → Accounts (Google, Samsung, and others). You add them back afterwards.
3. Turn on **Developer options** (tap "Build number" seven times) and **USB debugging**.
4. Connect the phone to a computer with [Android platform tools](https://developer.android.com/tools/releases/platform-tools) and run:

   ```bash
   adb shell dpm set-device-owner app.steadfast.android/.AdminReceiver
   ```

5. Open Steadfast. Let your partner type their code (one you don't know), choose the filter, and turn protection on. USB debugging is turned off for you.
6. Add your accounts back.
7. Optional: under **Partner alerts**, connect to the partner server and invite your partner. Check the safety code on both phones before you tap **Trust**.

If `dpm` says there are accounts on the device, an account is still signed in (some phones also need their manufacturer account removed). If it says the device is already provisioned with users, remove any extra users or work profile first.

## Building

`core/` is plain Kotlin (approval signatures, safety codes, the partner code, the rule lists) and builds with only a JDK:

```bash
./gradlew -p core test
```

The app needs the Android SDK (set `ANDROID_HOME`, or `sdk.dir` in `local.properties`):

```bash
./gradlew :app:assembleDebug
```

CI ([`.github/workflows/android.yml`](../.github/workflows/android.yml)) runs the core tests, builds the app, runs Android lint, and runs a real device test on an emulator: it makes the app device owner, turns protection on, checks every lock is really in place, and turns it off again with the partner's code.

For real use, build a release signed with **your own key**, given through `ANDROID_KEYSTORE_FILE`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. Keep the key safe: updates must be signed with the same key, and while protection is on the app can't be uninstalled to start over with a different one.
