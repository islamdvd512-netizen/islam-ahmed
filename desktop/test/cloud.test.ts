import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { approvalMessage, checkApproval, fingerprint, normalizeServer, verifyApproval } from '../src/main/cloud';
import type { Script } from '../src/main/enforcement';
import { SteadfastService } from '../src/main/service';
import { SettingsStore } from '../src/main/store';


function keys() {
  const pair = generateKeyPairSync('ed25519');
  return { publicKey: String(pair.publicKey.export({ format: 'jwk' }).x), privateKey: pair.privateKey };
}

function signApproval(privateKey: KeyObject, deviceId: string, requestId: string, action: string, expiresAt: string) {
  return sign(null, Buffer.from(approvalMessage(deviceId, requestId, action, expiresAt)), privateKey).toString('base64url');
}

/** Just enough of the partner server, in memory, to drive the app. */
class FakeServer {
  devices = new Map<string, { token: string }>();
  partners: { id: string; name: string; publicKey: string; since: string }[] = [];
  heartbeats: Record<string, unknown>[] = [];
  events: { kind: string; params?: Record<string, unknown> }[] = [];
  requests = new Map<string, { id: string; action: string; status: string; createdAt: string; approval?: { partnerId: string; expiresAt: string; signature: string } }>();
  down = false;
  deviceId = 'dev_1';

  fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    if (this.down) throw new TypeError('fetch failed');
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
    const path = url.pathname;
    if (method === 'POST' && path === '/v1/devices') {
      this.devices.set(this.deviceId, { token: 'tok' });
      return json(201, { deviceId: this.deviceId, token: 'tok' });
    }
    if ((init?.headers as Record<string, string>)?.Authorization !== 'Bearer tok') return json(401, { error: 'unauthorized', message: 'Sign in again.' });
    if (method === 'POST' && path === '/v1/device/heartbeat') { this.heartbeats.push(body); return json(200, {}); }
    if (method === 'POST' && path === '/v1/device/events') { this.events.push(...body.events); return json(200, { accepted: body.events.length }); }
    if (method === 'POST' && path === '/v1/device/invites') return json(201, { code: 'ABCDEFGHJK', display: 'ABCDE-FGHJK', link: 'https://p.example/#join=ABCDEFGHJK', expiresAt: new Date(Date.now() + 86_400_000).toISOString() });
    if (method === 'GET' && path === '/v1/device/partners') return json(200, { partners: this.partners.map((p) => ({ ...p, fingerprint: 'IGNORED' })) });
    if (method === 'DELETE' && path.startsWith('/v1/device/partners/')) { this.partners = this.partners.filter((p) => p.id !== path.split('/').pop()); return json(200, { ok: true }); }
    if (method === 'DELETE' && path === '/v1/device') { this.devices.clear(); return json(200, { ok: true }); }
    if (method === 'POST' && path === '/v1/device/requests') {
      const r = { id: `req_${this.requests.size + 1}`, action: body.action, status: 'pending', createdAt: new Date().toISOString() };
      this.requests.set(r.id, r);
      return json(201, r);
    }
    const m = /^\/v1\/device\/requests\/([^/]+)(\/cancel)?$/.exec(path);
    if (m) {
      const r = this.requests.get(m[1]!);
      if (!r) return json(404, { error: 'not-found', message: 'No such request.' });
      if (m[2]) r.status = 'cancelled';
      return json(200, r);
    }
    return json(404, { error: 'not-found', message: 'Not found.' });
  };

  approve(requestId: string, partnerId: string, privateKey: KeyObject, minutes = 60, signedAction?: string) {
    const r = this.requests.get(requestId)!;
    const expiresAt = new Date(Date.now() + minutes * 60_000).toISOString();
    r.status = 'approved';
    r.approval = { partnerId, expiresAt, signature: signApproval(privateKey, this.deviceId, requestId, signedAction ?? r.action, expiresAt) };
  }
}

