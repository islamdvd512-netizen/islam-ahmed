import { describe, expect, it } from 'vitest';
import { cleanStatus, HubError } from '../src/hub.js';
import { fingerprint, formatInviteCode, isPublicKey, normalizeInviteCode, verifySignature, approvalMessage } from '../src/ids.js';
import { newPartner, ON, partnerKeys, setup, signApproval } from './helpers.js';

function paired() {
  const ctx = setup();
  const { deviceId, token } = ctx.hub.registerDevice({ name: 'Laptop', platform: 'win32', lang: 'en' });
  const device = ctx.hub.deviceByToken(token)!;
  const invite = ctx.hub.createInvite(device);
  const { input, keys } = newPartner(invite.code, 'Omar', { lang: 'ar' });
  const joined = ctx.hub.join(input, null);
  const partner = ctx.hub.partnerByToken(joined.token!)!;
  ctx.notifier.clear();
  return { ...ctx, deviceId, deviceToken: token, device, partner, keys, partnerToken: joined.token! };
}

describe('ids', () => {
  it('invite codes forgive how people type them', () => {
    expect(normalizeInviteCode('abcde-fghjk')).toBe('ABCDEFGHJK');
    expect(normalizeInviteCode(' o1l2i 3456 7 ')).toBe('0112134567');
    expect(normalizeInviteCode('ABCDEFGHJ')).toBeNull();
    expect(normalizeInviteCode('ABCDEFGHJU')).toBeNull();
    expect(formatInviteCode('ABCDEFGHJK')).toBe('ABCDE-FGHJK');
  });

  it('checks Ed25519 keys and signatures', () => {
    const keys = partnerKeys();
    expect(isPublicKey(keys.publicKey)).toBe(true);
    expect(isPublicKey('x'.repeat(42))).toBe(false);
    expect(isPublicKey(42)).toBe(false);
    const message = approvalMessage('dev_1', 'req_1', 'disable', '2026-03-01T13:00:00.000Z');
    const signature = signApproval(keys.privateKey, 'dev_1', 'req_1', 'disable', '2026-03-01T13:00:00.000Z');
    expect(verifySignature(keys.publicKey, message, signature)).toBe(true);
    expect(verifySignature(keys.publicKey, message.replace('disable', 'remove-service'), signature)).toBe(false);
    expect(verifySignature(partnerKeys().publicKey, message, signature)).toBe(false);
    expect(verifySignature(keys.publicKey, message, 'nope')).toBe(false);
  });

  it('fingerprints match the desktop app (same fixed value in its tests)', () => {
    expect(fingerprint('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).toBe('CSM7 NBFR CAYQ');
  });

  it('fingerprints are stable, short and differ per key', () => {
    const keys = partnerKeys();
    expect(fingerprint(keys.publicKey)).toMatch(/^[0-9A-Z]{4} [0-9A-Z]{4} [0-9A-Z]{4}$/);
    expect(fingerprint(keys.publicKey)).toBe(fingerprint(keys.publicKey));
    expect(fingerprint(keys.publicKey)).not.toBe(fingerprint(partnerKeys().publicKey));
  });
});

describe('pairing', () => {
  it('a partner joins with a one-time code and both sides see each other', () => {
    const { hub, device, partner, keys } = paired();
    const partners = hub.devicePartners(device);
    expect(partners).toHaveLength(1);
    expect(partners[0]).toMatchObject({ id: partner.id, name: 'Omar', publicKey: keys.publicKey, fingerprint: fingerprint(keys.publicKey) });
    const view = hub.overview(partner);
    expect(view.devices.map((d) => d.name)).toEqual(['Laptop']);
    expect(view.partner.fingerprint).toBe(fingerprint(keys.publicKey));
    expect(hub.alerts(partner).map((a) => a.kind)).toEqual(['paired']);
  });

  it('codes work once and expire after a day', () => {
    const { hub, clock, device } = paired();
    const invite = hub.createInvite(device);
    hub.join(newPartner(invite.code, 'Second').input, null);
    expect(() => hub.join(newPartner(invite.code, 'Third').input, null)).toThrow(HubError);
    const late = hub.createInvite(device);
    clock.advance(24 * 60 + 1);
    expect(() => hub.join(newPartner(late.code, 'Late').input, null)).toThrow(/expired/);
  });

  it('new partners must bring a valid signing key', () => {
    const { hub, device } = paired();
    const invite = hub.createInvite(device);
    expect(() => hub.join({ code: invite.code, name: 'NoKey' }, null)).toThrow(/signing key/);
    expect(() => hub.join({ code: invite.code, name: 'BadKey', publicKey: 'A'.repeat(43), proof: 'B'.repeat(86) }, null)).toThrow(/signing key/);
    // A key copied from someone else is useless without its private half.
    const { input: real } = newPartner(invite.code, 'Real');
    const { input: copier } = newPartner(invite.code, 'Copier');
    expect(() => hub.join({ ...copier, publicKey: real.publicKey }, null)).toThrow(/signing key/);
    // The proof is for this code only.
    const { input: other } = newPartner(hub.createInvite(device).code, 'Other');
    expect(() => hub.join({ ...other, code: invite.code }, null)).toThrow(/signing key/);
    expect(hub.join(real, null).partner.name).toBe('Real');
  });

  it('an existing partner can add a second device, and caps are kept', () => {
    const { hub, partner } = paired();
    const second = hub.registerDevice({ name: 'Desktop', platform: 'linux' });
    const d2 = hub.deviceByToken(second.token)!;
    const result = hub.join({ code: hub.createInvite(d2).code }, partner);
    expect(result.token).toBeUndefined();
    expect(hub.overview(partner).devices.map((d) => d.name)).toEqual(['Laptop', 'Desktop']);

    for (let i = 0; i < 4; i++) hub.join(newPartner(hub.createInvite(d2).code, `P${i}`).input, null);
    expect(() => hub.createInvite(d2)).toThrow(/at most 5 partners/);
  });

  it('removing a partner tells every partner, including the removed one', () => {
    const { hub, notifier, device, partner } = paired();
    const other = hub.join(newPartner(hub.createInvite(device).code, 'Sara').input, null);
    notifier.clear();
    hub.removePartner(device, partner.id);
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]!.partnerIds).toEqual([partner.id, other.partner.id].sort());
    expect(notifier.sent[0]!.message.alert).toMatchObject({ kind: 'partner-left', params: { name: 'Omar' } });
    expect(hub.overview(partner).devices).toEqual([]);
  });

  it('partners only see alerts from after they joined', () => {
    const { hub, device } = paired();
    hub.report(device, [{ kind: 'vpn' }]);
    const late = hub.join(newPartner(hub.createInvite(device).code, 'Late').input, null);
    expect(hub.alerts(late.partner).map((a) => a.kind)).toEqual(['paired']);
  });
});

