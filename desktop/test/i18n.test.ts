import { describe, expect, it } from 'vitest';
import { DEFAULT_REASONS, detectLang, entryOf, keysOf, LANGS, t } from '../src/shared/i18n';

const paramsIn = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const marksIn = (text: string) => [(text.match(/\*\*/g) ?? []).length, (text.match(/`/g) ?? []).length];

describe('translations', () => {
  it('every language has exactly the English keys', () => {
    for (const lang of LANGS) expect(keysOf(lang).sort()).toEqual(keysOf('en').sort());
  });

  it('every translation keeps the same {params}, **bold** and `code` marks', () => {
    for (const key of keysOf('en')) {
      const reference = entryOf('en', key);
      const refText = typeof reference === 'string' ? reference : reference.other;
      for (const lang of LANGS) {
        const entry = entryOf(lang, key);
        const forms = typeof entry === 'string' ? [entry] : Object.values(entry);
        for (const form of forms) {
          // Plural forms may spell the number out ("يومان"), so {count} is optional there.
          const expected = paramsIn(refText).filter((p) => typeof entry === 'string' || p !== 'count');
          expect(paramsIn(form).filter((p) => typeof entry === 'string' || p !== 'count'), `${lang} ${key}`).toEqual(expected);
          expect(marksIn(form), `${lang} ${key}`).toEqual(marksIn(refText));
        }
        if (typeof entry === 'string') expect(entry.trim(), `${lang} ${key}`).not.toBe('');
      }
    }
  });

  it('uses the right Arabic plural forms', () => {
    const days = (count: number) => t('ar', 'unit.days', { count });
    expect([0, 1, 2, 3, 10, 11, 99, 100].map(days)).toEqual([
      '0 يوم', 'يوم واحد', 'يومان', '3 أيام', '10 أيام', '11 يومًا', '99 يومًا', '100 يوم',
    ]);
    expect(t('en', 'unit.days', { count: 1 })).toBe('1 day');
    expect(t('en', 'unit.days', { count: 5 })).toBe('5 days');
    expect(t('ar', 'unit.hours', { count: 24 })).toBe('24 ساعة');
  });

  it('fills params and leaves unknown ones visible', () => {
    expect(t('ar', 'sites.removed', { site: 'x.com' })).toBe('تم حذف x.com.');
    expect(t('en', 'sites.removed')).toBe('{site} was removed.');
  });

  it('picks Arabic for any Arabic locale', () => {
    expect(detectLang('ar-EG')).toBe('ar');
    expect(detectLang('ar')).toBe('ar');
    expect(detectLang('en-US')).toBe('en');
    expect(detectLang('fr-FR')).toBe('en');
    expect(detectLang(undefined)).toBe('en');
  });

  it('has default reasons in each language', () => {
    for (const lang of LANGS) expect(DEFAULT_REASONS[lang].length).toBeGreaterThan(0);
  });
});
