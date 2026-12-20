/** The user's own block list (for example social media), applied through the hosts file. */

export const MAX_BLOCKED_SITES = 300;

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Turns what a person typed ("https://www.Reddit.com/r/x") into a bare domain, or undefined if it isn't one. */
export function normalizeDomain(input: string): string | undefined {
  let d = String(input).trim().toLowerCase();
  d = d.replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '');
  if (d.startsWith('www.')) d = d.slice(4);
  return DOMAIN_RE.test(d) ? d : undefined;
}

/** Ready-made groups the user can add with one click. Only mainstream sites that often carry such content. */
export const SITE_GROUPS: readonly { id: string; name: string; domains: string[] }[] = [
  { id: 'reddit', name: 'Reddit', domains: ['reddit.com', 'old.reddit.com', 'new.reddit.com', 'i.redd.it', 'v.redd.it', 'preview.redd.it'] },
  { id: 'x', name: 'X / Twitter', domains: ['x.com', 'twitter.com', 'mobile.twitter.com', 'mobile.x.com', 'pbs.twimg.com', 'video.twimg.com'] },
  { id: 'telegram', name: 'Telegram Web', domains: ['web.telegram.org', 'telegram.org', 't.me'] },
  { id: 'tumblr', name: 'Tumblr', domains: ['tumblr.com'] },
  { id: 'instagram', name: 'Instagram', domains: ['instagram.com'] },
  { id: 'tiktok', name: 'TikTok', domains: ['tiktok.com'] },
];

/** Every name to put in the hosts file: each domain and its www. form, without duplicates. */
export function hostsNames(domains: readonly string[]): string[] {
  const out = new Set<string>();
  for (const d of domains) {
    out.add(d);
    if (d.split('.').length === 2) out.add(`www.${d}`);
  }
  return [...out];
}