describe('helpers', () => {
  it('accepts only https servers, or http on this computer', () => {
    expect(normalizeServer('https://partners.example.com/')).toBe('https://partners.example.com');
    expect(normalizeServer(' https://example.com/steadfast/ ')).toBe('https://example.com/steadfast');
    expect(normalizeServer('http://localhost:8787')).toBe('http://localhost:8787');
    expect(normalizeServer('http://partners.example.com')).toBeNull();
    expect(normalizeServer('https://user:pw@example.com')).toBeNull();
    expect(normalizeServer('https://example.com/?x=1')).toBeNull();
    expect(normalizeServer('not a url')).toBeNull();
  });

  it('fingerprints match the server and the partner app (same test vector)', () => {
    // Raw key of 32 zero bytes; the server test suite checks the same value.
    expect(fingerprint('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).toBe('CSM7 NBFR CAYQ');
    const k = keys();
    expect(fingerprint(k.publicKey)).toBe(fingerprint(k.publicKey));
  });

  it('checks approvals: trusted partner, this device, this request and action, not expired, not too long', () => {
    const now = new Date();
    const omar = keys();
    const trusted = [{ id: 'par_1', name: 'Omar', publicKey: omar.publicKey, fingerprint: '', since: '' }];
    const cloud = { deviceId: 'dev_1', trusted };
    const make = (overrides: { partnerId?: string; minutes?: number; key?: KeyObject; device?: string; action?: string } = {}) => {
      const expiresAt = new Date(now.getTime() + (overrides.minutes ?? 60) * 60_000).toISOString();
      return {
        id: 'req_1', action: 'disable' as const, status: 'approved' as const, createdAt: now.toISOString(),
        approval: { partnerId: overrides.partnerId ?? 'par_1', expiresAt, signature: signApproval(overrides.key ?? omar.privateKey, overrides.device ?? 'dev_1', 'req_1', overrides.action ?? 'disable', expiresAt) },
      };
    };
    expect(checkApproval(cloud, make(), now)).toMatchObject({ partner: { name: 'Omar' } });
    expect(checkApproval(cloud, make({ partnerId: 'par_2' }), now)).toEqual({ reason: 'untrusted' });
    expect(checkApproval(cloud, make({ key: keys().privateKey }), now)).toEqual({ reason: 'bad-signature' });
    expect(checkApproval(cloud, make({ device: 'dev_2' }), now)).toEqual({ reason: 'bad-signature' });
    expect(checkApproval(cloud, make({ action: 'remove-service' }), now)).toEqual({ reason: 'bad-signature' });
    expect(checkApproval(cloud, make({ minutes: -1 }), now)).toEqual({ reason: 'expired' });
    expect(checkApproval(cloud, make({ minutes: 48 * 60 }), now)).toEqual({ reason: 'bad-signature' });
    expect(checkApproval(cloud, { ...make(), status: 'pending' as never }, now)).toEqual({ reason: 'not-approved' });
    expect(verifyApproval('short', 'x', 'y')).toBe(false);
  });
});

describe('the app with a partner server', () => {
  let server: FakeServer;
  let ran: Script[];
  let service: SteadfastService;
  let kicks: number;
  const omar = keys();

  beforeEach(() => {
    server = new FakeServer();
    ran = [];
    kicks = 0;
    const dir = mkdtempSync(join(tmpdir(), 'sf-cloud-'));
    service = new SteadfastService(new SettingsStore(join(dir, 's.json')), 'linux', async (s) => { ran.push(s); }, () => new Date(),
      async () => 'HOSTS\tpresent\nPOLICY\tpresent', { fetch: server.fetch, version: '1.2.3', onCloudEvent: () => { kicks++; } });
  });

  async function connectWithPartner() {
    expect((await service.cloudConnect('https://p.example', 'Laptop')).ok).toBe(true);
    server.partners.push({ id: 'par_1', name: 'Omar', publicKey: omar.publicKey, since: new Date().toISOString() });
    await service.cloudSync();
  }

  it('stays silent until connected', async () => {
    await service.enableProtection('cleanbrowsing-family');
    expect(service.getState().cloud).toBeUndefined();
    expect(kicks).toBe(0);
  });

  it('reports what partners should know, and keeps it while offline', async () => {
    expect((await service.cloudConnect('https://p.example', 'Laptop')).ok).toBe(true);
    expect(server.heartbeats[0]).toMatchObject({ protection: false, lockMode: 'none', service: false, version: '1.2.3' });
    expect(server.heartbeats[0]).not.toHaveProperty('streakDays');

    server.down = true;
    await service.enableProtection('cleanbrowsing-family');
    await service.setBlockedSites(['reddit.com']);
    await service.setBlockedSites([]);
    service.setLock({ mode: 'delay', delayHours: 24 });
    service.setLock({ mode: 'none' }); // loosening, allowed in delay mode only with permission
    const failed = await service.cloudSync();
    expect(failed.ok).toBe(false);
    expect(service.getState().cloud).toMatchObject({ lastError: 'network', queued: 2 });
    expect(kicks).toBeGreaterThan(0);

    server.down = false;
    service.cloudShareStreak(true);
    expect((await service.cloudSync()).ok).toBe(true);
    expect(server.events.map((e) => e.kind)).toEqual(['protection-on', 'sites-removed']);
    expect(server.events[1]!.params).toEqual({ count: 1 });
    expect(service.getState().cloud).toMatchObject({ queued: 0 });
    expect(service.getState().cloud?.lastError).toBeUndefined();
    expect(server.heartbeats.at(-1)).toMatchObject({ protection: true, lockMode: 'delay', streakDays: 0 });
  });

  it('reports a VPN once when it appears, with its name', async () => {
    let probe = 'HOSTS\tpresent\nPOLICY\tpresent';
    const dir = mkdtempSync(join(tmpdir(), 'sf-cloud-'));
    service = new SteadfastService(new SettingsStore(join(dir, 's.json')), 'linux', async () => {}, () => new Date(), async () => probe, { fetch: server.fetch });
    await service.cloudConnect('https://p.example', 'Laptop');
    await service.enableProtection('cleanbrowsing-family');
    probe += '\nVPN\tWireGuard';
    await service.checkHealth();
    await service.checkHealth();
    await service.cloudSync();
    expect(server.events.map((e) => [e.kind, e.params?.name])).toEqual([['protection-on', undefined], ['vpn', 'WireGuard']]);
    expect(server.heartbeats.at(-1)).toMatchObject({ problems: ['vpn'] });
  });

  it('a new partner is not trusted until the lock allows it', async () => {
    await service.enableProtection('cleanbrowsing-family');
    service.setLock({ mode: 'partner', newPartnerCode: 'secret-123' });
    await connectWithPartner();
    const state = service.getState().cloud!;
    expect(state.trusted).toEqual([]);
    expect(state.pending).toMatchObject([{ id: 'par_1', name: 'Omar', fingerprint: fingerprint(omar.publicKey) }]);
    // The fingerprint is worked out here, not taken from the server.
    expect(state.pending[0]!.fingerprint).not.toBe('IGNORED');

    expect((await service.cloudTrust('par_1')).code).toBe('code-required');
    expect((await service.cloudTrust('par_1', 'wrong')).code).toBe('wrong-code');
    expect((await service.cloudTrust('par_1', 'secret-123')).ok).toBe(true);
    expect(service.getState().cloud!.trusted.map((p) => p.name)).toEqual(['Omar']);
  });

  it('a signed approval opens the lock once, for that action only', async () => {
    await service.enableProtection('cleanbrowsing-family');
    service.setLock({ mode: 'partner', newPartnerCode: 'secret-123' });
    await connectWithPartner();
    await service.cloudTrust('par_1', 'secret-123');

    expect((await service.cloudRequestApproval('disable', 'Driver update')).ok).toBe(true);
    expect(service.getState().cloud!.request).toMatchObject({ action: 'disable', status: 'pending' });
    server.approve('req_1', 'par_1', omar.privateKey);
    await service.cloudSync();
    const approval = service.getState().cloud!.approval;
    expect(approval).toMatchObject({ action: 'disable', partnerName: 'Omar' });
    expect(service.getState().cloud!.request).toBeUndefined();

    // Not for something else:
    expect((await service.authorizeRemoval()).ok).toBe(false);
    expect((await service.setBlockedSites([])).ok).toBe(true); // nothing removed: no permission needed
    // For turning off: yes, without the code, once.
    expect((await service.disableProtection()).ok).toBe(true);
    expect(service.getState().cloud!.approval).toBeUndefined();
    await service.enableProtection('cleanbrowsing-family');
    expect((await service.disableProtection()).code).toBe('code-required');
    await service.cloudSync();
    expect(server.events.map((e) => e.kind)).toContain('protection-off');
  });

  it('ignores approvals it cannot verify: forged, from untrusted partners, or for another action', async () => {
    await service.enableProtection('cleanbrowsing-family');
    service.setLock({ mode: 'partner', newPartnerCode: 'secret-123' });
    await connectWithPartner();
    await service.cloudTrust('par_1', 'secret-123');

    // The server makes up a partner of its own and "approves".
    const mallory = keys();
    server.partners.push({ id: 'par_x', name: 'Mallory', publicKey: mallory.publicKey, since: new Date().toISOString() });
    await service.cloudRequestApproval('disable', '');
    server.approve('req_1', 'par_x', mallory.privateKey);
    await service.cloudSync();
    expect(service.getState().cloud!.request?.status).toBe('rejected-untrusted');
    expect(service.getState().cloud!.approval).toBeUndefined();
    expect((await service.disableProtection()).ok).toBe(false);

    // A signature by the trusted partner, but for a different action.
    await service.cloudCancelRequest();
    await service.cloudRequestApproval('disable', '');
    server.approve('req_2', 'par_1', omar.privateKey, 60, 'remove-sites');
    await service.cloudSync();
    expect(service.getState().cloud!.request?.status).toBe('rejected-bad-signature');

    // The server swaps Omar's key: he is no longer trusted.
    await service.cloudCancelRequest();
    server.partners[0]!.publicKey = mallory.publicKey;
    await service.cloudSync();
    expect(service.getState().cloud!.trusted).toEqual([]);
    expect(service.getState().cloud!.pending.map((p) => p.name).sort()).toEqual(['Mallory', 'Omar']);
  });

  it('removing a trusted partner or disconnecting needs the lock', async () => {
    await service.enableProtection('cleanbrowsing-family');
    service.setLock({ mode: 'partner', newPartnerCode: 'secret-123' });
    await connectWithPartner();
    await service.cloudTrust('par_1', 'secret-123');
    expect((await service.cloudRemovePartner('par_1')).code).toBe('code-required');
    expect((await service.cloudDisconnect()).code).toBe('code-required');
    expect((await service.cloudDisconnect('secret-123')).ok).toBe(true);
    expect(service.getState().cloud).toBeUndefined();
    expect(server.devices.size).toBe(0);
  });

  it('cannot ask for approval without a trusted partner', async () => {
    await service.cloudConnect('https://p.example', 'Laptop');
    expect((await service.cloudRequestApproval('disable', '')).ok).toBe(false);
    expect((await service.cloudRequestApproval('format-disk', '')).ok).toBe(false);
    expect((await service.cloudConnect('https://p.example', 'Again')).ok).toBe(false);
    expect((await service.cloudConnect('http://evil.example', 'X')).ok).toBe(false);
  });

  it('an invite shows until a partner joins', async () => {
    await service.cloudConnect('https://p.example', 'Laptop');
    await service.cloudInvite();
    expect(service.getState().cloud!.invite).toMatchObject({ display: 'ABCDE-FGHJK' });
    server.partners.push({ id: 'par_1', name: 'Omar', publicKey: omar.publicKey, since: new Date().toISOString() });
    await service.cloudSync();
    expect(service.getState().cloud!.invite).toBeUndefined();
  });

  it('the sync scheduler runs one sync at a time and coalesces requests', async () => {
    let calls = 0;
    let release!: () => void;
    const target = { cloudSync: () => { calls++; return new Promise<void>((r) => { release = r; }); } };
    const { CloudSyncer } = await import('../src/main/cloud-sync');
    const syncer = new CloudSyncer(() => target, () => {}, 1e9, 1);
    const first = syncer.now();
    void syncer.now();
    void syncer.now();
    expect(calls).toBe(1);
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toBe(2); // exactly one more for everything asked meanwhile
    release();
    await first;
    syncer.stop();
  });
});
