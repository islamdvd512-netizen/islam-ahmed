import { describe, expect, it } from 'vitest';
import { LruCache, cacheKey } from '../src/background/cache.js';
import { arabicKeys, formatWait, keys, resolveLanguage, translator } from '../src/shared/i18n.js';

describe('i18n', () => {
  it('has every English key in Arabic', () => {
    expect(arabicKeys().sort()).toEqual(keys().sort());
  });
  it('picks the language', () => {
    expect(resolveLanguage('auto', 'ar-EG')).toBe('ar');
    expect(resolveLanguage('auto', 'en-US')).toBe('en');
    expect(resolveLanguage('en', 'ar')).toBe('en');
  });
  it('uses plural forms', () => {
    const en = translator('en');
    expect(en('stats.images', { n: 1 })).toBe('1 image hidden');
    expect(en('stats.images', { n: 1200 })).toBe('1,200 images hidden');
    const ar = translator('ar');
    expect(ar('stats.images', { n: 2 })).toBe('أُخفيت صورتان');
    expect(ar('stats.images', { n: 5 })).toBe('أُخفيت ٥ صور');
    expect(ar('stats.images', { n: 0 })).toBe('لم تُخفَ أي صورة');
  });
  it('formats waits', () => {
    const en = translator('en');
    expect(formatWait(en, 0)).toBe('in a moment');
    expect(formatWait(en, 61_000)).toBe('in 2 minutes');
    expect(formatWait(en, 4 * 3600_000)).toBe('in about 4 hours');
  });
});

describe('LruCache', () => {
  it('evicts the least recently used entry', () => {
    const c = new LruCache<number>(2);
    c.set('a', 1);
    c.set('b', 2);
    c.get('a');
    c.set('c', 3);
    expect(c.has('a')).toBe(true);
    expect(c.has('b')).toBe(false);
    expect(c.size).toBe(2);
  });
  it('keeps null results (failed checks) as cache hits', () => {
    const c = new LruCache<number | null>(2);
    c.set('x', null);
    expect(c.has('x')).toBe(true);
    expect(c.get('x')).toBeNull();
  });
  it('hashes long data URLs', () => {
    const long = `data:image/png;base64,${'A'.repeat(5000)}`;
    expect(cacheKey(long).length).toBeLessThan(40);
    expect(cacheKey(long)).not.toBe(cacheKey(`${long}B`));
    expect(cacheKey('https://a/b.png')).toBe('u:https://a/b.png');
  });
});
