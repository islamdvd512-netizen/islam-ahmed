import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { buildProfile, escapeXml, profileFileName, randomPassword } from '../public/profile.js';

/** Parse with Python's plistlib, the same format Apple devices read. Returns null where Python isn't installed. */
function parsePlist(xml: string): Record<string, any> | null {
  try {
    const out = execFileSync(
      'python3',
      ['-I', '-c', 'import sys, json, plistlib; print(json.dumps(plistlib.loads(sys.stdin.buffer.read())))'],
      { input: xml },
    );
    return JSON.parse(out.toString());
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

function payloads(p: Record<string, any>): Record<string, any> {
  return Object.fromEntries((p.PayloadContent as any[]).map((x) => [x.PayloadType, x]));
}

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

describe('Apple lock profile', () => {
  it('iPhone: encrypted family DNS, removal password, explicit content off', () => {
    const xml = buildProfile({ kind: 'iphone', dns: 'cleanbrowsing-family', password: 'Secret <&> "pass"', label: 'Ali’s phone', uuid });
    const p = parsePlist(xml);
    if (!p) return;
    expect(p.PayloadType).toBe('Configuration');
    expect(p.PayloadDisplayName).toBe('Steadfast lock: Ali’s phone');
    expect(p.PayloadRemovalDisallowed).toBe(false);
    const by = payloads(p);
    expect(by['com.apple.dnsSettings.managed'].DNSSettings).toEqual({
      DNSProtocol: 'HTTPS',
      ServerURL: 'https://doh.cleanbrowsing.org/doh/family-filter/',
      ServerAddresses: ['185.228.168.168', '185.228.169.168', '2a0d:2a00:1::', '2a0d:2a00:2::'],
    });
    expect(by['com.apple.profileRemovalPassword'].RemovalPassword).toBe('Secret <&> "pass"');
    expect(by['com.apple.applicationaccess'].allowExplicitContent).toBe(false);
    expect(by['com.apple.applicationaccess'].allowEraseContentAndSettings).toBeUndefined();
    expect(by['com.apple.webcontent-filter']).toBeUndefined(); // supervised only; would stop the install
  });

  it('supervised: cannot be removed, adult website filter, no erasing, no VPN apps', () => {
    const p = parsePlist(buildProfile({ kind: 'supervised', dns: 'cloudflare-family', password: 'abcdefgh', uuid }));
    if (!p) return;
    expect(p.PayloadRemovalDisallowed).toBe(true);
    const by = payloads(p);
    expect(by['com.apple.dnsSettings.managed'].ProhibitDisablement).toBe(true);
    expect(by['com.apple.dnsSettings.managed'].DNSSettings.ServerURL).toBe('https://family.cloudflare-dns.com/dns-query');
    expect(by['com.apple.webcontent-filter']).toMatchObject({ FilterType: 'BuiltIn', AutoFilterEnabled: true });
    expect(by['com.apple.applicationaccess']).toMatchObject({
      allowExplicitContent: false,
      allowEraseContentAndSettings: false,
      allowVPNCreation: false,
      allowUIConfigurationProfileInstallation: false,
      allowAppRemoval: false,
    });
  });

  it('Mac: system scope, DNS that cannot be turned off, no iOS restrictions', () => {
    const p = parsePlist(buildProfile({ kind: 'mac', dns: 'cleanbrowsing-family', password: 'abcdefgh', uuid }));
    if (!p) return;
    expect(p.PayloadScope).toBe('System');
    const by = payloads(p);
    expect(by['com.apple.dnsSettings.managed'].ProhibitDisablement).toBe(true);
    expect(by['com.apple.applicationaccess']).toBeUndefined();
    expect(by['com.apple.profileRemovalPassword'].RemovalPassword).toBe('abcdefgh');
  });

  it('gives every payload a unique id and UUID', () => {
    const p = parsePlist(buildProfile({ kind: 'supervised', dns: 'cleanbrowsing-family', password: 'abcdefgh' }));
    if (!p) return;
    const all = [p, ...(p.PayloadContent as any[])];
    expect(new Set(all.map((x) => x.PayloadUUID)).size).toBe(all.length);
    expect(new Set(all.map((x) => x.PayloadIdentifier)).size).toBe(all.length);
    for (const x of all) expect(x.PayloadUUID).toMatch(/^[0-9A-F-]{36}$/);
  });

  it('refuses a short password and unknown values fall back safely', () => {
    expect(() => buildProfile({ kind: 'iphone', dns: 'cleanbrowsing-family', password: 'short' })).toThrow();
    const xml = buildProfile({ kind: 'nope' as 'iphone', dns: 'nope' as 'cloudflare-family', password: 'abcdefgh' });
    expect(xml).toContain('doh.cleanbrowsing.org');
    expect(profileFileName('mac')).toBe('steadfast-lock-mac.mobileconfig');
    expect(profileFileName('../x')).toBe('steadfast-lock-iphone.mobileconfig');
  });

  it('escapes text so a password or name cannot break the file', () => {
    expect(escapeXml('a<b>&"c\u0001')).toBe('a&lt;b&gt;&amp;&quot;c');
    const xml = buildProfile({ kind: 'iphone', dns: 'cleanbrowsing-family', password: '</string><true/>xx', label: '</dict>' });
    const p = parsePlist(xml);
    if (!p) return;
    expect(payloads(p)['com.apple.profileRemovalPassword'].RemovalPassword).toBe('</string><true/>xx');
  });

  it('makes readable random passwords', () => {
    const a = randomPassword();
    expect(a).toMatch(/^[A-HJ-NP-Za-km-np-z2-9]{14}$/);
    expect(randomPassword()).not.toBe(a);
    // Bytes past the last whole multiple of the alphabet are skipped, not folded in.
    expect(randomPassword(3, () => new Uint8Array([255, 254, 0, 1, 2, 3]))).toBe('ABC');
  });
});
