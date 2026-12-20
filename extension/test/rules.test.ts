import { describe, expect, it } from 'vitest';
import { ALL_RULE_IDS, WORDS_PER_RULE, buildRules, otherValueRegex, type Rule } from '../src/shared/rules.js';
import { DEFAULTS, type Settings } from '../src/shared/settings.js';

const all: Settings = { ...DEFAULTS, customSites: ['mine.example'] };

function regexOf(rule: Rule): RegExp | null {
  return rule.condition.regexFilter ? new RegExp(rule.condition.regexFilter) : null;
}

function domainMatch(rule: Rule, host: string): boolean {
  return (rule.condition.requestDomains ?? []).some((d) => host === d || host.endsWith(`.${d}`));
}

/** A small model of how the browser picks a rule: highest priority wins; among equals, allow beats redirect. */
function winner(rules: Rule[], url: string, type: string): Rule | null {
  const host = new URL(url).hostname;
  const matching = rules.filter((r) => {
    if (!r.condition.resourceTypes?.includes(type as never)) return false;
    const re = regexOf(r);
    if (re && !re.test(url)) return false;
    if (r.condition.requestDomains && !domainMatch(r, host)) return false;
    return Boolean(re || r.condition.requestDomains);
  });
  matching.sort((a, b) => (b.priority ?? 1) - (a.priority ?? 1));
  return matching[0] ?? null;
}

function redirected(rule: Rule | null, url: string): string | null {
  const t = (rule?.action.redirect as { transform?: { queryTransform?: { removeParams?: string[]; addOrReplaceParams?: { key: string; value: string }[] } } } | undefined)?.transform?.queryTransform;
  if (!t) return null;
  const u = new URL(url);
  for (const p of t.removeParams ?? []) u.searchParams.delete(p);
  for (const { key, value } of t.addOrReplaceParams ?? []) u.searchParams.set(key, value);
  return u.href;
}

/** Follow redirects as the browser would, and fail on a loop. */
function settle(rules: Rule[], url: string): string {
  let current = url;
  for (let i = 0; i < 4; i++) {
    const next = redirected(winner(rules, current, 'main_frame'), current);
    if (!next) return current;
    current = next;
  }
  throw new Error(`redirect loop at ${current}`);
}

describe('buildRules', () => {
  const rules = buildRules(all);

  it('uses unique, known ids', () => {
    const ids = rules.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(ALL_RULE_IDS).toContain(id);
  });

  it('uses only regex features the browser supports (RE2: no look-around or back-references)', () => {
    for (const r of rules) {
      const src = r.condition.regexFilter;
      if (!src) continue;
      expect(src).not.toMatch(/\(\?[=!<]/);
      expect(src).not.toMatch(/\\[1-9]/);
      expect(src.length).toBeLessThan(2000);
      expect(() => new RegExp(src)).not.toThrow();
    }
  });

  it('keeps patterns small enough for Chrome (case-sensitive, at most eight host words each)', () => {
    for (const r of rules) {
      if (!r.condition.regexFilter) continue;
      expect(r.condition.isUrlFilterCaseSensitive, String(r.id)).toBe(true);
      const words = /\(\?:([^()]*)\)$/.exec(r.condition.regexFilter)?.[1]?.split('|') ?? [];
      expect(words.length).toBeLessThanOrEqual(WORDS_PER_RULE);
    }
  });

  it('forces safe search and ends without loops', () => {
    expect(settle(rules, 'https://www.google.com/search?q=cats')).toBe('https://www.google.com/search?q=cats&safe=active');
    expect(settle(rules, 'https://www.google.com/search?q=cats&safe=off')).toBe('https://www.google.com/search?q=cats&safe=active');
    expect(settle(rules, 'https://www.google.com/search?safe=active&q=x&safe=off')).toBe('https://www.google.com/search?q=x&safe=active');
    expect(settle(rules, 'https://www.google.com/search?q=cats&safe=active')).toBe('https://www.google.com/search?q=cats&safe=active');
    expect(settle(rules, 'https://www.google.com.eg/search?q=x&safe=')).toBe('https://www.google.com.eg/search?q=x&safe=active');
    expect(settle(rules, 'https://www.bing.com/images/search?q=x&adlt=off')).toBe('https://www.bing.com/images/search?q=x&adlt=strict');
    expect(settle(rules, 'https://duckduckgo.com/?q=x&kp=-2')).toBe('https://duckduckgo.com/?q=x&kp=1');
    expect(settle(rules, 'https://duckduckgo.com/?kp=-2&q=x')).toBe('https://duckduckgo.com/?q=x&kp=1');
    expect(settle(rules, 'https://search.yahoo.com/search?p=x')).toBe('https://search.yahoo.com/search?p=x&vm=r');
  });

  it('leaves other pages on those sites alone', () => {
    expect(settle(rules, 'https://www.google.com/maps?q=cairo')).toBe('https://www.google.com/maps?q=cairo');
    expect(settle(rules, 'https://duckduckgo.com/about')).toBe('https://duckduckgo.com/about');
    expect(settle(rules, 'https://mail.google.com/mail/u/0/')).toBe('https://mail.google.com/mail/u/0/');
  });

  it('sets YouTube restricted mode', () => {
    const r = winner(rules, 'https://www.youtube.com/watch?v=1', 'main_frame');
    expect(r?.action.type).toBe('modifyHeaders');
    expect(r?.action.requestHeaders?.[0]).toMatchObject({ header: 'YouTube-Restrict', value: 'Strict' });
  });

  it('blocks adult sites, explicit site names and adult domains', () => {
    for (const url of [
      'https://www.pornhub.com/',
      'https://xvideos.com/video1',
      'https://cdn.xhamster.com/thumb.jpg',
      'https://freeporn-videos.net/',
      'https://some.site.xxx/',
      'https://mine.example/page',
      'https://www.mine.example/',
    ]) {
      const page = winner(rules, url, 'main_frame');
      expect(page?.action.type, url).toBe('redirect');
      expect(page?.action.redirect?.extensionPath, url).toMatch(/^\/blocked\.html\?reason=(site|custom)$/);
      expect(winner(rules, url, 'image')?.action.type, url).toBe('block');
    }
  });

  it('does not block ordinary sites', () => {
    for (const url of [
      'https://www.wikipedia.org/wiki/Essex',
      'https://example.com/porn-addiction-help', // words in the path are left to the search and image filters
      'https://sussex.ac.uk/',
      'https://www.xxxlutz.de/',
      'https://news.example.com/sexy-shoes',
    ]) {
      expect(winner(rules, url, 'main_frame')?.action.type ?? 'none', url).not.toBe('redirect');
    }
  });

  it('turns each protection off on its own', () => {
    const none = buildRules({ ...DEFAULTS, safeSearch: false, blockSites: false, customSites: [] });
    expect(none).toEqual([]);
    const onlyCustom = buildRules({ ...DEFAULTS, safeSearch: false, blockSites: false, customSites: ['x.org'] });
    expect(onlyCustom.map((r) => r.id).sort()).toEqual([110, 111]);
  });
});

describe('otherValueRegex', () => {
  const re = new RegExp(otherValueRegex('safe', 'active'));
  it('matches any value but the wanted one', () => {
    for (const s of ['?safe=off', '&safe=', '&safe=&q=1', '?safe=activ', '?safe=actived', '?safe=images', '?safe=0#x']) expect(re.test(s), s).toBe(true);
    for (const s of ['?safe=active', '?safe=active&q=1', '?q=1', '?unsafe=1x']) expect(re.test(s), s).toBe(false);
  });
});
