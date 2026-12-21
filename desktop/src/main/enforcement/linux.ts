import type { DnsProvider } from '../providers';
import { HOSTS_BEGIN, HOSTS_END, hostsEntries } from './hosts';
import { CHROMIUM_BROWSERS, FIREFOX_POLICIES, POLICY_FILE_NAME } from './policies';

/** Linux support is experimental: it covers systemd-resolved and the common browsers. */

const RESOLVED_DROPIN = '/etc/systemd/resolved.conf.d/steadfast.conf';
const FIREFOX_POLICY_DIR = '/etc/firefox/policies';
const FIREFOX_MARKER = '"_steadfast":true';

function sh(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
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

export function linuxEnableScript(provider: DnsProvider, blockedSites: readonly string[] = []): string {
  const servers = [...provider.ipv4, ...provider.ipv6].join(' ');
  const lines: string[] = [
    '#!/bin/sh',
    'set -e',
    '# Family-safe DNS through systemd-resolved.',
    'if command -v resolvectl >/dev/null 2>&1; then',
    `  mkdir -p ${sh('/etc/systemd/resolved.conf.d')}`,
    `  printf '%s\\n' '[Resolve]' ${sh(`DNS=${servers}`)} 'Domains=~.' 'DNSOverTLS=no' > ${sh(RESOLVED_DROPIN)}`,
    '  systemctl restart systemd-resolved || true',
    'fi',
    '',
    '# Browser policies.',
  ];
  for (const browser of CHROMIUM_BROWSERS) {
    if (!browser.linuxDir) continue;
    lines.push(`mkdir -p ${sh(browser.linuxDir)}`);
    lines.push(`printf '%s\\n' ${sh(JSON.stringify(browser.policies))} > ${sh(`${browser.linuxDir}/${POLICY_FILE_NAME}`)}`);
  }
  // Firefox reads one policies.json: write ours only if there is none, so an existing one is never overwritten.
  const ffFile = `${FIREFOX_POLICY_DIR}/policies.json`;
  const ffJson = JSON.stringify({ _steadfast: true, policies: FIREFOX_POLICIES });
  lines.push(`if [ ! -e ${sh(ffFile)} ]; then mkdir -p ${sh(FIREFOX_POLICY_DIR)}; printf '%s\\n' ${sh(ffJson)} > ${sh(ffFile)}; fi`);
  lines.push('', '# Block other "secure DNS" servers and the user\'s own block list.', hostsLines(blockedSites));
  return lines.join('\n') + '\n';
}

export function linuxDisableScript(): string {
  const lines: string[] = [
    '#!/bin/sh',
    'set -e',
    `rm -f ${sh(RESOLVED_DROPIN)}`,
    'if command -v resolvectl >/dev/null 2>&1; then systemctl restart systemd-resolved || true; fi',
  ];
  for (const browser of CHROMIUM_BROWSERS) {
    if (browser.linuxDir) lines.push(`rm -f ${sh(`${browser.linuxDir}/${POLICY_FILE_NAME}`)}`);
  }
  const ffFile = `${FIREFOX_POLICY_DIR}/policies.json`;
  lines.push(`if grep -qF ${sh(FIREFOX_MARKER)} ${sh(ffFile)} 2>/dev/null; then rm -f ${sh(ffFile)}; fi`);
  lines.push(hostsLines(null));
  return lines.join('\n') + '\n';
}
