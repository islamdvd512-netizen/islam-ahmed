# Steadfast

Software that helps people quit pornography: real blocking on every device, a lock held by someone they trust, and tools for the hard moments.

| Folder | What |
|---|---|
| [`desktop/`](desktop/) | Desktop app for Windows, macOS and Linux (Electron + TypeScript): DNS filtering, browser lockdown, background service, auto-update. |
| [`extension/`](extension/) | Browser extension for Chrome, Edge, Brave, Opera and Firefox: hides explicit images with an on-device model, forces safe search, blocks adult sites and explicit searches. |
| [`android/`](android/) | Android app for phones and tablets: device owner, so it can't be uninstalled or turned off without the partner; locked family DNS on Wi-Fi and mobile data. |
| [`server/`](server/) | Partner alerts server and partner web app: alerts, remote approval signed on the partner's phone, lock profiles for iPhone, iPad and Mac. |
| [`site/`](site/) | The website (English and Arabic): downloads, how it works, setup with pictures. Static, ready for Vercel. |
| [`docs/SETUP.md`](docs/SETUP.md) | Step-by-step setup with pictures: a Windows laptop, an Android phone and an Android tablet. |
| [`docs/LOCKDOWN.md`](docs/LOCKDOWN.md) | Making removal need the partner on every device, and what no software can prevent. |
| [`docs/BUSINESS.md`](docs/BUSINESS.md) | Business plan for the SaaS (accountability partners, mobile apps, subscriptions). |
| [`docs/ROADMAP.md`](docs/ROADMAP.md) | Every feature needed to be the most complete product in this space, and what is done. |

"Steadfast" (Arabic: "ثبات") is a working name. The app is available in Arabic and English.

## Downloads

Test builds of every app are published on each change: <https://github.com/islamdvd512-netizen/islam-ahmed/releases/tag/preview>

## Putting the website on Vercel

The website in `site/` is plain HTML, so there is nothing to build. `vercel.json` already tells Vercel to serve that folder.

1. Sign in at [vercel.com](https://vercel.com) with GitHub.
2. **Add New… → Project**, pick this repository, and click **Import**.
3. Leave every setting as it is and click **Deploy**.

To point the download buttons at another repository, change the two lines in `site/config.js`.

The partner alerts server (`server/`) can't run on Vercel: it keeps a database and stays running. Host it on a service that runs a Docker container with a disk (Render, Fly.io, Railway or a small VPS) using `server/Dockerfile`.
