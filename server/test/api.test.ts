import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEVICE_EVENTS, SERVER_EVENTS, ACTIONS } from '../src/alerts.js';
import { createApp, RateLimiter } from '../src/app.js';
import { openDb } from '../src/db.js';
import { Hub } from '../src/hub.js';
import { PushNotifier } from '../src/push.js';
import { Clock, FakeNotifier, newPartner, ON, signApproval } from './helpers.js';

const publicDir = join(import.meta.dirname, '..', 'public');

let server: Server;
let base: string;
const clock = new Clock();
const notifier = new FakeNotifier();
const db = openDb(':memory:');
const hub = new Hub(db, clock.now, notifier);

async function call(method: string, path: string, options: { token?: string; body?: unknown; raw?: string; type?: string } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(options.body !== undefined || options.raw !== undefined ? { 'Content-Type': options.type ?? 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.raw ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
  });
  const text = await response.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: response.status, json, headers: response.headers };
}

beforeAll(async () => {
  const handle = createApp(hub, { publicUrl: 'https://partners.example', vapidPublicKey: 'BKEY', trustProxy: false, staticDir: publicDir, now: clock.now });
  server = createServer((req, res) => void handle(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('partner web app files', () => {
  it('serves the page with a strict content policy', async () => {
    const page = await call('GET', '/');
    expect(page.status).toBe(200);
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(page.headers.get('x-content-type-options')).toBe('nosniff');
    expect(page.headers.get('referrer-policy')).toBe('no-referrer');
    for (const file of ['/app.js', '/i18n.js', '/sw.js', '/styles.css', '/manifest.webmanifest', '/icon.svg']) {
      expect((await call('GET', file)).status, file).toBe(200);
    }
    expect((await call('GET', '/../package.json')).status).toBe(404);
    expect((await call('GET', '/nope.js')).status).toBe(404);
  });

  it('has no inline scripts or styles (the policy would block them)', () => {
    const html = readFileSync(join(publicDir, 'index.html'), 'utf8');
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).not.toMatch(/\sstyle=/);
    expect(html).not.toMatch(/\son[a-z]+=/);
  });

  it('has every text in English and Arabic, for every alert and action', () => {
    const sandbox: { self: any } = { self: {} };
    runInNewContext(readFileSync(join(publicDir, 'i18n.js'), 'utf8'), sandbox);
    const { dict, alertText } = sandbox.self.SteadfastI18n;
    expect(Object.keys(dict.ar).sort()).toEqual(Object.keys(dict.en).sort());
    for (const key of Object.keys(dict.en)) {
      const params = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
      expect(params(dict.ar[key]), key).toBe(params(dict.en[key]));
    }
    for (const kind of [...DEVICE_EVENTS, ...SERVER_EVENTS]) expect(dict.en[`alert.${kind}`], kind).toBeTruthy();
    for (const action of ACTIONS) expect(dict.en[`action.${action}`], action).toBeTruthy();
    const text = alertText('ar', { kind: 'request', deviceName: 'Laptop', params: { action: 'disable' } });
    expect(text).toBe('Laptop يطلب موافقتك على: إيقاف الحماية');
    expect(alertText('en', { kind: 'offline', deviceName: 'PC', params: { hours: 24 } })).toBe('PC has not checked in for 24 hours');
  });
});

describe('API', () => {
  it('runs the whole partner flow over HTTP', async () => {
    const reg = await call('POST', '/v1/devices', { body: { name: 'Laptop', platform: 'win32', lang: 'en' } });
    expect(reg.status).toBe(201);
    const deviceToken = reg.json.token as string;
    const deviceId = reg.json.deviceId as string;

    expect((await call('POST', '/v1/device/heartbeat', { token: deviceToken, body: ON })).status).toBe(200);

    const invite = await call('POST', '/v1/device/invites', { token: deviceToken });
    expect(invite.status).toBe(201);
    expect(invite.json.display).toMatch(/^[0-9A-Z]{5}-[0-9A-Z]{5}$/);
    // The code rides in the #fragment, which browsers never send to servers or put in logs.
    expect(invite.json.link).toBe(`https://partners.example/#join=${invite.json.code}`);

    const { input, keys } = newPartner(invite.json.display.toLowerCase(), 'Omar', { lang: 'ar' });
    const joined = await call('POST', '/v1/partners/join', { body: input });
    expect(joined.status).toBe(201);
    expect(joined.json.device).toEqual({ id: deviceId, name: 'Laptop' });
    const partnerToken = joined.json.token as string;

    const partners = await call('GET', '/v1/device/partners', { token: deviceToken });
    expect(partners.json.partners[0]).toMatchObject({ name: 'Omar', publicKey: keys.publicKey });

    await call('POST', '/v1/device/events', { token: deviceToken, body: { events: [{ kind: 'vpn', params: { name: 'WireGuard' } }] } });
    const overview = await call('GET', '/v1/partner', { token: partnerToken });
    expect(overview.json.devices[0]).toMatchObject({ name: 'Laptop', protectedNow: true, status: { lockMode: 'partner' } });
    const alerts = await call('GET', '/v1/partner/alerts', { token: partnerToken });
    expect(alerts.json.alerts.map((a: { kind: string }) => a.kind)).toEqual(['vpn', 'paired']);

    const request = await call('POST', '/v1/device/requests', { token: deviceToken, body: { action: 'disable', reason: 'Driver update' } });
    expect(request.status).toBe(201);
    const expiresAt = new Date(clock.ms + 3_600_000).toISOString();
    const signature = signApproval(keys.privateKey, deviceId, request.json.id, 'disable', expiresAt);
    const approved = await call('POST', `/v1/partner/requests/${request.json.id}/approve`, { token: partnerToken, body: { expiresAt, signature } });
    expect(approved.status).toBe(200);
    const polled = await call('GET', `/v1/device/requests/${request.json.id}`, { token: deviceToken });
    expect(polled.json).toMatchObject({ status: 'approved', approval: { expiresAt, signature } });

    expect((await call('PATCH', `/v1/partner/devices/${deviceId}`, { token: partnerToken, body: { offlineHours: 6 } })).status).toBe(200);
    expect((await call('PATCH', `/v1/partner/devices/${deviceId}`, { token: partnerToken, body: { offlineHours: 1 } })).status).toBe(400);
  });

  it('keeps devices and partners apart', async () => {
    const device = (await call('POST', '/v1/devices', { body: { platform: 'linux' } })).json.token;
    const other = (await call('POST', '/v1/devices', { body: { platform: 'linux' } })).json.token;
    const code = (await call('POST', '/v1/device/invites', { token: device })).json.code;
    const partner = (await call('POST', '/v1/partners/join', { body: newPartner(code, 'P').input })).json.token;
    expect((await call('GET', '/v1/partner', { token: device })).status).toBe(401);
    expect((await call('GET', '/v1/device', { token: partner })).status).toBe(401);
    expect((await call('GET', '/v1/device', { token: 'x'.repeat(43) })).status).toBe(401);
    expect((await call('GET', '/v1/device')).status).toBe(401);
    const otherId = (await call('GET', '/v1/device', { token: other })).json.id;
    expect((await call('DELETE', `/v1/partner/devices/${otherId}`, { token: partner })).status).toBe(404);
  });

  it('rejects bad input cleanly', async () => {
    expect((await call('POST', '/v1/devices', { raw: '{"platform":', type: 'application/json' })).status).toBe(400);
    expect((await call('POST', '/v1/devices', { raw: 'platform=win32', type: 'application/x-www-form-urlencoded' })).status).toBe(415);
    expect((await call('POST', '/v1/devices', { raw: JSON.stringify({ platform: 'win32', pad: 'x'.repeat(20000) }) })).status).toBe(413);
    expect((await call('POST', '/v1/devices', { body: { platform: 'amiga' } })).status).toBe(400);
    expect((await call('PUT', '/v1/devices', { body: {} })).status).toBe(405);
    expect((await call('GET', '/v1/nothing')).status).toBe(404);
    const err = await call('POST', '/v1/partners/join', { body: { code: 'short' } });
    expect(err.json).toEqual({ error: 'bad-code', message: 'That invite code is not valid.' });
    expect(err.headers.get('cache-control')).toBe('no-store');
  });

  it('slows down invite-code guessing', async () => {
    let status = 0;
    for (let i = 0; i < 12; i++) status = (await call('POST', '/v1/partners/join', { body: { code: 'ZZZZZ-ZZZZZ', name: 'G' } })).status;
    expect(status).toBe(429);
  });

  it('validates push subscriptions', async () => {
    const device = (await call('POST', '/v1/devices', { body: { platform: 'darwin' } })).json.token;
    const code = (await call('POST', '/v1/device/invites', { token: device })).json.code;
    clock.advance(16); // past the join rate-limit window from the previous test
    const partner = (await call('POST', '/v1/partners/join', { body: newPartner(code, 'P').input })).json.token;
    const good = { endpoint: 'https://push.example/abc', keys: { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) } };
    expect((await call('POST', '/v1/partner/push', { token: partner, body: { subscription: good } })).status).toBe(201);
    const bad = [{ ...good, endpoint: 'http://push.example/abc' }, { ...good, keys: { p256dh: 'short', auth: 'A'.repeat(22) } }, null];
    for (const subscription of bad) expect((await call('POST', '/v1/partner/push', { token: partner, body: { subscription } })).status).toBe(400);
    expect((await call('GET', '/v1/push/key')).json).toEqual({ publicKey: 'BKEY' });
  });
});

describe('push delivery', () => {
  it('sends each partner the alert in their language and forgets dead subscriptions', async () => {
    const pushDb = openDb(':memory:');
    const sent: { endpoint: string; payload: any; urgency?: string }[] = [];
    const pushHub = new Hub(pushDb, clock.now);
    const notifierUnderTest = new PushNotifier(pushDb, { publicKey: 'p', privateKey: 'k' }, 'mailto:x@example.com', async (sub, payload, options) => {
      sent.push({ endpoint: sub.endpoint, payload: JSON.parse(payload), urgency: options.urgency });
      if (sub.endpoint.endsWith('gone')) throw Object.assign(new Error('Gone'), { statusCode: 410 });
    });
    const device = pushHub.deviceByToken(pushHub.registerDevice({ name: 'PC', platform: 'win32' }).token)!;
    const joined = pushHub.join(newPartner(pushHub.createInvite(device).code, 'Omar', { lang: 'ar' }).input, null);
    const keys = { p256dh: 'B'.repeat(87), auth: 'A'.repeat(22) };
    pushHub.addPushSubscription(joined.partner, { endpoint: 'https://push.example/live', keys });
    pushHub.addPushSubscription(joined.partner, { endpoint: 'https://push.example/gone', keys });

    pushHub.setNotifier(notifierUnderTest);
    pushHub.report(device, [{ kind: 'protection-off' }]);
    await new Promise((r) => setTimeout(r, 20));
    expect(sent.map((s) => s.endpoint).sort()).toEqual(['https://push.example/gone', 'https://push.example/live']);
    expect(sent[0]!.payload).toMatchObject({ lang: 'ar', alert: { kind: 'protection-off', deviceName: 'PC', severity: 'urgent' } });
    expect(sent[0]!.urgency).toBe('high');
    const left = pushDb.prepare('SELECT endpoint FROM push_subscriptions').all().map((r) => r.endpoint);
    expect(left).toEqual(['https://push.example/live']);
  });
});

describe('rate limiter', () => {
  it('counts per key within a window', () => {
    const c = new Clock();
    const limiter = new RateLimiter(c.now);
    expect([1, 2, 3].map(() => limiter.take('a', 2, 60_000))).toEqual([true, true, false]);
    expect(limiter.take('b', 2, 60_000)).toBe(true);
    c.advance(1);
    expect(limiter.take('a', 2, 60_000)).toBe(true);
  });
});

void notifier;