describe('reports and alerts', () => {
  it('pushes warnings and urgent alerts, not routine ones, and never twice in 10 minutes', () => {
    const { hub, notifier, device, partner, clock } = paired();
    hub.report(device, [{ kind: 'protection-on' }, { kind: 'vpn', params: { name: 'ProtonVPN' } }, { kind: 'vpn', params: { name: 'ProtonVPN' } }]);
    expect(notifier.kinds()).toEqual(['vpn']);
    expect(notifier.sent[0]!.partnerIds).toEqual([partner.id]);
    expect(notifier.sent[0]!.message.alert.params).toEqual({ name: 'ProtonVPN' });
    clock.advance(11);
    hub.report(device, [{ kind: 'vpn', params: { name: 'ProtonVPN' } }]);
    expect(notifier.kinds()).toEqual(['vpn', 'vpn']);
    expect(hub.alerts(partner).filter((a) => a.kind === 'vpn')).toHaveLength(3);
  });

  it('ignores unknown events and strips unknown or oversized fields', () => {
    const { hub, device, partner } = paired();
    const { accepted } = hub.report(device, [
      { kind: 'browsing-history', params: { url: 'x' } },
      { kind: 'proxy', params: { name: 'a'.repeat(500), url: 'http://secret', count: -1 } },
      'nonsense',
    ]);
    expect(accepted).toBe(1);
    const proxy = hub.alerts(partner).find((a) => a.kind === 'proxy')!;
    expect(proxy.params).toEqual({ name: 'a'.repeat(80) });
    expect(() => hub.report(device, new Array(51).fill({ kind: 'vpn' }))).toThrow(HubError);
  });

  it('keeps the time a queued event happened, unless the clock is wrong', () => {
    const { hub, device, partner, clock } = paired();
    const twoHoursAgo = new Date(clock.ms - 2 * 3_600_000).toISOString();
    const nextYear = new Date(clock.ms + 365 * 24 * 3_600_000).toISOString();
    hub.report(device, [{ kind: 'protection-off', at: twoHoursAgo }, { kind: 'dns', at: nextYear }]);
    const list = hub.alerts(partner);
    expect(list.find((a) => a.kind === 'protection-off')!.at).toBe(twoHoursAgo);
    expect(list.find((a) => a.kind === 'dns')!.at).toBe(new Date(clock.ms).toISOString());
  });

  it('heartbeats keep only known status fields', () => {
    expect(cleanStatus({ protection: true, lockMode: 'delay', service: 1, problems: ['vpn', 'vpn', 'history'], version: '1.2.3; rm -rf', streakDays: 12, extra: 'x' })).toEqual({
      protection: true,
      lockMode: 'delay',
      service: false,
      problems: ['vpn'],
      version: '1.2.3rm-rf',
      streakDays: 12,
    });
    expect(() => cleanStatus(null)).toThrow(HubError);
  });

  it('shows the partner whether the device is protected right now', () => {
    const { hub, device, partner } = paired();
    hub.heartbeat(device, ON);
    expect(hub.overview(partner).devices[0]).toMatchObject({ online: true, protectedNow: true });
    hub.heartbeat(device, { ...ON, problems: ['proxy'] });
    expect(hub.overview(partner).devices[0]).toMatchObject({ protectedNow: false });
  });
});

