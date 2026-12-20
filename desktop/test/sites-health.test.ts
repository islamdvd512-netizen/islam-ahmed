import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDisableScript, buildEnableScript } from '../src/main/enforcement';
import { HOSTS_BEGIN, HOSTS_END } from '../src/main/enforcement/hosts';
import { evaluate } from '../src/main/health';
import { PROVIDERS } from '../src/main/providers';
import { hostsNames, normalizeDomain } from '../src/main/sites';

const provider = PROVIDERS[0];

describe('normalizeDomain', () => {
  it('cleans what people type', () => {
    expect(normalizeDomain('https://www.Reddit.com/r/all?x=1')).toBe('reddit.com');
    expect(normalizeDomain(' old.reddit.com. ')).toBe('old.reddit.com');
    expect(normalizeDomain('example.com:8080')).toBe('example.com');
  });

  it('rejects anything that is not a domain (nothing unsafe reaches a script)', () => {
    for (const bad of ['', 'localhost', 'a b.com', "x.com'; rm -rf /", '$(reboot).com', '1.2.3', 'ex_ample.com']) {
      expect(normalizeDomain(bad)).toBeUndefined();
    }
  });

  it('adds www. only to top-level domains', () => {
    expect(hostsNames(['reddit.com', 'old.reddit.com'])).toEqual(['reddit.com', 'www.reddit.com', 'old.reddit.com']);
  });
});

describe('hosts block in the shell scripts', () => {
  /** Runs the hosts part of a script against a temporary file instead of /etc/hosts. */
  function runAgainst(script: string, hostsFile: string): void {
    const start = script.indexOf('HOSTS_TMP=$(mktemp)');
    const end = script.indexOf('rm -f "$HOSTS_TMP"') + 'rm -f "$HOSTS_TMP"'.length;
    // Quoted, with forward slashes, so a Windows temp path also works in Git's sh on CI.
    const target = `'${hostsFile.replace(/\\/g, '/')}'`;
    const part = script.slice(start, end).split('/etc/hosts').join(target);
    execFileSync('sh', ['-c', part]);
  }

  for (const platform of ['darwin', 'linux'] as const) {
    it(`${platform}: adds, replaces and removes only its own block`, () => {
      const file = join(mkdtempSync(join(tmpdir(), 'sf-hosts-')), 'hosts');
      const original = '127.0.0.1 localhost\n10.0.0.5 my-nas # keep me\n';
      writeFileSync(file, original);

      runAgainst(buildEnableScript(platform, provider, ['reddit.com']).body, file);
      let text = readFileSync(file, 'utf8');
      expect(text.startsWith(original)).toBe(true);
      expect(text).toContain(`${HOSTS_BEGIN}\n`);
      expect(text).toContain('0.0.0.0 www.reddit.com\n');
      expect(text).toContain('0.0.0.0 dns.google\n');
      expect(text).not.toContain('family');

      runAgainst(buildEnableScript(platform, provider, ['x.com']).body, file); // applied twice: one block only
      text = readFileSync(file, 'utf8');
      expect(text.split(HOSTS_BEGIN)).toHaveLength(2);
      expect(text).not.toContain('reddit');
      expect(text).toContain('0.0.0.0 x.com\n');
      expect(text.trimEnd().endsWith(HOSTS_END)).toBe(true);

      runAgainst(buildDisableScript(platform).body, file);
      expect(readFileSync(file, 'utf8')).toBe(original);
    });
  }

  it('windows: same markers and entries', () => {
    const body = buildEnableScript('win32', provider, ['reddit.com']).body;
    expect(body).toContain(`if ($line -eq '${HOSTS_BEGIN}') { $skip = $true; continue }`);
    expect(body).toContain(`'0.0.0.0 www.reddit.com'`);
    expect(buildDisableScript('win32').body).not.toContain('0.0.0.0');
  });
});

describe('watchdog evaluation', () => {
  const ok = [
    'DNS\tWi-Fi\t185.228.168.168,185.228.169.168,2a0d:2a00:1::,2a0d:2a00:2::',
    'DNS\tEthernet\t185.228.168.168,185.228.169.168,fec0:0:0:ffff::1%1',
    'HOSTS\tpresent',
    'POLICY\tpresent',
  ].join('\r\n');

  it('finds nothing wrong when all is in place', () => {
    expect(evaluate(ok, provider)).toEqual([]);
  });

  it('reports changed DNS, VPNs, proxies, and removed blocks', () => {
    const output = [
      'DNS\tWi-Fi\t8.8.8.8,185.228.168.168',
      'DNS\tThunderbolt Bridge\tdhcp',
      'VPN\tWireGuard Tunnel', 'VPN\tWireGuard Tunnel',
      'PROXY\t127.0.0.1:8080',
      'HOSTS\tmissing',
      'POLICY\tmissing',
    ].join('\n');
    const problems = evaluate(output, provider);
    expect(problems.map((p) => p.kind)).toEqual(['dns', 'dns', 'vpn', 'proxy', 'hosts', 'policy']);
    expect(problems[0]).toMatchObject({ key: 'health.dnsOther', params: { name: 'Wi-Fi', servers: '8.8.8.8' } });
    expect(problems[1]).toMatchObject({ key: 'health.dnsNotFiltered', params: { name: 'Thunderbolt Bridge' } });
    expect(problems.find((p) => p.kind === 'vpn')?.fixable).toBe(false);
    expect(problems.find((p) => p.kind === 'hosts')?.fixable).toBe(true);
  });

  it('reports Linux global DNS that is missing', () => {
    expect(evaluate('DNS\tGlobal\t', provider)).toHaveLength(1);
  });
});
