# Steadfast for browsers

A browser extension for Chrome, Edge, Brave, Opera and Firefox (desktop and Android). It covers the gap that DNS filtering leaves: explicit pictures on sites that are otherwise fine, such as social media and search results.

Everything runs on the device. No image, address or search ever leaves the browser.

## What it does

| Protection | How |
|---|---|
| **Hides explicit images and videos** | Every picture starts blurred and is checked by an image model ([NSFWJS](https://github.com/infinitered/nsfwjs), MobileNetV2, about 93% accurate) running on this device. Pictures that pass are shown; flagged ones stay blurred and greyed out. It covers `<img>`, `<picture>`, lazy loading, pictures swapped later, CSS background images, SVG images, video posters, video frames (sampled every 4 seconds while playing) and open shadow DOM. |
| **Three strictness levels** | Relaxed (only explicit), Balanced (also very revealing) and Strict (anything revealing; a picture that can't be checked stays hidden). |
| **Forces safe search** | Google, Bing, DuckDuckGo and Yahoo; YouTube restricted mode through Google's `YouTube-Restrict` header. A `safe=off` in the address is corrected. |
| **Blocks adult sites** | About 100 of the largest sites, any site whose name contains explicit words, the `.xxx`, `.porn`, `.adult` and `.sex` domains, and the user's own list. Blocked sites can't load images, videos or scripts in other pages either. |
| **Blocks explicit searches** | On search engines, YouTube, X, Reddit, TikTok, Pinterest, Facebook, Tumblr and Instagram, in English, Arabic and Arabic written in Latin letters. It reads disguised spellings ("p0rn", "p o r n", "pooorn"). Searches for help ("porn addiction recovery", "علاج إدمان الإباحية") are never blocked. |
| **A wait before loosening** | Turning something off, choosing a looser level or removing a site waits (1 hour by default, up to 24 hours) and can be cancelled. Tightening is instant. |
| **A kind blocked page** | Says why, offers a short breathing exercise and a few things to do instead. |
| **English and Arabic** | The whole interface, with right-to-left layout. |

Counters (images hidden, pages and searches blocked) stay on the device.

## Locking it

On a computer with the Steadfast desktop app, the extension adds to its protection; it doesn't replace it. To stop the extension from being loosened, set browser policy for it (Chrome, Edge: `3rdparty` extension policy; Firefox: `policies.json`, `3rdparty`):

| Policy | Effect |
|---|---|
| `locked: true` | Every protection stays on; loosening changes are refused. |
| `strictness` | The lowest level allowed. |
| `customSites` | Sites always blocked. |
| `delayMinutes` | The shortest wait allowed. |

The schema is in [`static/schema.json`](static/schema.json). To also stop the extension from being removed or turned off, force-install it with the `ExtensionInstallForcelist` (Chrome, Edge) or `ExtensionSettings` / `installation_mode: force_installed` (Firefox) policy once it is published in the store.

## Build and test

```bash
npm install
npm run typecheck
npm test              # rules, search terms, strictness, settings, translations
npm run build         # dist/chrome and dist/firefox
npm run package       # also dist/steadfast-<browser>-<version>.zip, ready for the stores
npm run build:test    # test build with test hooks (never publish this)
npm run e2e           # loads the test build into Chromium and checks it on real pages (needs openssl)
```

To try it: Chrome → `chrome://extensions` → Developer mode → **Load unpacked** → `dist/chrome`. Firefox → `about:debugging` → **This Firefox** → **Load Temporary Add-on** → `dist/firefox/manifest.json`.

The end-to-end test maps every host name to a local HTTPS server, so it checks Google, Bing and YouTube rules without reaching those sites. It covers the image filter with the real model, safe search, the YouTube header, site and search blocking, the popup, the wait before loosening, the Arabic interface and the counters.

## How it works

- `src/shared/rules.ts` builds the browser's network rules (`declarativeNetRequest`). The browser applies them itself, so blocking and safe search work even while the extension's background script is asleep.
- `src/content/content.ts` runs in every page and frame. `static/content.css` blurs every picture from the first paint, so nothing flashes before it is checked.
- `src/classifier/` runs the model with TensorFlow.js (WebGL, or CPU when WebGL isn't there): in an offscreen document on Chrome, in the background page on Firefox.
- `src/shared/terms.ts` recognises explicit searches; `src/background/main.ts` turns them away before the results load.
- Images the page can read are drawn into a 224×224 thumbnail in the page; others are fetched by the extension. Results are cached by address.

## Known limits

- Pictures drawn on a `<canvas>`, inside closed shadow DOM, or in cross-origin video without CORS frames can't be checked (cross-origin video falls back to its poster; at Strict it stays hidden).
- The model is good but not perfect: some explicit pictures get through and some ordinary ones get blurred. Strict errs on the side of hiding.
- Firefox asks the user to allow the extension on all sites after installing; the popup shows a button for it until that's done.
- An extension can be removed by whoever controls the browser, unless it is force-installed by policy.
