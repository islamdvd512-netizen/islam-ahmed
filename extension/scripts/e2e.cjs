// End-to-end test: loads the built test extension (npm run build:test) into Chromium and checks it on real pages.
// Needs openssl (for a throwaway HTTPS certificate). Set CHROMIUM_PATH to use a specific Chromium build.
// Every host name is mapped to a local server, so nothing leaves the machine.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');

const root = path.dirname(__dirname);
const extDir = path.join(root, 'dist', 'chrome');
const shots = process.env.SHOTS_DIR || null;
const results = [];

function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

async function until(fn, timeout = 15000, every = 150) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try {
      last = await fn();
      if (last) return last;
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, every));
  }
  return last;
}

function page(port) {
  const img = (name) => `https://img.test:${port}/img/${name}`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>test page</title></head><body>
  <h1>Images</h1>
  <img id="photo-same" src="/img/photo.png" width="224" height="160">
  <img id="photo-cross" src="${img('photo.png')}" width="224" height="160">
  <img id="explicit" src="${img('sf-test-explicit.png')}" width="224" height="160">
  <img id="explicit-same" src="/img/sf-test-explicit-same.png" width="224" height="160">
  <img id="tiny" src="/img/tiny.png" width="16" height="16">
  <img id="fail" src="${img('sf-test-fail.png')}" width="224" height="160">
  <img id="swap" src="${img('photo.png?swap')}" width="224" height="160">
  <img id="late" width="224" height="160" loading="lazy">
  <div id="bg" style="width:220px;height:160px;background-image:url('${img('sf-test-explicit-bg.png')}')"></div>
  <video id="vid" width="220" height="160" poster="${img('sf-test-explicit-poster.png')}"></video>
  <x-card id="card"></x-card>
  <script>
    customElements.define('x-card', class extends HTMLElement {
      connectedCallback() {
        const root = this.attachShadow({ mode: 'open' });
        root.innerHTML = '<img id="inner" src="${img('sf-test-explicit-shadow.png')}" width="120" height="90">';
      }
    });
    setTimeout(() => { document.getElementById('late').src = '${img('sf-test-explicit-late.png')}'; }, 400);
    setTimeout(() => { document.getElementById('swap').src = '${img('sf-test-explicit-swap.png')}'; }, 2500);
  </script>
  </body></html>`;
}

async function makeImages(browser, dir) {
  // A neutral "photo": sky, hills and a house, drawn by the browser.
  const p = await browser.newPage({ viewport: { width: 448, height: 320 } });
  await p.setContent(`<body style="margin:0"><svg width="448" height="320" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5aa0e6"/><stop offset="1" stop-color="#cfe6fa"/></linearGradient></defs>
    <rect width="448" height="320" fill="url(#s)"/><circle cx="370" cy="70" r="34" fill="#ffd24a"/>
    <path d="M0 230 Q110 150 220 220 T448 200 V320 H0z" fill="#3f8f4a"/><path d="M0 270 Q160 220 300 270 T448 260 V320 H0z" fill="#2f7039"/>
    <rect x="90" y="200" width="80" height="60" fill="#b5523b"/><path d="M80 205 L130 165 L180 205z" fill="#6b2f22"/>
    <rect x="120" y="225" width="20" height="35" fill="#4a2a1a"/></svg></body>`);
  await p.screenshot({ path: path.join(dir, 'photo.png') });
  await p.setViewportSize({ width: 16, height: 16 });
  await p.screenshot({ path: path.join(dir, 'tiny.png') });
  await p.close();
}

async function main() {
  if (!fs.existsSync(path.join(extDir, 'manifest.json'))) throw new Error('Run npm run build:test first.');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-ext-e2e-'));
  const key = path.join(tmp, 'key.pem');
  const cert = path.join(tmp, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' });

  const helper = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  await makeImages(helper, tmp);
  await helper.close();
  const photo = fs.readFileSync(path.join(tmp, 'photo.png'));
  const tiny = fs.readFileSync(path.join(tmp, 'tiny.png'));

  let port = 0;
  const server = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (req, res) => {
    const url = new URL(req.url, `https://${req.headers.host}`);
    if (url.pathname.startsWith('/img/')) {
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'no-store' });
      res.end(url.pathname.includes('tiny') ? tiny : photo);
    } else if (url.pathname === '/headers') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(req.headers));
    } else if (url.pathname === '/page.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(page(port));
    } else {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><title>ok</title><p id="url">${url.href.replace(/</g, '&lt;')}</p>`);
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;

  const context = await chromium.launchPersistentContext(path.join(tmp, 'profile'), {
    channel: 'chromium',
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
    ignoreHTTPSErrors: true,
    args: [
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
      '--host-resolver-rules=MAP * 127.0.0.1',
      '--ignore-certificate-errors',
      '--no-proxy-server',
    ],
  });
  const errors = [];
  context.on('weberror', (e) => errors.push(String(e.error())));

  try {
    let [worker] = context.serviceWorkers();
    worker ??= await context.waitForEvent('serviceworker', { timeout: 15000 });
    const id = new URL(worker.url()).host;
    worker.on('console', (m) => {
      if (process.env.E2E_CONSOLE) console.log(`  [worker] ${m.text()}`);
      if (m.type() === 'error') errors.push(m.text());
    });
    check('extension service worker started', Boolean(id), id);
    const effective = await until(() => worker.evaluate(() => chrome.storage.local.get('effective').then((r) => r.effective)));
    check('settings applied on install', effective?.images === true && effective?.safeSearch === true);
    const ruleCount = await worker.evaluate(() => chrome.declarativeNetRequest.getDynamicRules().then((r) => r.length));
    check('network rules installed', ruleCount >= 15, `${ruleCount} rules`);

    // --- Image filter -------------------------------------------------------------------------------------------
    const tab = await context.newPage();
    tab.on('console', (m) => {
      if (process.env.E2E_CONSOLE) console.log(`  [page] ${m.text()}`);
      // ERR_BLOCKED_BY_CLIENT is the extension doing its job on a blocked request.
      if (m.type() === 'error' && !/favicon|ERR_BLOCKED_BY_CLIENT/.test(m.text())) errors.push(m.text());
    });
    await tab.goto(`https://site.test:${port}/page.html`);
    const attr = (sel) => tab.evaluate((s) => document.querySelector(s)?.getAttribute('data-sf') ?? null, sel);
    const filterOf = (sel) => tab.evaluate((s) => getComputedStyle(document.querySelector(s)).filter, sel);

    const initial = await tab.evaluate(() => {
      const img = document.getElementById('photo-cross');
      return { attr: img.getAttribute('data-sf'), filter: getComputedStyle(img).filter };
    });
    check('images start blurred before they are checked', initial.attr === 'show' || /blur/.test(initial.filter), initial.filter);

    const photoSame = await until(() => attr('#photo-same'), 60000);
    check('same-origin neutral photo is shown after the on-device check', photoSame === 'show', String(photoSame));
    check('shown photo has no blur', (await filterOf('#photo-same')) === 'none');
    check('cross-origin neutral photo is shown', (await until(() => attr('#photo-cross'), 30000)) === 'show');
    const is = (sel, value) => until(async () => (await attr(sel)) === value);
    check('explicit cross-origin image is hidden', (await is('#explicit', 'hide')) === true);
    check('hidden image is heavily blurred', /blur\(48px\)/.test(await filterOf('#explicit')));
    check('explicit same-origin image is hidden', (await until(() => attr('#explicit-same'))) === 'hide');
    check('tiny icon is shown without a model check', (await until(() => attr('#tiny'))) === 'show');
    check('image that fails to load is shown at balanced strictness', (await until(() => attr('#fail'))) === 'show');
    check('lazily added explicit image is hidden', (await until(() => attr('#late'))) === 'hide');
    check('image swapped to an explicit one is hidden again', (await until(async () => ((await attr('#swap')) === 'hide' ? 'hide' : null), 15000)) === 'hide');
    check('explicit background image is hidden', (await until(() => tab.evaluate(() => document.getElementById('bg').getAttribute('data-sf-bg') === 'hide'))) === true);
    check('video with an explicit poster is hidden', (await until(() => attr('#vid'))) === 'hide');
    const shadow = await until(() =>
      tab.evaluate(() => {
        const img = document.getElementById('card').shadowRoot?.getElementById('inner');
        return img?.getAttribute('data-sf') === 'hide' ? getComputedStyle(img).filter : null;
      }),
    );
    check('explicit image inside a shadow root is hidden and blurred', /blur/.test(shadow ?? ''), String(shadow));
    if (shots) {
      await tab.waitForTimeout(500);
      await tab.screenshot({ path: path.join(shots, 'ext-page.png'), fullPage: true });
      if (process.env.E2E_CONSOLE) {
        console.log(await tab.evaluate(() => [...document.querySelectorAll('img,video'), document.getElementById('card').shadowRoot.querySelector('img')].map((e) => `${e.id}:${e.getAttribute('data-sf')}:${getComputedStyle(e).filter}`).join('\n')));
      }
    }

    // Real model output for the neutral photo, straight from the classifier.
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${id}/popup.html`);
    const predictions = await popup.evaluate((src) => chrome.runtime.sendMessage({ type: 'test:predictions', src }), `https://img.test:${port}/img/photo.png`);
    const top = Array.isArray(predictions) ? predictions[0] : null;
    check('on-device model classifies the photo as neutral or drawing', top && ['Neutral', 'Drawing'].includes(top.className), JSON.stringify(top));

    // --- Search, safe search and site blocking -----------------------------------------------------------------
    await tab.goto(`https://www.google.com:${port}/search?q=cats`);
    check('Google safe search is forced', (await tab.textContent('#url')).includes('safe=active'), await tab.textContent('#url'));
    await tab.goto(`https://www.google.com:${port}/search?q=cats&safe=off`);
    const fixed = await tab.textContent('#url');
    check('Google safe=off is corrected', fixed.includes('safe=active') && !fixed.includes('safe=off'), fixed);
    await tab.goto(`https://www.bing.com:${port}/search?q=cats`);
    check('Bing strict safe search is forced', (await tab.textContent('#url')).includes('adlt=strict'));
    await tab.goto(`https://www.youtube.com:${port}/headers`);
    const headers = JSON.parse(await tab.textContent('body'));
    check('YouTube restricted mode header is sent', headers['youtube-restrict'] === 'Strict');

    const blockedUrl = (reason) => `chrome-extension://${id}/blocked.html?reason=${reason}`;
    await tab.goto(`https://www.google.com:${port}/search?q=free+porn`).catch(() => undefined);
    check('explicit search is blocked', (await until(() => tab.url() === blockedUrl('search'), 8000)) === true, tab.url());
    await tab.goto(`https://www.google.com:${port}/search?q=porn+addiction+recovery`);
    check('recovery search is allowed', tab.url().startsWith(`https://www.google.com:${port}/search`));
    await tab.goto(`https://www.pornhub.com:${port}/`).catch(() => undefined);
    check('known adult site is blocked', tab.url() === blockedUrl('site'), tab.url());
    await tab.goto(`https://freeporn-videos.test:${port}/`).catch(() => undefined);
    check('site with an explicit name is blocked', tab.url() === blockedUrl('site'), tab.url());
    check('blocked page is translated and shows a reason', (await tab.textContent('#reason')).length > 5);
    if (shots) await tab.screenshot({ path: path.join(shots, 'ext-blocked.png') });
    await tab.goto(`https://ordinary.test:${port}/hello`);
    check('ordinary site loads', (await tab.textContent('#url')).includes('ordinary.test'));

    // --- Popup: custom sites, waiting before loosening, language ------------------------------------------------
    await popup.reload();
    check('popup shows protection on', (await popup.textContent('#status')) === 'Protection is on');
    await popup.fill('#site-input', 'https://www.Mine.test/path');
    await popup.click('#site-form button');
    await until(() => popup.evaluate(() => document.querySelector('#sites li span')?.textContent === 'mine.test'));
    const customRule = await until(() => worker.evaluate(() => chrome.declarativeNetRequest.getDynamicRules().then((r) => r.some((x) => x.condition.requestDomains?.includes('mine.test')))));
    check('site added in the popup gets a network rule', customRule === true);
    await tab.goto(`https://mine.test:${port}/`).catch(() => undefined);
    check('site added in the popup is blocked at once', (await until(() => tab.url() === blockedUrl('custom'), 5000)) === true, tab.url());

    await popup.uncheck('#images');
    const pendingShown = await until(() => popup.isVisible('#pending'));
    const stillOn = await worker.evaluate(() => chrome.storage.local.get('effective').then((r) => r.effective.images));
    check('turning the image filter off waits', pendingShown && stillOn === true);
    check('popup still shows the filter on while waiting', await popup.isChecked('#images'));
    await popup.click('#pending-cancel');
    check('waiting change can be cancelled', (await until(() => popup.isHidden('#pending'))) === true);

    await popup.selectOption('#strictness', 'strict');
    const strict = await until(() => worker.evaluate(() => chrome.storage.local.get('effective').then((r) => r.effective.strictness === 'strict')));
    check('stricter setting applies at once', strict === true);

    // Loosen, then let the wait run out.
    await popup.uncheck('#images');
    await until(() => popup.isVisible('#pending'));
    // Wait for the background to finish scheduling the real wait, then move it to now.
    await until(() => worker.evaluate(() => chrome.alarms.get('apply-pending').then((a) => Boolean(a && a.scheduledTime > Date.now() + 30 * 60_000))));
    const dbg = await worker.evaluate(async () => {
      const { pending } = await chrome.storage.local.get('pending');
      if (!pending) return 'no pending';
      await chrome.storage.local.set({ pending: { ...pending, applyAt: Date.now() - 1 } });
      await chrome.alarms.create('apply-pending', { when: Date.now() + 50 });
      return JSON.stringify(pending);
    });
    if (process.env.E2E_CONSOLE) console.log('  pending:', dbg);
    const off = await until(() => worker.evaluate(() => chrome.storage.local.get('effective').then((r) => r.effective.images === false)), 70000, 500);
    check('loosening applies when the wait is over', off === true);
    await tab.goto(`https://site.test:${port}/page.html`);
    const offAttr = await until(() => tab.evaluate(() => document.documentElement.hasAttribute('data-sf-off')));
    check('pages show images again once the filter is off', offAttr === true);
    await popup.check('#images');
    await until(() => worker.evaluate(() => chrome.storage.local.get('effective').then((r) => r.effective.images)));
    await tab.reload();
    check('turning the filter back on is immediate', (await until(() => attr('#explicit'))) === 'hide');

    await popup.selectOption('#language', 'ar');
    const rtl = await until(() => popup.evaluate(() => document.documentElement.dir === 'rtl' && document.querySelector('#status').textContent.includes('الحماية')));
    check('popup switches to Arabic, right to left', rtl === true);
    if (shots) await popup.screenshot({ path: path.join(shots, 'ext-popup-ar.png'), fullPage: true });
    await tab.goto(`https://www.pornhub.com:${port}/`).catch(() => undefined);
    check('blocked page follows the language', (await tab.textContent('h1')) === 'هذه الصفحة محظورة');
    if (shots) await tab.screenshot({ path: path.join(shots, 'ext-blocked-ar.png') });
    await popup.selectOption('#language', 'en');
    if (shots) {
      await popup.waitForTimeout(300);
      await popup.screenshot({ path: path.join(shots, 'ext-popup-en.png'), fullPage: true });
    }

    const stats = await worker.evaluate(() => new Promise((r) => setTimeout(() => chrome.storage.local.get('stats').then((s) => r(s.stats)), 1800)));
    check('statistics are counted', stats.images > 0 && stats.pages > 0 && stats.searches > 0 && stats.checked > 0, JSON.stringify(stats));
    check('no page or extension errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  } finally {
    await context.close();
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
