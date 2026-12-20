/** Family-safe DNS filters. The block lists are maintained by these providers. */

export interface DnsProvider {
  id: string;
  name: string;
  description: string;
  ipv4: string[];
  ipv6: string[];
}

export const PROVIDERS: readonly DnsProvider[] = [
  {
    id: 'cleanbrowsing-family',
    name: 'CleanBrowsing Family',
    description: 'Blocks adult sites, proxy and VPN sites, and forces SafeSearch. Recommended.',
    ipv4: ['185.228.168.168', '185.228.169.168'],
    ipv6: ['2a0d:2a00:1::', '2a0d:2a00:2::'],
  },
  {
    id: 'cloudflare-family',
    name: 'Cloudflare for Families',
    description: 'Blocks adult sites and malware. Fast, but does not force SafeSearch.',
    ipv4: ['1.1.1.3', '1.0.0.3'],
    ipv6: ['2606:4700:4700::1113', '2606:4700:4700::1003'],
  },
];

export const DEFAULT_PROVIDER_ID = PROVIDERS[0].id;

export function getProvider(id: string): DnsProvider | undefined {
  return PROVIDERS.find((p) => p.id === id);
}
