import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { backendFor, handlersFor } from '../src/main/daemon/handlers';
import { buildInstallScript, buildRemoveScript } from '../src/main/daemon/install';
import { daemonPaths, type Endpoint } from '../src/main/daemon/paths';
import { DaemonClient, serve } from '../src/main/daemon/protocol';
import type { Script } from '../src/main/enforcement';
import { SteadfastService } from '../src/main/service';
import { SettingsStore } from '../src/main/store';

function shellOk(body: string): void {
  const file = join(mkdtempSync(join(tmpdir(), 'sf-inst-')), 's.sh');
  writeFileSync(file, body);
  execFileSync('sh', ['-n', file]);
}

describe('daemon paths', () => {
  it('uses protected system folders', () => {
    expect(daemonPaths('win32', { ProgramData: 'C:\\ProgramData' })).toMatchObject({
      settingsFile: 'C:\\ProgramData\\Steadfast\\settings.json', endpoint: { host: '127.0.0.1', port: 47621 },
    });
    expect(daemonPaths('darwin')).toMatchObject({ dataDir: '/Library/Application Support/Steadfast', endpoint: { path: '/var/run/steadfast.sock' } });
    expect(daemonPaths('linux')).toMatchObject({ dataDir: '/var/lib/steadfast', endpoint: { path: '/run/steadfast.sock' } });
  });

  it('can be pointed elsewhere for development', () => {
    expect(daemonPaths('linux', { STEADFAST_DATA_DIR: '/tmp/x', STEADFAST_ENDPOINT: '/tmp/x/s.sock' }).endpoint).toEqual({ path: '/tmp/x/s.sock' });
    expect(daemonPaths('win32', { STEADFAST_ENDPOINT: '50000' }).endpoint).toEqual({ host: '127.0.0.1', port: 50000 });
  });
});

describe('install scripts', () => {
  const tricky = { exe: "/Apps/My App's 100%/$HOME & Co/Steadfast", script: '/Apps/x/daemon.js', migrateFrom: "/tmp/it's/settings.json" };

  it('macOS: valid shell, quoted paths, escaped plist', () => {
    const body = buildInstallScript('darwin', tricky).body;
    shellOk(body);
    shellOk(buildRemoveScript('darwin').body);
    expect(body).toContain("cp '/tmp/it'\\''s/settings.json'");
    expect(body).toContain("<string>/Apps/My App's 100%/$HOME &amp; Co/Steadfast</string>");
    expect(body).toContain("<<'STEADFAST_PLIST'"); // quoted heredoc: nothing in the plist is expanded
    expect(body).toContain('<key>KeepAlive</key><true/>');
    expect(body).toContain('launchctl bootstrap system');
  });

  it('Linux: valid shell, systemd-escaped paths, restarts', () => {
    const body = buildInstallScript('linux', tricky).body;
    shellOk(body);
    shellOk(buildRemoveScript('linux').body);
    expect(body).toContain('ExecStart="/Apps/My App\'s 100%%/$$HOME & Co/Steadfast" "/Apps/x/daemon.js"');
    expect(body).toContain('Restart=always');
    expect(body).toContain('Environment=ELECTRON_RUN_AS_NODE=1');
  });

  it('Windows: SYSTEM task, locked-down folder, escaped launcher', () => {
    const body = buildInstallScript('win32', { exe: 'C:\\Program Files\\Steadfast\\Steadfast.exe', script: 'C:\\Program Files\\Steadfast\\resources\\app.asar.unpacked\\dist\\main\\daemon\\daemon.js', migrateFrom: "C:\\Users\\o'neil\\settings.json" }).body;
    expect(body).toContain("icacls $dir /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F'");
    expect(body).toContain("Copy-Item -LiteralPath 'C:\\Users\\o''neil\\settings.json'");
    expect(body).toContain(`'"C:\\Program Files\\Steadfast\\Steadfast.exe" "C:\\Program Files\\Steadfast\\resources`);
    expect(body).toContain("New-ScheduledTaskPrincipal -UserId 'SYSTEM'");
    expect(body).toContain('-RestartCount 999');
    expect(() => buildInstallScript('win32', { exe: 'C:\\a"b.exe', script: 'x' })).toThrow();
    const remove = buildRemoveScript('win32').body;
    expect(remove.indexOf('Remove-Item')).toBeLessThan(remove.indexOf('Unregister-ScheduledTask'));
  });

  it('migrates only when the service has no settings yet', () => {
    expect(buildInstallScript('linux', tricky).body).toContain("[ -e '/var/lib/steadfast/settings.json' ] ||");
    expect(buildInstallScript('linux', { exe: '/a', script: '/b' }).body).toContain(': nothing to migrate');
  });
});

