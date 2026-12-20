import type { Platform } from '../shared/types';
import { HOSTS_BEGIN } from './enforcement/hosts';
import type { DnsProvider } from './providers';

/**
 * The watchdog: checks, without administrator rights, that nothing has weakened protection.
 * Each platform prints tab-separated lines that one parser reads:
 *   DNS <tab> adapter <tab> server,server   ("dhcp" when the network's own DNS is used)
 *   VPN <tab> name
 *   PROXY <tab> description
 *   HOSTS <tab> present|missing
 *   POLICY <tab> present|missing
 */

export interface Probe { file: string; args: string[] }

export interface HealthProblem {
  kind: 'dns' | 'vpn' | 'proxy' | 'hosts' | 'policy';
  message: string;
  /** Re-applying protection fixes it (a VPN or proxy must be turned off by the user). */
  fixable: boolean;
}

const VPN_PATTERN = 'TAP-|WireGuard|Wintun|OpenVPN|VPN|NordLynx|AnyConnect|Fortinet|PANGP|Tailscale|ZeroTier|Hamachi|Psiphon|Windscribe|Proton';

const WINDOWS_PROBE = `
$ErrorActionPreference = 'SilentlyContinue'
$up = @(Get-NetAdapter | Where-Object Status -eq 'Up')
foreach ($a in $up) {
  $servers = @(Get-DnsClientServerAddress -InterfaceIndex $a.ifIndex | ForEach-Object { $_.ServerAddresses })
  "DNS\`t$($a.Name)\`t$($servers -join ',')"
  if ($a.InterfaceDescription -match '${VPN_PATTERN}' -or $a.Name -match '${VPN_PATTERN}') { "VPN\`t$($a.Name)" }
}
Get-VpnConnection | Where-Object ConnectionStatus -eq 'Connected' | ForEach-Object { "VPN\`t$($_.Name)" }
$inet = Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
if ($inet.ProxyEnable -eq 1) { "PROXY\`t$($inet.ProxyServer)" }
if ($inet.AutoConfigURL) { "PROXY\`tautomatic proxy script" }
$hosts = Get-Content (Join-Path $env:SystemRoot 'System32\\drivers\\etc\\hosts')
if ($hosts -contains '${HOSTS_BEGIN}') { "HOSTS\`tpresent" } else { "HOSTS\`tmissing" }
$doh = (Get-ItemProperty 'HKLM:\\SOFTWARE\\Policies\\Google\\Chrome').DnsOverHttpsMode
if ($doh -eq 'off') { "POLICY\`tpresent" } else { "POLICY\`tmissing" }
`;

const MAC_PROBE = `
networksetup -listallnetworkservices | tail -n +2 | grep -v '^\\*' | while IFS= read -r svc; do
  out=$(networksetup -getdnsservers "$svc")
  case "$out" in *"aren't any"*) printf 'DNS\\t%s\\tdhcp\\n' "$svc" ;; *) printf 'DNS\\t%s\\t%s\\n' "$svc" "$(echo "$out" | paste -sd, -)" ;; esac
done
scutil --nc list 2>/dev/null | grep 'Connected' | sed 's/.*"\\(.*\\)".*/VPN\\t\\1/'
for i in $(ifconfig -l); do case "$i" in utun*) ifconfig "$i" | grep -q 'inet ' && printf 'VPN\\t%s\\n' "$i" ;; esac; done
scutil --proxy | grep -Eq '(HTTP|HTTPS|SOCKS)Enable : 1|ProxyAutoConfigEnable : 1' && printf 'PROXY\\tsystem proxy\\n'
grep -qxF '${HOSTS_BEGIN}' /etc/hosts && printf 'HOSTS\\tpresent\\n' || printf 'HOSTS\\tmissing\\n'
[ "$(defaults read /Library/Preferences/com.google.Chrome DnsOverHttpsMode 2>/dev/null)" = off ] && printf 'POLICY\\tpresent\\n' || printf 'POLICY\\tmissing\\n'
`;

const LINUX_PROBE = `
if command -v resolvectl >/dev/null 2>&1; then
  printf 'DNS\\tGlobal\\t%s\\n' "$(resolvectl dns 2>/dev/null | sed -n 's/^Global: *//p' | tr ' ' ',')"
fi
ip -o link show up 2>/dev/null | awk -F': ' '{print $2}' | sed 's/@.*//' | grep -E '^(tun|tap|wg|ppp|proton|nordlynx|tailscale|zt)' | sed 's/^/VPN\\t/'
grep -qxF '${HOSTS_BEGIN}' /etc/hosts && printf 'HOSTS\\tpresent\\n' || printf 'HOSTS\\tmissing\\n'
[ -f /etc/opt/chrome/policies/managed/steadfast.json ] || [ -f /etc/chromium/policies/managed/steadfast.json ] && printf 'POLICY\\tpresent\\n' || printf 'POLICY\\tmissing\\n'
`;

export function probeFor(platform: Platform): Probe {
  if (platform === 'win32') return { file: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_PROBE] };
  return { file: '/bin/sh', args: ['-c', platform === 'darwin' ? MAC_PROBE : LINUX_PROBE] };
}

/** Windows lists these placeholder IPv6 servers when none is set; they never answer. */
function isPlaceholder(server: string): boolean {
  return /^fec0:0:0:ffff::[123](%\d+)?$/i.test(server);
}

export function evaluate(output: string, provider: DnsProvider): HealthProblem[] {
  const allowed = new Set([...provider.ipv4, ...provider.ipv6].map((s) => s.toLowerCase()));
  const problems: HealthProblem[] = [];
  const vpns = new Set<string>();
  for (const raw of output.split(/\r?\n/)) {
    const [kind, a = '', b = ''] = raw.trim().split('\t');
    switch (kind) {
      case 'DNS': {
        if (b === 'dhcp' || (!b && a === 'Global')) {
          problems.push({ kind: 'dns', message: `${a} is not using the filter.`, fixable: true });
          break;
        }
        const foreign = b.split(',').map((s) => s.trim().toLowerCase()).filter((s) => s && !isPlaceholder(s) && !allowed.has(s.replace(/%\d+$/, '')));
        if (foreign.length) problems.push({ kind: 'dns', message: `${a} uses a different DNS (${foreign.join(', ')}).`, fixable: true });
        break;
      }
      case 'VPN':
        if (a && !vpns.has(a)) {
          vpns.add(a);
          problems.push({ kind: 'vpn', message: `A VPN is connected (${a}). VPNs get around the filter: disconnect and uninstall it.`, fixable: false });
        }
        break;
      case 'PROXY':
        problems.push({ kind: 'proxy', message: `A proxy is turned on (${a}). Proxies get around the filter: turn it off in your network settings.`, fixable: false });
        break;
      case 'HOSTS':
        if (a === 'missing') problems.push({ kind: 'hosts', message: 'The block list was removed from the hosts file.', fixable: true });
        break;
      case 'POLICY':
        if (a === 'missing') problems.push({ kind: 'policy', message: 'The browser locks were removed.', fixable: true });
        break;
    }
  }
  return problems;
}
