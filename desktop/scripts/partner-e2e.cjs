// The desktop app's partner features against the real partner server (../server), end to end:
// connect, invite, a partner joins with their own key, trust, events, a signed approval that the
// app checks itself, a forged one it refuses, and going quiet.
// Usage: (cd ../server && npm run build) && npm run build && node scripts/partner-e2e.cjs
const { spawn } = require('node:child_process');
const { generateKeyPairSync, sign } = require('node:crypto');
const { mkdtempSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { SteadfastService } = require('../dist/main/service.js');
const { SettingsStore } = require('../dist/main/store.js');

const PORT = 8898;
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = false;
function check(label, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed = true;
}

async function http(method, path, token, body) {
  const r = await fetch(base + path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json();
  if (!r.ok) throw new Error(`${method} ${path}: ${json.message}`);
  return json;
}

function newKeys() {
  const pair = generateKeyPairSync('ed25519');
  return { publicKey: pair.publicKey.export({ format: 'jwk' }).x, privateKey: pair.privateKey };
}
const signText = (key, text) => sign(null, Buffer.from(text), key).toString('base64url');

(async () => {
  const serverDir = resolve(__dirname, '../../server');
  const server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'dist/server.js'], {
    cwd: serverDir,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: mkdtempSync(join(tmpdir(), 'sf-int-srv-')), PUBLIC_URL: base },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  for (let i = 0; i < 50; i++) { try { await fetch(`${base}/healthz`); break; } catch { await sleep(100); } }

  try {
    const ran = [];
    const store = new SettingsStore(join(mkdtempSync(join(tmpdir(), 'sf-int-app-')), 'settings.json'));
    const app = new SteadfastService(store, 'linux', async (s) => { ran.push(s); }, () => new Date(), async () => 'HOSTS\tpresent\nPOLICY\tpresent', { version: '0.1.0' });

    await app.enableProtection('cleanbrowsing-family');
    app.setLock({ mode: 'partner', newPartnerCode: 'partner-code-1' });
    const connected = await app.cloudConnect(base, 'Laptop');
    check('the app connects to the partner server', connected.ok, connected.ok ? '' : connected.error);
    await app.cloudInvite();
    const invite = app.getState().cloud.invite;
    check('it makes an invite code and link', /^[0-9A-Z]{5}-[0-9A-Z]{5}$/.test(invite.display) && invite.link.startsWith(`${base}/#join=`));

    // The partner joins from their phone, with a key only they hold.
    const omar = newKeys();
    const code = invite.link.split('#join=')[1];
    const joined = await http('POST', '/v1/partners/join', null, {
      code: invite.display, name: 'Omar', publicKey: omar.publicKey, proof: signText(omar.privateKey, `steadfast-join/1\n${code}`), lang: 'en',
    });
    const partnerToken = joined.token;
    await app.cloudSync();
    let cloud = app.getState().cloud;
    check('the new partner shows up, not yet trusted', cloud.pending.length === 1 && cloud.trusted.length === 0 && !cloud.invite);
    const myCode = (await http('GET', '/v1/partner', partnerToken)).partner.fingerprint;
    check('both sides show the same safety code', cloud.pending[0].fingerprint === myCode, myCode);
    check('trusting needs the partner lock', (await app.cloudTrust(cloud.pending[0].id)).code === 'code-required');
    check('trusted with the code', (await app.cloudTrust(cloud.pending[0].id, 'partner-code-1')).ok);

    // Something happens on the computer.
    await app.setBlockedSites(['example.com']);
    await app.setBlockedSites([], 'partner-code-1');
    await app.cloudSync();
    const kinds = (await http('GET', '/v1/partner/alerts', partnerToken)).alerts.map((a) => a.kind);
    check('the partner sees what happened', kinds.includes('sites-removed') && kinds.includes('paired'), kinds.join(','));
    const overview = await http('GET', '/v1/partner', partnerToken);
    check('and the live status', overview.devices[0].protectedNow === true && overview.devices[0].status.lockMode === 'partner');

    // Asking for approval from afar.
    await app.cloudRequestApproval('disable', 'Installing a driver');
    const pending = (await http('GET', '/v1/partner', partnerToken)).devices[0].requests[0];
    check('the partner sees the request and the reason', pending.action === 'disable' && pending.reason === 'Installing a driver');
    const expiresAt = new Date(Date.now() + 3600_000).toISOString();
    const deviceId = overview.devices[0].id;
    await http('POST', `/v1/partner/requests/${pending.id}/approve`, partnerToken, {
      expiresAt, signature: signText(omar.privateKey, ['steadfast-approval/1', deviceId, pending.id, 'disable', expiresAt].join('\n')),
    });
    await app.cloudSync();
    check('the app checks the signature and holds the approval', app.getState().cloud.approval?.partnerName === 'Omar');
    check('turning off works without the code, once', (await app.disableProtection()).ok);
    await app.enableProtection('cleanbrowsing-family');
    check('the next time the code is needed again', (await app.disableProtection()).code === 'code-required');

    // A stranger who joins can't approve anything until trusted.
    await app.cloudInvite();
    const eve = newKeys();
    const code2 = app.getState().cloud.invite.link.split('#join=')[1];
    const eveJoin = await http('POST', '/v1/partners/join', null, {
      code: code2, name: 'Eve', publicKey: eve.publicKey, proof: signText(eve.privateKey, `steadfast-join/1\n${code2}`),
    });
    await app.cloudSync();
    await app.cloudRequestApproval('disable', '');
    const req2 = (await http('GET', '/v1/partner', eveJoin.token)).devices[0].requests[0];
    const exp2 = new Date(Date.now() + 3600_000).toISOString();
    await http('POST', `/v1/partner/requests/${req2.id}/approve`, eveJoin.token, {
      expiresAt: exp2, signature: signText(eve.privateKey, ['steadfast-approval/1', deviceId, req2.id, 'disable', exp2].join('\n')),
    });
    await app.cloudSync();
    check('an approval from an untrusted partner is refused by the app', app.getState().cloud.request?.status === 'rejected-untrusted' && !app.getState().cloud.approval);
    check('so protection stays on', (await app.disableProtection()).ok === false && app.getState().protection.enabled);

    const turnedOff = await app.disableProtection('partner-code-1');
    await app.cloudSync();
    const latest = (await http('GET', '/v1/partner/alerts', partnerToken)).alerts.map((a) => a.kind);
    check('turning off is reported', turnedOff.ok && latest.includes('protection-off'));
    check('nothing was sent twice by mistake', app.getState().cloud.queued === 0);
  } catch (error) {
    console.error(error);
    failed = true;
  } finally {
    server.kill();
  }
  if (failed) process.exit(1);
  console.log('All partner checks passed.');
})();
