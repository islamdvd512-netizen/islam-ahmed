import type { DnsProvider } from '../providers';
import { HOSTS_BEGIN, HOSTS_END, hostsEntries } from './hosts';
import { CHROMIUM_BROWSERS, FIREFOX_POLICIES, type PolicyValue } from './policies';

const FIREFOX_DOMAIN = 'org.mozilla.firefox';

export function sh(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function defaultsArgs(value: PolicyValue): string {
  if (typeof value === 'string') return `-string ${sh(value)}`;
  if (typeof value === 'boolean') return `-bool ${value ? 'true' : 'false'}`;
  return `-int ${value}`;
}

const FOR_EACH_SERVICE = `networksetup -listallnetworkservices | tail -n +2 | sed 's/^\\*//' | while IFS= read -r svc; do`;

function policyLines(remove: boolean): string[] {
  const lines: string[] = [];
  for (const browser of CHROMIUM_BROWSERS) {
    if (!browser.macDomain) continue;
    const plist = sh(`/Library/Preferences/${browser.macDomain}`);
    for (const [name, value] of Object.entries(browser.policies)) {
      lines.push(remove
        ? `defaults delete ${plist} ${sh(name)} 2>/dev/null || true`
        : `defaults write ${plist} ${sh(name)} ${defaultsArgs(value)}`);
    }
  }
  const ff = sh(`/Library/Preferences/${FIREFOX_DOMAIN}`);
  if (remove) {
    for (const key of ['EnterprisePoliciesEnabled', 'DNSOverHTTPS', 'DisablePrivateBrowsing']) {
      lines.push(`defaults delete ${ff} ${key} 2>/dev/null || true`);
    }
  } else {
    lines.push(`defaults write ${ff} EnterprisePoliciesEnabled -bool true`);
    lines.push(`defaults write ${ff} DNSOverHTTPS -dict Enabled -bool ${FIREFOX_POLICIES.DNSOverHTTPS.Enabled} Locked -bool ${FIREFOX_POLICIES.DNSOverHTTPS.Locked}`);
    lines.push(`defaults write ${ff} DisablePrivateBrowsing -bool ${FIREFOX_POLICIES.DisablePrivateBrowsing}`);
  }
  return lines;
}


/** POSIX shell: rewrites /etc/hosts without our old block, then (unless removing) appends the new one. */
function hostsLines(blockedSites: readonly string[] | null): string {
  const add = blockedSites ? [HOSTS_BEGIN, ...hostsEntries(blockedSites), HOSTS_END] : [];
  return [
    'HOSTS_TMP=$(mktemp)',
    `awk -v b=${sh(HOSTS_BEGIN)} -v e=${sh(HOSTS_END)} '$0==b{skip=1;next} $0==e{skip=0;next} !skip' /etc/hosts > "$HOSTS_TMP"`,
    add.length
      ? `{ cat "$HOSTS_TMP"; printf '%s\\n' ${add.map(sh).join(' ')}; } > /etc/hosts`
      : 'cat "$HOSTS_TMP" > /etc/hosts',
    'rm -f "$HOSTS_TMP"',
  ].join('\n');
}

export function macEnableScript(provider: DnsProvider, blockedSites: readonly string[] = []): string {
  const servers = [...provider.ipv4, ...provider.ipv6].map(sh).join(' ');
  return `#!/bin/sh
set -e
# Family-safe DNS on every network service (Wi-Fi, Ethernet, ...).
${FOR_EACH_SERVICE}
  networksetup -setdnsservers "$svc" ${servers} || true
done
dscacheutil -flushcache
killall -HUP mDNSResponder 2>/dev/null || true

# Browser policies.
${policyLines(false).join('\n')}

# Block other "secure DNS" servers and the user's own block list.
${hostsLines(blockedSites)}
dscacheutil -flushcache
killall -HUP mDNSResponder 2>/dev/null || true
`;
}

export function macDisableScript(): string {
  return `#!/bin/sh
set -e
# Give DNS back to the network (DHCP).
${FOR_EACH_SERVICE}
  networksetup -setdnsservers "$svc" Empty || true
done
dscacheutil -flushcache
killall -HUP mDNSResponder 2>/dev/null || true

# Remove only the browser policies this app set.
${policyLines(true).join('\n')}

# Remove only this app's block from the hosts file.
${hostsLines(null)}
`;
}
