import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDisableScript, buildEnableScript } from '../src/main/enforcement';
import { PROVIDERS } from '../src/main/providers';

const provider = PROVIDERS[0];

function shellSyntaxOk(body: string): void {
  const file = join(mkdtempSync(join(tmpdir(), 'sf-test-')), 'script.sh');
  writeFileSync(file, body);
  execFileSync('sh', ['-n', file]); // throws on a syntax error
}

describe('Windows scripts', () => {
  const enable = buildEnableScript('win32', provider).body;
  const disable = buildDisableScript('win32').body;

  it('sets the filter DNS, with an IPv4-only fallback', () => {
    for (const ip of [...provider.ipv4, ...provider.ipv6]) expect(enable).toContain(`'${ip}'`);
    expect(enable).toContain('-ServerAddresses ($v4 + $v6)');
    expect(enable).toContain('try { Set-DnsClientServerAddress -InterfaceIndex $adapter.ifIndex -ServerAddresses $v4 }');
    // Inside a catch block PowerShell's $_ is the error, not the adapter (this broke on a real Windows machine).
    expect(enable).not.toContain('$_.ifIndex');
    expect(disable).not.toContain('$_.ifIndex');
  });

  it('locks browser settings', () => {
    expect(enable).toContain(`Set-Policy 'HKLM:\\SOFTWARE\\Policies\\Google\\Chrome' 'DnsOverHttpsMode' 'off' 'String'`);
    expect(enable).toContain(`Set-Policy 'HKLM:\\SOFTWARE\\Policies\\Microsoft\\Edge' 'InPrivateModeAvailability' 1 'DWord'`);
    expect(enable).toContain(`'HKLM:\\SOFTWARE\\Policies\\Mozilla\\Firefox\\DNSOverHTTPS' 'Enabled' 0 'DWord'`);
  });

  it('never recreates an existing registry key (which would wipe other policies)', () => {
    expect(enable).toContain('if (-not (Test-Path $Path)) { New-Item -Path $Path -Force | Out-Null }');
  });

  it('turning off resets DNS and removes only our values', () => {
    expect(disable).toContain('-ResetServerAddresses');
    expect(disable).toContain(`Remove-Policy 'HKLM:\\SOFTWARE\\Policies\\Google\\Chrome' 'DnsOverHttpsMode'`);
    expect(disable).not.toContain('Remove-Item ');
  });
});

describe('macOS scripts', () => {
  const enable = buildEnableScript('darwin', provider).body;
  const disable = buildDisableScript('darwin').body;

  it('is valid shell', () => { shellSyntaxOk(enable); shellSyntaxOk(disable); });

  it('sets DNS on every network service and locks browsers', () => {
    expect(enable).toContain(`networksetup -setdnsservers "$svc" '185.228.168.168' '185.228.169.168' '2a0d:2a00:1::' '2a0d:2a00:2::'`);
    expect(enable).toContain(`defaults write '/Library/Preferences/com.google.Chrome' 'DnsOverHttpsMode' -string 'off'`);
    expect(enable).toContain('DNSOverHTTPS -dict Enabled -bool false Locked -bool true');
    expect(disable).toContain('networksetup -setdnsservers "$svc" Empty');
  });
});

describe('Linux scripts', () => {
  const enable = buildEnableScript('linux', provider).body;
  const disable = buildDisableScript('linux').body;

  it('is valid shell', () => { shellSyntaxOk(enable); shellSyntaxOk(disable); });

  it('writes valid JSON browser policies', () => {
    const match = enable.match(/printf '%s\\n' '(\{"DnsOverHttpsMode".*?\})' > '\/etc\/opt\/chrome/);
    expect(match).not.toBeNull();
    expect(JSON.parse(match![1])).toMatchObject({ DnsOverHttpsMode: 'off', IncognitoModeAvailability: 1 });
  });

  it('never overwrites an existing Firefox policies file', () => {
    expect(enable).toContain(`if [ ! -e '/etc/firefox/policies/policies.json' ]`);
    expect(disable).toContain(`grep -qF '"_steadfast":true'`);
  });
});
