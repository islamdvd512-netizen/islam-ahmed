import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Script } from '../src/main/enforcement';
import { SteadfastService } from '../src/main/service';
import { SettingsStore } from '../src/main/store';

let now: Date;
let ran: Script[];
let failNext: boolean;
let service: SteadfastService;
let file: string;

function make() {
  return new SteadfastService(new SettingsStore(file, now), 'win32', async (s) => {
    if (failNext) { failNext = false; throw new Error('Permission was not given.'); }
    ran.push(s);
  }, () => now);
}

beforeEach(() => {
  now = new Date('2026-01-01T10:00:00Z');
  ran = [];
  failNext = false;
  file = join(mkdtempSync(join(tmpdir(), 'sf-svc-')), 'settings.json');
  service = make();
});

describe('SteadfastService', () => {
  it('turns protection on and off with no lock', async () => {
    expect((await service.enableProtection('cleanbrowsing-family')).state.protection.enabled).toBe(true);
    expect(ran[0].body).toContain('185.228.168.168');
    expect((await service.disableProtection()).state.protection.enabled).toBe(false);
    expect(ran[1].body).toContain('-ResetServerAddresses');
  });

  it('keeps state unchanged when the admin prompt is refused', async () => {
    failNext = true;
    const r = await service.enableProtection('cleanbrowsing-family');
    expect(r.ok).toBe(false);
    expect(r.state.protection.enabled).toBe(false);
  });

  it('rejects unknown filters without running anything', async () => {
    expect((await service.enableProtection('evil; rm -rf /')).ok).toBe(false);
    expect(ran).toHaveLength(0);
  });

  it('enforces the partner lock, also on loosening the lock', async () => {
    await service.enableProtection('cleanbrowsing-family');
    expect(service.setLock({ mode: 'partner', newPartnerCode: 'partner-42' }).ok).toBe(true);

    expect(await service.disableProtection()).toMatchObject({ ok: false, code: 'code-required' });
    expect(await service.disableProtection('guess-guess')).toMatchObject({ ok: false, code: 'wrong-code' });
    expect(service.setLock({ mode: 'none' })).toMatchObject({ ok: false, code: 'code-required' });
    expect(ran).toHaveLength(1);

    expect((await service.disableProtection('partner-42')).state.protection.enabled).toBe(false);
  });

  it('enforces the waiting time', async () => {
    await service.enableProtection('cleanbrowsing-family');
    service.setLock({ mode: 'delay', delayHours: 12 });
    expect(await service.disableProtection()).toMatchObject({ ok: false, code: 'delay-required' });
    service.requestDisable();
    now = new Date(now.getTime() + 11 * 3_600_000);
    expect(await service.disableProtection()).toMatchObject({ ok: false, code: 'delay-pending' });
    now = new Date(now.getTime() + 1 * 3_600_000);
    const r = await service.disableProtection();
    expect(r.ok).toBe(true);
    expect(r.state.lock.pendingUntil).toBeUndefined();
  });

  it('persists settings across restarts', async () => {
    await service.enableProtection('cloudflare-family');
    service.setReasons(['  My family ', '', 'My health']);
    now = new Date(now.getTime() + 5 * 86_400_000);
    const state = make().getState();
    expect(state.protection).toMatchObject({ enabled: true, providerId: 'cloudflare-family' });
    expect(state.reasons).toEqual(['My family', 'My health']);
    expect(state.streak.days).toBe(5);
  });
});

describe('block list and watchdog', () => {
  it('adds sites freely, applies them, and needs the lock to remove', async () => {
    await service.enableProtection('cleanbrowsing-family');
    service.setLock({ mode: 'partner', newPartnerCode: 'partner-42' });

    const added = await service.setBlockedSites(['https://www.reddit.com/r/x', 'x.com']);
    expect(added.state.blockedSites).toEqual(['reddit.com', 'x.com']);
    expect(ran.at(-1)!.body).toContain('0.0.0.0 www.reddit.com');

    expect(await service.setBlockedSites(['x.com'])).toMatchObject({ ok: false, code: 'code-required' });
    const removed = await service.setBlockedSites(['x.com'], 'partner-42');
    expect(removed.state.blockedSites).toEqual(['x.com']);
    expect(ran.at(-1)!.body).not.toContain('reddit');
  });

  it('rejects things that are not domains', async () => {
    const r = await service.setBlockedSites(['good.com', 'not a site']);
    expect(r).toMatchObject({ ok: false });
    expect(r.state.blockedSites).toEqual([]);
  });

  it('reports problems found by the probe, and only while protection is on', async () => {
    const probed = new SteadfastService(new SettingsStore(file, now), 'win32', async () => {}, () => now,
      async () => 'DNS\tWi-Fi\t8.8.8.8\nHOSTS\tpresent\nPOLICY\tpresent');
    expect((await probed.checkHealth()).state.health).toBeUndefined();
    const on = await probed.enableProtection('cleanbrowsing-family');
    expect(on.state.health?.problems).toHaveLength(1);
    expect((await probed.disableProtection()).state.health).toBeUndefined();
  });
});

describe('language', () => {
  it('starts in the system language and translates errors and watchdog messages', async () => {
    const arFile = join(mkdtempSync(join(tmpdir(), 'sf-ar-')), 'settings.json');
    const ar = new SteadfastService(new SettingsStore(arFile, now, 'ar'), 'win32', async () => {}, () => now,
      async () => 'DNS\tWi-Fi\t8.8.8.8\nHOSTS\tpresent\nPOLICY\tpresent');
    expect(ar.getState().language).toBe('ar');
    expect(ar.getState().reasons[0]).toMatch(/[\u0600-\u06FF]/);
    expect((await ar.enableProtection('nope')).ok).toBe(false);
    expect((await ar.enableProtection('nope') as { error: string }).error).toBe('فلتر غير معروف.');
    const on = await ar.enableProtection('cleanbrowsing-family');
    expect(on.state.health?.problems[0].message).toBe('الاتصال "Wi-Fi" يستخدم DNS مختلفًا (8.8.8.8).');

    const en = ar.setLanguage('en').state;
    expect(en.health?.problems[0].message).toBe('Wi-Fi uses a different DNS (8.8.8.8).');
  });

  it('switches default reasons, but keeps reasons the user wrote', () => {
    expect(service.setLanguage('ar').state.reasons[0]).toMatch(/[\u0600-\u06FF]/);
    service.setReasons(['My own reason']);
    expect(service.setLanguage('en').state.reasons).toEqual(['My own reason']);
  });

  it('rejects unknown languages and keeps the choice across restarts', () => {
    expect(service.setLanguage('xx').ok).toBe(false);
    service.setLanguage('ar');
    expect(make().getState().language).toBe('ar');
  });
});
