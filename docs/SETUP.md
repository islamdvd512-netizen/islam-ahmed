# Setting up Steadfast on a laptop, an Android phone and an Android tablet

About 30 minutes for all three. You need the person you trust next to you for the steps marked **Partner**: they type codes and passwords that you must not know.

**Downloads** (open the link on the device itself): <https://github.com/islamdvd512-netizen/islam-ahmed/releases/tag/preview>

| File | For |
|---|---|
| `Steadfast-Setup-windows.exe` | Windows laptop |
| `Steadfast-mac.dmg` | Mac laptop (M1 or newer) |
| `Steadfast-android.apk` | Android phone and tablet |

These are test builds. They aren't signed with a paid certificate yet, so Windows and Android warn you once before installing.

---

## 1. The laptop (Windows)

![The desktop app before protection is on](images/desktop-en.png)

1. Download `Steadfast-Setup-windows.exe` and open it. If Windows says "Windows protected your PC", click **More info**, then **Run anyway**.
2. Open Steadfast. Keep **CleanBrowsing Family** and click **Turn on protection**. Windows asks for your password: click **Yes**.
3. Click **Turn on background protection** and click **Yes** again. Now changes to the filter are undone by themselves, and the app can't be uninstalled without the lock.
4. Under **Lock**, choose **Accountability partner**. **Partner:** type a code you don't see, twice, and click **Save lock**. Write it down and keep it.
5. Make yourself a normal user, so you can't undo any of this:
   1. Settings → Accounts → Other users → **Add account** → "I don't have this person's sign-in information" → "Add a user without a Microsoft account".
   2. Name it `Admin`. **Partner:** type its password.
   3. Click the new `Admin` account → **Change account type** → **Administrator** → OK.
   4. Sign out. **Partner:** sign in to `Admin`, go to Settings → Accounts → Other users → your account → **Change account type** → **Standard User** → OK. Sign out.
   5. Sign in to your own account again. From now on, anything that needs administrator rights asks for the partner's password.

Arabic: choose **العربية** at the top of the app.

![The desktop app in Arabic](images/desktop-ar.png)

---

## 2. The Android phone

Do this once on the phone, then repeat the same steps on the tablet. Android 10 or newer.

### a. Install the app

1. Make sure **Google Chrome** is installed and updated (Play Store). It will be the only browser, because Chrome is the one Steadfast can lock down.
2. On the phone, open the download link above and tap `Steadfast-android.apk`.
3. When Android asks, allow your browser to **install unknown apps**, then tap **Install**. If Play Protect warns about an unknown app, tap **More details** → **Install anyway**.
4. Open Steadfast. It shows **Not set up yet**:

<img src="images/android-en-0-setup.png" width="300" alt="Steadfast on Android before setup">

### b. Make Steadfast the phone's "device owner"

This is what stops it from ever being uninstalled or turned off without your partner. Android only allows it from a computer, while no account is on the phone.

1. **Remove every account for now**: Settings → Accounts (or "Passwords & accounts") → tap each one → **Remove account**. Google, Samsung, Xiaomi, WhatsApp backup, all of them. You add them back at the end. On Samsung, also delete **Secure Folder** if you use it.
2. **Turn on USB debugging**: Settings → About phone → tap **Build number** seven times. Then open **Developer options** (Settings → System, or at the very bottom of Settings on Samsung) and turn on **USB debugging**. (Xiaomi, Redmi, POCO: also turn on **USB debugging (Security settings)**.)
3. **On the laptop**: download [Android platform tools for Windows](https://developer.android.com/tools/releases/platform-tools) and unzip it. Open the `platform-tools` folder, click the address bar, type `cmd` and press Enter.
4. Connect the phone with a USB cable. Type `adb devices` and press Enter. On the phone, tap **Allow** on "Allow USB debugging?".
5. Type this (or tap **Copy** in the app and send it to yourself) and press Enter:

   ```bash
   adb shell dpm set-device-owner app.steadfast.android/.AdminReceiver
   ```

   It should say `Success: Device owner set`. If it says there are accounts on the device, an account is still signed in: go back to step 1.
6. Unplug the phone.

### c. Turn protection on

1. Open Steadfast and tap **Check again**. It now shows **Protection is off**.
2. **Partner:** type a code you don't see in **Your partner's code**, twice, and tap **Save code**. It can be the same code as the laptop. Keep it written down.
3. Keep **CleanBrowsing Family** and **Hide other browsers** checked, and tap **Turn protection on**.

<img src="images/android-en-2-ready.png" width="300" alt="Ready to turn on"> <img src="images/android-en-3-on.png" width="300" alt="Protection is on">

4. Add your accounts back: Settings → Accounts → **Add account**.

USB debugging is turned off for you. From now on, uninstalling Steadfast, erasing the phone from Settings, safe mode, VPN apps and changing the DNS are all blocked. Turning it off needs your partner's code.

In Arabic: tap **العربية** at the top.

<img src="images/android-ar-3-on.png" width="300" alt="Protection is on, in Arabic">

---

## 3. The Android tablet

Same as the phone: section 2, steps a, b and c.

---

## If you ever need to turn it off

Your partner types their code under **Turn off**. Then **Remove** appears, which lets you uninstall the app. Five wrong codes pause code entry for 15 minutes.

To install a newer test version on a phone where protection is on: turn it off with the partner's code, tap **Remove**, install the new version, and do section 2 again.

## What no app can block

Erasing a phone with its hardware buttons (recovery mode). Afterwards, Android's Factory Reset Protection asks for the Google account that was on the phone. If your partner sets that account's password, the phone can't be set up again without them. See [LOCKDOWN.md](LOCKDOWN.md) for every device.
