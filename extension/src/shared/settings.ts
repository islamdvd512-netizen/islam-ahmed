export type Strictness = 'relaxed' | 'balanced' | 'strict';
export type Language = 'auto' | 'en' | 'ar';

export const STRICTNESS: readonly Strictness[] = ['relaxed', 'balanced', 'strict'];

export interface Settings {
  /** Hide explicit images and video frames, checked on this device. */
  images: boolean;
  strictness: Strictness;
  /** Force safe search on Google, Bing, DuckDuckGo, Yahoo and restricted mode on YouTube. */
  safeSearch: boolean;
  /** Block known adult sites and site names with explicit words. */
  blockSites: boolean;
  /** Block explicit searches on search engines and social sites. */
  blockSearches: boolean;
  /** Extra sites to block (domain names, subdomains included). */
  customSites: string[];
  language: Language;
  /** How long a change that loosens protection waits before it applies. */
  delayMinutes: number;
}

export const DEFAULTS: Settings = {
  images: true,
  strictness: 'balanced',
  safeSearch: true,
  blockSites: true,
  blockSearches: true,
  customSites: [],
  language: 'auto',
  delayMinutes: 60,
};

export const DELAY_CHOICES = [0, 15, 60, 240, 1440] as const;
export const MAX_CUSTOM_SITES = 500;

/** A loosening change waiting for its time. */
export interface Pending {
  change: Partial<Settings>;
  /** Custom sites to take off the block list when the wait is over. */
  removeSites?: string[];
  applyAt: number;
}

export interface Split {
  now: Partial<Settings>;
  later: Partial<Settings>;
  removeSites: string[];
}

/**
 * Settings set by an administrator: Chrome/Edge policy (3rdparty extension policy) or Firefox policies.json.
 * The desktop app writes these so the extension can't be loosened from the browser.
 */
export interface Managed {
  locked?: boolean;
  strictness?: Strictness;
  customSites?: string[];
  delayMinutes?: number;
}

const PROTECTIONS = ['images', 'safeSearch', 'blockSites', 'blockSearches'] as const;

/** Bring stored values (maybe from an older version, maybe edited by hand) into a valid shape. */
export function sanitize(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const s: Settings = { ...DEFAULTS, customSites: [] };
  for (const key of PROTECTIONS) if (typeof r[key] === 'boolean') s[key] = r[key] as boolean;
  if (STRICTNESS.includes(r.strictness as Strictness)) s.strictness = r.strictness as Strictness;
  if (r.language === 'en' || r.language === 'ar' || r.language === 'auto') s.language = r.language;
  if (typeof r.delayMinutes === 'number' && Number.isFinite(r.delayMinutes)) {
    s.delayMinutes = Math.min(10080, Math.max(0, Math.round(r.delayMinutes)));
  }
  if (Array.isArray(r.customSites)) s.customSites = cleanSites(r.customSites);
  return s;
}

export function cleanSites(list: unknown[]): string[] {
  const out = new Set<string>();
  for (const item of list) {
    const d = typeof item === 'string' ? normalizeDomain(item) : null;
    if (d) out.add(d);
    if (out.size >= MAX_CUSTOM_SITES) break;
  }
  return [...out].sort();
}

/** "https://www.Example.com/path" → "example.com". Returns null for anything that isn't a domain name. */
export function normalizeDomain(input: string): string | null {
  let s = input.trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split(/[/?#]/)[0] ?? '';
  s = s.replace(/^[^@]*@/, '').replace(/:\d+$/, '').replace(/\.$/, '');
  if (s.startsWith('www.')) s = s.slice(4);
  try {
    // Turns non-ASCII names into punycode, as the browser's DNR matcher expects.
    s = new URL(`http://${s}/`).hostname;
  } catch {
    return null;
  }
  if (s.length > 253 || !s.includes('.')) return null;
  if (!/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(s)) return null;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) return null;
  return s;
}

function rank(s: Strictness): number {
  return STRICTNESS.indexOf(s);
}

/** Split a requested change into the part that tightens (applies now) and the part that loosens (waits). */
export function splitChange(current: Settings, change: Partial<Settings>): Split {
  const now: Partial<Settings> = {};
  const later: Partial<Settings> = {};
  let removeSites: string[] = [];
  for (const key of PROTECTIONS) {
    const v = change[key];
    if (v === undefined || v === current[key]) continue;
    (v ? now : later)[key] = v;
  }
  if (change.strictness && change.strictness !== current.strictness) {
    (rank(change.strictness) > rank(current.strictness) ? now : later).strictness = change.strictness;
  }
  if (change.customSites) {
    const next = cleanSites(change.customSites);
    removeSites = current.customSites.filter((d) => !next.includes(d));
    const added = next.filter((d) => !current.customSites.includes(d));
    if (added.length) now.customSites = cleanSites([...current.customSites, ...added]);
  }
  if (change.delayMinutes !== undefined && change.delayMinutes !== current.delayMinutes) {
    (change.delayMinutes > current.delayMinutes ? now : later).delayMinutes = change.delayMinutes;
  }
  if (change.language && change.language !== current.language) now.language = change.language;
  return { now, later, removeSites };
}

export function isEmpty(change: Partial<Settings>): boolean {
  return Object.keys(change).length === 0;
}

/** Apply a waiting change, keeping anything that was tightened since it was asked for. */
export function applyPending(current: Settings, pending: Pending): Settings {
  const next: Settings = { ...current, ...pending.change, customSites: current.customSites };
  if (pending.removeSites?.length) {
    // Only the sites named in the request come off; anything added since stays blocked.
    next.customSites = current.customSites.filter((d) => !pending.removeSites!.includes(d));
  }
  return sanitize(next);
}

/** What actually applies: the user's settings, with any administrator settings on top. */
export function effective(local: Settings, managed: Managed): Settings {
  const s: Settings = { ...local, customSites: [...local.customSites] };
  if (managed.locked) {
    for (const key of PROTECTIONS) s[key] = true;
  }
  if (managed.strictness && STRICTNESS.includes(managed.strictness) && rank(managed.strictness) > rank(s.strictness)) {
    s.strictness = managed.strictness;
  }
  if (Array.isArray(managed.customSites)) s.customSites = cleanSites([...s.customSites, ...managed.customSites]);
  if (typeof managed.delayMinutes === 'number' && managed.delayMinutes > s.delayMinutes) {
    s.delayMinutes = Math.min(10080, Math.round(managed.delayMinutes));
  }
  return s;
}

export function sanitizeManaged(raw: unknown): Managed {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const m: Managed = {};
  if (typeof r.locked === 'boolean') m.locked = r.locked;
  if (STRICTNESS.includes(r.strictness as Strictness)) m.strictness = r.strictness as Strictness;
  if (Array.isArray(r.customSites)) m.customSites = cleanSites(r.customSites);
  if (typeof r.delayMinutes === 'number' && Number.isFinite(r.delayMinutes)) m.delayMinutes = Math.max(0, r.delayMinutes);
  return m;
}
