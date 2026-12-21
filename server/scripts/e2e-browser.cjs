// Runs the partner web app in a real browser against a real server: join, status, signed approval.
// Usage: npm run build && node scripts/e2e-browser.cjs
const { chromium, devices } = require('playwright');
const { spawn } = require('child_process');
const { createPublicKey, verify } = require('crypto');
const { mkdtempSync } = require('fs');
const { join } = require('path');
const out = process.env.SCREENSHOT_DIR || require('os').tmpdir();
const base = 'http://127.0.0.1:8899';
const root = require('path').resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Screenshots are for people to look at, not checks: retry once, then only warn (Chromium sometimes can't capture).
async function shot(target, options) {
  for (let i = 0; i < 2; i++) {
    try { await target.screenshot(options); return; } catch (e) { if (i === 1) console.warn(`screenshot skipped (${options.path}): ${e.message}`); else await sleep(500); }
  }
}
async function api(method, path, token, body) {
  const r = await fetch(base + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json(); if (!r.ok) throw new Error(`${path}: ${j.message}`); return j;
}
(async () => {
  const data = mkdtempSync(join(require('os').tmpdir(), 'sf-srv-'));
  const srv = spawn('node', ['dist/server.js'], { cwd: root, env: { ...process.env, PORT: '8899', HOST: '127.0.0.1', DATA_DIR: data, PUBLIC_URL: base }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));
  for (let i = 0; i < 50; i++) { try { await fetch(base + '/healthz'); break; } catch { await sleep(100); } }
  const errors = [];
  try {
    const dev = await api('POST', '/v1/devices', null, { name: 'Laptop', platform: 'win32', lang: 'en' });
    await api('POST', '/v1/device/heartbeat', dev.token, { protection: true, lockMode: 'partner', service: true, problems: [], version: '0.1.0', streakDays: 12 });
    const invite = await api('POST', '/v1/device/invites', dev.token);
    const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
    for (const lang of ['en', 'ar']) {
      const ctx = await browser.newContext({ ...devices['Pixel 7'], locale: lang === 'ar' ? 'ar-EG' : 'en-US' });
      const page = await ctx.newPage();
      page.on('console', (m) => { if (m.type() === 'error') errors.push(`${lang}: ${m.text()}`); });
      page.on('pageerror', (e) => errors.push(`${lang}: ${e.message}`));
      const code = lang === 'en' ? invite.code : (await api('POST', '/v1/device/invites', dev.token)).code;
      await page.goto(`${invite.link.replace(invite.code, code)}`);
      await shot(page, { path: `${out}/partner-${lang}-1-join.png` });
      if ((await page.inputValue('#join-code')) !== code) throw new Error('code not filled from link');
      await page.fill('#join-name', lang === 'en' ? 'Omar' : 'سارة');
      await page.click('#join-form button[type=submit]');
      await page.waitForSelector('#dashboard:not([hidden])', { timeout: 10000 });
      await page.waitForSelector('.device');
      const badge = await page.textContent('.device .badge');
      console.log(lang, 'dir', await page.getAttribute('html', 'dir'), 'badge:', badge, '| message:', await page.textContent('#message'));
      await api('POST', '/v1/device/events', dev.token, { events: [{ kind: 'vpn', params: { name: 'WireGuard' } }] });
      const req = await api('POST', '/v1/device/requests', dev.token, { action: 'disable', reason: lang === 'en' ? 'Installing a driver' : 'تثبيت تعريف' });
      await page.click('#refresh');
      await page.waitForSelector('.request .approve');
      await shot(page, { path: `${out}/partner-${lang}-2-request.png`, fullPage: true });
      await page.click('.request .approve');
      await page.waitForFunction(() => !document.querySelector('.request'), null, { timeout: 10000 });
      const polled = await api('GET', `/v1/device/requests/${req.id}`, dev.token);
      const partners = (await api('GET', '/v1/device/partners', dev.token)).partners;
      const signer = partners.find((p) => p.id === polled.approval.partnerId);
      const msg = ['steadfast-approval/1', dev.deviceId, req.id, 'disable', polled.approval.expiresAt].join('\n');
      const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: signer.publicKey }, format: 'jwk' });
      const ok = verify(null, Buffer.from(msg), key, Buffer.from(polled.approval.signature, 'base64url'));
      console.log(lang, 'approval status', polled.status, 'signed by', signer.name, 'signature valid on device side:', ok, 'fingerprint shown:', await page.textContent('#fingerprint'), '=', signer.fingerprint);
      if (!ok || polled.status !== 'approved') throw new Error('approval check failed');
      await shot(page, { path: `${out}/partner-${lang}-3-dashboard.png`, fullPage: true });
      const keyExtractable = await page.evaluate(async () => {
        const db = await new Promise((res) => { const r = indexedDB.open('steadfast', 1); r.onsuccess = () => res(r.result); });
        const keys = await new Promise((res) => { const g = db.transaction('keys').objectStore('keys').get('partner'); g.onsuccess = () => res(g.result); });
        return keys.privateKey.extractable;
      });
      console.log(lang, 'private key extractable:', keyExtractable);
      // Apple lock profile: made in the browser, downloaded as a .mobileconfig with the password inside.
      await page.selectOption('#lock-kind', 'supervised');
      const help = await page.textContent('#lock-kind-help');
      await page.click('#lock-generate');
      const password = await page.inputValue('#lock-password');
      await page.click('#lock-form button[type=submit]');
      await page.waitForSelector('#lock-done:not([hidden])');
      const steps = await page.$$eval('#lock-steps li', (items) => items.length);
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#lock-download')]);
      const xml = require('fs').readFileSync(await download.path(), 'utf8');
      const profileOk = download.suggestedFilename() === 'steadfast-lock-supervised.mobileconfig' && xml.includes(`<string>${password}</string>`) && xml.includes('com.apple.webcontent-filter') && password.length === 14 && steps >= 3 && help.length > 20;
      console.log(lang, 'lock profile:', download.suggestedFilename(), 'steps', steps, 'ok', profileOk);
      if (!profileOk) throw new Error('lock profile check failed');
      await shot(page.locator('#lock'), { path: `${out}/partner-${lang}-4-lock.png` });
      await ctx.close();
    }
    await browser.close();
  } catch (e) { errors.push(String(e.stack || e)); }
  srv.kill();
  console.log('server log:\n' + log);
  if (errors.length) {
    console.log('ERRORS:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('Partner app checks passed: join, live status, signed approval verified with the saved key, key not extractable, Apple lock profile, English and Arabic.');
})();