describe('socket protocol with a real service', () => {
  let dir: string;
  let close: () => void;
  let client: DaemonClient;
  let endpoint: Endpoint;
  let removed: boolean;
  let ran: Script[];
  let now: Date;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'sf-sock-'));
    removed = false;
    ran = [];
    now = new Date('2026-01-01T10:00:00Z');
    const service = new SteadfastService(new SettingsStore(join(dir, 'settings.json'), now), 'linux',
      async (s) => { ran.push(s); }, () => now, async () => 'HOSTS\tpresent\nPOLICY\tpresent', { mode: 'service' });
    // Production uses a Unix socket, and loopback TCP on Windows (where a file path can't be a socket).
    const listenOn = process.platform === 'win32' ? { host: '127.0.0.1', port: 0 } : { path: join(dir, 'd.sock') };
    const server = await serve(handlersFor(backendFor(service, () => { removed = true; })), listenOn);
    close = () => server.close();
    const address = server.address();
    endpoint = typeof address === 'object' && address ? { host: '127.0.0.1', port: address.port } : listenOn;
    client = new DaemonClient(endpoint);
  });
  afterEach(() => close());

  it('answers the app, and enforces the lock inside the service', async () => {
    expect(await client.isRunning()).toBe(true);
    expect((await client.enableProtection('cleanbrowsing-family')).state.protection.enabled).toBe(true);
    expect(ran).toHaveLength(1);
    expect((await client.setLock({ mode: 'partner', newPartnerCode: 'partner-42' })).ok).toBe(true);
    expect(await client.disableProtection()).toMatchObject({ ok: false, code: 'code-required' });
    expect(await client.removeService('nope-nope')).toMatchObject({ ok: false, code: 'wrong-code' });
    expect(removed).toBe(false);

    const ok = await client.removeService('partner-42');
    expect(ok.ok).toBe(true);
    expect(ok.settings).toMatchObject({ protection: { enabled: true }, lock: { mode: 'partner' } });
    await new Promise((r) => setTimeout(r, 400));
    expect(removed).toBe(true);
    expect(ok.state.background.mode).toBe('service');
  });

  it('drops anything that is not a JSON request (for example HTTP from a web page)', async () => {
    const answer = await new Promise<string>((resolve) => {
      const socket = createConnection(endpoint);
      let data = '';
      socket.on('connect', () => socket.write('POST / HTTP/1.1\r\nHost: localhost\r\n\r\n{"method":"disableProtection"}\n'));
      socket.on('data', (d) => { data += d; });
      socket.on('close', () => resolve(data));
    });
    expect(answer).toBe('');
  });

  it('rejects unknown methods', async () => {
    await expect(client.call('nope' as never)).rejects.toThrow('Unknown method.');
  });

  it('reports a service that is not running', async () => {
    close();
    expect(await client.isRunning()).toBe(false);
    close = () => undefined;
  });
});

