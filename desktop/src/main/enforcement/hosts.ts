import { hostsNames } from '../sites';

/**
 * Well-known "secure DNS" (DNS-over-HTTPS) servers. A browser that uses one of them would get around
 * the family filter, so their names are blocked in the hosts file. Exact names only: this does not
 * block family filters such as family.cloudflare-dns.com.
 */
export const DOH_HOSTS: readonly string[] = [
  'dns.google', 'dns64.dns.google', 'google-public-dns-a.google.com', 'google-public-dns-b.google.com',
  'cloudflare-dns.com', 'mozilla.cloudflare-dns.com', 'chrome.cloudflare-dns.com', 'one.one.one.one', '1dot1dot1dot1.cloudflare-dns.com',
  'dns.quad9.net', 'dns9.quad9.net', 'dns10.quad9.net', 'dns11.quad9.net',
  'doh.opendns.com', 'dns.nextdns.io', 'dns.adguard.com', 'dns.adguard-dns.com', 'unfiltered.adguard-dns.com',
  'doh.mullvad.net', 'dns.mullvad.net', 'doh.dns.sb', 'dns.alidns.com', 'doh.pub', 'dns.controld.com', 'freedns.controld.com',
  'doh.libredns.gr', 'ordns.he.net', 'doh.xfinity.com', 'dns.twnic.tw', 'doh.cleanbrowsing.org',
];

export const HOSTS_BEGIN = '# >>> steadfast (managed block, do not edit)';
export const HOSTS_END = '# <<< steadfast';

/** The lines between the markers. Names are validated before they get here. */
export function hostsEntries(blockedSites: readonly string[]): string[] {
  const names = [...new Set([...DOH_HOSTS, ...hostsNames(blockedSites)])];
  return names.flatMap((n) => [`0.0.0.0 ${n}`, `::1 ${n}`]);
}