describe('offline detection', () => {
  it('tells each partner after their own wait, once, and again when it is back', () => {
    const { hub, notifier, device, deviceToken, partner, deviceId, clock } = paired();
    const other = hub.join(newPartner(hub.createInvite(device).code, 'Sara').input, null);
    hub.setOfflineHours(partner, deviceId, 4);
    hub.heartbeat(device, ON);
    notifier.clear();

    clock.advance(3 * 60);
    expect(hub.sweep()).toBe(0);
    clock.advance(61);
    expect(hub.sweep()).toBe(1);
    expect(notifier.sent).toHaveLength(1);
    expect(notifier.sent[0]!.partnerIds).toEqual([partner.id]);
    expect(notifier.sent[0]!.message.alert).toMatchObject({ kind: 'offline', params: { hours: 4 } });
    expect(hub.sweep()).toBe(0); // not again
    expect(hub.overview(partner).devices[0]).toMatchObject({ offline: true, protectedNow: false });

    clock.advance(20 * 60); // 24 h: the other partner's default
    expect(hub.sweep()).toBe(1);
    expect(notifier.sent[1]!.partnerIds).toEqual([other.partner.id]);
    expect(hub.alerts(partner).filter((a) => a.kind === 'offline')).toHaveLength(1);

    notifier.clear();
    hub.heartbeat(hub.deviceByToken(hub.registerDevice({ platform: 'linux' }).token)!, ON); // unrelated device
    hub.heartbeat(hub.deviceByToken(deviceToken)!, ON); // a fresh row, as the API reads it per request
    expect(notifier.kinds()).toEqual(['online']);
    expect(notifier.sent[0]!.partnerIds).toEqual([partner.id, other.partner.id].sort());
    expect(hub.overview(partner).devices[0]).toMatchObject({ offline: false, protectedNow: true });
  });

  it('offline wait must be between 2 hours and a week', () => {
    const { hub, partner, deviceId } = paired();
    expect(() => hub.setOfflineHours(partner, deviceId, 1)).toThrow(HubError);
    expect(() => hub.setOfflineHours(partner, deviceId, 169)).toThrow(HubError);
    expect(() => hub.setOfflineHours(partner, 'dev_other', 24)).toThrow(/No such device/);
  });
});