describe('service-only behaviour', () => {
  let now: Date;
  let ran: Script[];
  let probeOutput: string;
  let repaired: string[][];
  let service: SteadfastService;

  beforeEach(() => {
    now = new Date('2026-01-01T10:00:00Z');
    ran = [];
    repaired = [];
    probeOutput = 'DNS\tWi-Fi\t8.8.8.8\nHOSTS\tmissing\nPOLICY\tpresent';
    const file = join(mkdtempSync(join(tmpdir(), 'sf-heal-')), 'settings.json');
    service = new SteadfastService(new SettingsStore(file, now), 'win32', async (s) => { ran.push(s); }, () => now,
      async () => probeOutput, { mode: 'service', onRepair: (p) => repaired.push(p.map((x) => x.key)) });
  });

  it('repairs fixable problems by itself and counts them', async () => {
    expect(await service.selfHeal()).toBe(false); // protection is off: nothing to repair
    await service.enableProtection('cleanbrowsing-family');
    ran = [];
    expect(await service.selfHeal()).toBe(true);
    expect(ran).toHaveLength(1);
    expect(ran[0].body).toContain('185.228.168.168');
    expect(repaired[0]).toEqual(['health.dnsOther', 'health.hosts']);
    expect(service.getState().background).toMatchObject({ mode: 'service', repairs: 1, lastRepairAt: now.toISOString() });

    probeOutput = 'DNS\tWi-Fi\t185.228.168.168\nHOSTS\tpresent\nPOLICY\tpresent';
    expect(await service.selfHeal()).toBe(false);
  });

  it('does not "repair" what it cannot fix (a VPN)', async () => {
    await service.enableProtection('cleanbrowsing-family');
    probeOutput = 'DNS\tWi-Fi\t185.228.168.168\nVPN\tWireGuard\nHOSTS\tpresent\nPOLICY\tpresent';
    ran = [];
    expect(await service.selfHeal()).toBe(false);
    expect(ran).toHaveLength(0);
  });

  it('pauses partner codes after 5 wrong ones', async () => {
    await service.enableProtection('cleanbrowsing-family');
    service.setLock({ mode: 'partner', newPartnerCode: 'partner-42' });
    for (let i = 0; i < 4; i++) expect(await service.disableProtection('guess-' + i)).toMatchObject({ code: 'wrong-code' });
    expect(await service.disableProtection('guess-5')).toMatchObject({ code: 'wrong-code' });
    // Now even the right code waits.
    expect(await service.disableProtection('partner-42')).toMatchObject({ ok: false, code: 'too-many-attempts' });
    expect(service.authorizeRemoval('partner-42')).toMatchObject({ code: 'too-many-attempts' });
    now = new Date(now.getTime() + 16 * 60_000);
    expect((await service.disableProtection('partner-42')).ok).toBe(true);
  });

  it('a right code resets the count', async () => {
    await service.enableProtection('cleanbrowsing-family');
    service.setLock({ mode: 'partner', newPartnerCode: 'partner-42' });
    for (let i = 0; i < 4; i++) await service.setBlockedSites([], 'guess-' + i);
    service.setLock({ mode: 'partner', newPartnerCode: 'partner-43' }, 'partner-42'); // right code
    for (let i = 0; i < 4; i++) expect(await service.disableProtection('guess-' + i)).toMatchObject({ code: 'wrong-code' });
  });

  it('removal needs the lock only while protection is on, and uses up a waiting-time permission', async () => {
    expect(service.authorizeRemoval().ok).toBe(true);
    await service.enableProtection('cleanbrowsing-family');
    service.setLock({ mode: 'delay', delayHours: 2 });
    expect(service.authorizeRemoval()).toMatchObject({ ok: false, code: 'delay-required' });
    service.requestDisable();
    now = new Date(now.getTime() + 2 * 3_600_000);
    expect(service.authorizeRemoval().ok).toBe(true);
    expect(service.authorizeRemoval()).toMatchObject({ ok: false, code: 'delay-required' });
  });

  it('the in-app service cannot be "removed"', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'sf-loc-')), 'settings.json');
    const local = new SteadfastService(new SettingsStore(file, now), 'win32', async () => {});
    expect(local.authorizeRemoval()).toMatchObject({ ok: false });
    expect(local.getState().background.mode).toBe('local');
  });
});
