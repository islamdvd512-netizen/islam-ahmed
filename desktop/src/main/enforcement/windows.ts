import type { DnsProvider } from '../providers';
import { HOSTS_BEGIN, HOSTS_END, hostsEntries } from './hosts';
import { CHROMIUM_BROWSERS, FIREFOX_POLICIES, type PolicyValue } from './policies';

const FIREFOX_KEY = 'HKLM:\\SOFTWARE\\Policies\\Mozilla\\Firefox';

export function psString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function psValue(value: PolicyValue): { value: string; type: 'String' | 'DWord' } {
  if (typeof value === 'string') return { value: psString(value), type: 'String' };
  if (typeof value === 'boolean') return { value: value ? '1' : '0', type: 'DWord' };
  return { value: String(value), type: 'DWord' };
}

const HEADER = `$ErrorActionPreference = 'Stop'
function Set-Policy([string]$Path, [string]$Name, $Value, [string]$Type) {
  if (-not (Test-Path $Path)) { New-Item -Path $Path -Force | Out-Null }
  New-ItemProperty -Path $Path -Name $Name -Value $Value -PropertyType $Type -Force | Out-Null
}
function Remove-Policy([string]$Path, [string]$Name) {
  if (Test-Path $Path) { Remove-ItemProperty -Path $Path -Name $Name -ErrorAction SilentlyContinue }
}
`;

function policyLines(remove: boolean): string[] {
  const lines: string[] = [];
  for (const browser of CHROMIUM_BROWSERS) {
    if (!browser.windowsKey) continue;
    for (const [name, raw] of Object.entries(browser.policies)) {
      if (remove) {
        lines.push(`Remove-Policy ${psString(browser.windowsKey)} ${psString(name)}`);
      } else {
        const { value, type } = psValue(raw);
        lines.push(`Set-Policy ${psString(browser.windowsKey)} ${psString(name)} ${value} '${type}'`);
      }
    }
  }
  const doh = `${FIREFOX_KEY}\\DNSOverHTTPS`;
  if (remove) {
    lines.push(`Remove-Policy ${psString(doh)} 'Enabled'`, `Remove-Policy ${psString(doh)} 'Locked'`);
    lines.push(`Remove-Policy ${psString(FIREFOX_KEY)} 'DisablePrivateBrowsing'`);
  } else {
    lines.push(`Set-Policy ${psString(doh)} 'Enabled' ${FIREFOX_POLICIES.DNSOverHTTPS.Enabled ? 1 : 0} 'DWord'`);
    lines.push(`Set-Policy ${psString(doh)} 'Locked' ${FIREFOX_POLICIES.DNSOverHTTPS.Locked ? 1 : 0} 'DWord'`);
    lines.push(`Set-Policy ${psString(FIREFOX_KEY)} 'DisablePrivateBrowsing' ${FIREFOX_POLICIES.DisablePrivateBrowsing ? 1 : 0} 'DWord'`);
  }
  return lines;
}

/** Rewrites the hosts file without our old block, then (unless removing) appends the new one. */
function hostsLines(blockedSites: readonly string[] | null): string {
  const entries = blockedSites ? hostsEntries(blockedSites) : [];
  const add = blockedSites ? [HOSTS_BEGIN, ...entries, HOSTS_END] : [];
  return `$hostsFile = Join-Path $env:SystemRoot 'System32\\drivers\\etc\\hosts'
$kept = New-Object System.Collections.Generic.List[string]
$skip = $false
foreach ($line in @(Get-Content -Path $hostsFile -ErrorAction SilentlyContinue)) {
  if ($line -eq ${psString(HOSTS_BEGIN)}) { $skip = $true; continue }
  if ($line -eq ${psString(HOSTS_END)}) { $skip = $false; continue }
  if (-not $skip) { $kept.Add($line) }
}
${add.length ? `foreach ($line in @(\n${add.map((l) => `  ${psString(l)}`).join(',\n')}\n)) { $kept.Add($line) }` : ''}
Set-Content -Path $hostsFile -Value $kept -Encoding ASCII`;
}

export function windowsEnableScript(provider: DnsProvider, blockedSites: readonly string[] = []): string {
  const v4 = provider.ipv4.map(psString).join(', ');
  const v6 = provider.ipv6.map(psString).join(', ');
  return `${HEADER}
# Family-safe DNS on every connected network adapter.
$v4 = @(${v4})
$v6 = @(${v6})
# (Inside catch, $_ is the error, so keep the adapter in a variable.)
foreach ($adapter in @(Get-NetAdapter | Where-Object Status -eq 'Up')) {
  try { Set-DnsClientServerAddress -InterfaceIndex $adapter.ifIndex -ServerAddresses ($v4 + $v6) }
  catch {
    # Some adapters take no IPv6 servers; a few virtual ones take none. The watchdog reports any left over.
    try { Set-DnsClientServerAddress -InterfaceIndex $adapter.ifIndex -ServerAddresses $v4 }
    catch { Write-Warning "DNS not set on $($adapter.Name): $($_.Exception.Message)" }
  }
}
Clear-DnsClientCache

# Browser policies.
${policyLines(false).join('\n')}

# Block other "secure DNS" servers and the user's own block list.
${hostsLines(blockedSites)}
Clear-DnsClientCache
`;
}

export function windowsDisableScript(): string {
  return `${HEADER}
# Give DNS back to the network (DHCP).
foreach ($adapter in @(Get-NetAdapter)) {
  Set-DnsClientServerAddress -InterfaceIndex $adapter.ifIndex -ResetServerAddresses -ErrorAction SilentlyContinue
}
Clear-DnsClientCache

# Remove only the browser policies this app set.
${policyLines(true).join('\n')}

# Remove only this app's block from the hosts file.
${hostsLines(null)}
`;
}