describe('remote approval', () => {
  it('a signed approval goes back to the device, which can check it itself', () => {
    const { hub, notifier, device, partner, keys, deviceId, clock } = paired();
    const request = hub.createRequest(device, { action: 'disable', reason: 'Updating drivers' });
    expect(notifier.sent[0]!.message.alert).toMatchObject({ kind: 'request', params: { action: 'disable', requestId: request.id, reason: 'Updating drivers' } });
    expect(hub.createRequest(device, { action: 'disable' }).id).toBe(request.id); // one open request per action
    expect(hub.overview(partner).devices[0]!.requests.map((r) => r.id)).toEqual([request.id]);

    const expiresAt = new Date(clock.ms + 3_600_000).toISOString();
    const signature = signApproval(keys.privateKey, deviceId, request.id, 'disable', expiresAt);
    const approved = hub.approve(partner, request.id, { expiresAt, signature });
    expect(approved.status).toBe('approved');

    const seen = hub.getRequest(device, request.id);
    expect(seen.approval).toEqual({ partnerId: partner.id, expiresAt, signature });
    // What the desktop app does with the key it saved at pairing:
    expect(verifySignature(keys.publicKey, approvalMessage(deviceId, request.id, 'disable', expiresAt), seen.approval!.signature)).toBe(true);
    expect(() => hub.approve(partner, request.id, { expiresAt, signature })).toThrow(/already answered/);
  });

  it('refuses signatures for another action, device or key, and over-long approvals', () => {
    const { hub, device, partner, keys, deviceId, clock } = paired();
    const request = hub.createRequest(device, { action: 'disable' });
    const expiresAt = new Date(clock.ms + 3_600_000).toISOString();
    const bad = [
      signApproval(keys.privateKey, deviceId, request.id, 'remove-service', expiresAt),
      signApproval(keys.privateKey, 'dev_other', request.id, 'disable', expiresAt),
      signApproval(partnerKeys().privateKey, deviceId, request.id, 'disable', expiresAt),
    ];
    for (const signature of bad) expect(() => hub.approve(partner, request.id, { expiresAt, signature })).toThrow(/signature/);
    const tooLong = new Date(clock.ms + 25 * 3_600_000).toISOString();
    expect(() => hub.approve(partner, request.id, { expiresAt: tooLong, signature: signApproval(keys.privateKey, deviceId, request.id, 'disable', tooLong) })).toThrow(/within a day/);
    expect(hub.getRequest(device, request.id).status).toBe('pending');
  });

  it('only that device’s partners can answer, and requests expire', () => {
    const { hub, device, clock } = paired();
    const elsewhere = hub.deviceByToken(hub.registerDevice({ platform: 'darwin' }).token)!;
    const stranger = hub.join(newPartner(hub.createInvite(elsewhere).code, 'X').input, null).partner;
    const request = hub.createRequest(device, { action: 'loosen-lock' });
    expect(() => hub.deny(stranger, request.id)).toThrow(/No such device/);
    clock.advance(24 * 60 + 1);
    expect(hub.getRequest(device, request.id).status).toBe('expired');
  });

  it('needs a partner to ask, and a known action', () => {
    const { hub } = setup();
    const lonely = hub.deviceByToken(hub.registerDevice({ platform: 'win32' }).token)!;
    expect(() => hub.createRequest(lonely, { action: 'disable' })).toThrow(/no partner/);
    const { hub: h2, device } = paired();
    expect(() => h2.createRequest(device, { action: 'format-disk' })).toThrow(/Unknown action/);
  });

  it('deny and cancel', () => {
    const { hub, device, partner } = paired();
    const a = hub.createRequest(device, { action: 'disable' });
    expect(hub.deny(partner, a.id).status).toBe('denied');
    const b = hub.createRequest(device, { action: 'disable' });
    expect(b.id).not.toBe(a.id);
    expect(hub.cancelRequest(device, b.id).status).toBe('cancelled');
  });
});

describe('accounts', () => {
  it('deleting a device tells its partners first', () => {
    const { hub, notifier, device, partner } = paired();
    hub.deleteDevice(device);
    expect(notifier.kinds()).toEqual(['device-removed']);
    expect(notifier.sent[0]!.partnerIds).toEqual([partner.id]);
    expect(hub.overview(partner).devices).toEqual([]);
  });

  it('deleting a partner account leaves every device', () => {
    const { hub, device, partner, partnerToken } = paired();
    hub.deletePartner(partner);
    expect(hub.partnerByToken(partnerToken)).toBeNull();
    expect(hub.devicePartners(device)).toEqual([]);
  });

  it('tokens are stored only as hashes', () => {
    const { db, partnerToken } = paired();
    const dump = JSON.stringify(db.prepare('SELECT * FROM partners').all()) + JSON.stringify(db.prepare('SELECT * FROM devices').all());
    expect(dump).not.toContain(partnerToken);
  });
});
