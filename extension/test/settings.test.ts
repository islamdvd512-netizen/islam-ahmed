import { describe, expect, it } from 'vitest';
import {
  DEFAULTS,
  applyPending,
  effective,
  normalizeDomain,
  sanitize,
  sanitizeManaged,
  splitChange,
  type Settings,
} from '../src/shared/settings.js';

const base: Settings = { ...DEFAULTS, customSites: ['a.com', 'b.com'] };

describe('normalizeDomain', () => {
  it('accepts domains in many shapes', () => {
    expect(normalizeDomain('Example.COM')).toBe('example.com');
    expect(normalizeDomain('https://www.example.com/path?q=1#x')).toBe('example.com');
    expect(normalizeDomain('user@sub.example.co.uk:8080')).toBe('sub.example.co.uk');
    expect(normalizeDomain('example.com.')).toBe('example.com');
    expect(normalizeDomain('مثال.مصر')).toBe('xn--mgbh0fb.xn--wgbh1c');
  });
  it('rejects things that are not domains', () => {
    for (const bad of ['', 'localhost', 'not a domain', '1.2.3.4', 'a..b.com', '-a.com', 'javascript:alert(1)']) {
      expect(normalizeDomain(bad), bad).toBeNull();
    }
  });
});

describe('sanitize', () => {
  it('fills defaults and drops junk', () => {
    const s = sanitize({ images: 'yes', strictness: 'extreme', delayMinutes: -5, customSites: ['X.com', 'x.com', 7, 'bad'] });
    expect(s.images).toBe(true);
    expect(s.strictness).toBe('balanced');
    expect(s.delayMinutes).toBe(0);
    expect(s.customSites).toEqual(['x.com']);
  });
  it('survives non-objects', () => {
    expect(sanitize(null)).toEqual(DEFAULTS);
    expect(sanitize('x')).toEqual(DEFAULTS);
  });
});

describe('splitChange', () => {
  it('applies tightening at once', () => {
    const off: Settings = { ...base, images: false, strictness: 'relaxed', delayMinutes: 0 };
    const { now, later } = splitChange(off, { images: true, strictness: 'strict', delayMinutes: 60, customSites: ['a.com', 'b.com', 'c.com'] });
    expect(now).toEqual({ images: true, strictness: 'strict', delayMinutes: 60, customSites: ['a.com', 'b.com', 'c.com'] });
    expect(later).toEqual({});
  });
  it('makes loosening wait', () => {
    const split = splitChange(base, { images: false, safeSearch: false, strictness: 'relaxed', delayMinutes: 15, customSites: ['a.com'] });
    expect(split.now).toEqual({});
    expect(split.later).toEqual({ images: false, safeSearch: false, strictness: 'relaxed', delayMinutes: 15 });
    expect(split.removeSites).toEqual(['b.com']);
  });
  it('splits a mixed site change: additions now, removals later', () => {
    const split = splitChange(base, { customSites: ['a.com', 'c.com'] });
    expect(split.now.customSites).toEqual(['a.com', 'b.com', 'c.com']);
    expect(split.removeSites).toEqual(['b.com']);
  });
  it('ignores values that are unchanged; language is never delayed', () => {
    const split = splitChange(base, { images: true, strictness: 'balanced', language: 'ar' });
    expect(split.now).toEqual({ language: 'ar' });
    expect(split.later).toEqual({});
  });
});

describe('applyPending', () => {
  it('removes only the sites that were asked for', () => {
    const now: Settings = { ...base, customSites: ['a.com', 'b.com', 'new.com'] };
    const next = applyPending(now, { change: { images: false }, removeSites: ['b.com'], applyAt: 0 });
    expect(next.customSites).toEqual(['a.com', 'new.com']);
    expect(next.images).toBe(false);
  });
});

describe('effective', () => {
  it('an administrator lock keeps protection on', () => {
    const user: Settings = { ...base, images: false, safeSearch: false, blockSites: false, blockSearches: false, strictness: 'relaxed', delayMinutes: 0 };
    const eff = effective(user, sanitizeManaged({ locked: true, strictness: 'strict', customSites: ['z.com'], delayMinutes: 240 }));
    expect(eff.images && eff.safeSearch && eff.blockSites && eff.blockSearches).toBe(true);
    expect(eff.strictness).toBe('strict');
    expect(eff.customSites).toEqual(['a.com', 'b.com', 'z.com']);
    expect(eff.delayMinutes).toBe(240);
  });
  it('managed settings never loosen what the user chose', () => {
    const user: Settings = { ...base, strictness: 'strict', delayMinutes: 1440 };
    const eff = effective(user, { strictness: 'relaxed', delayMinutes: 5 });
    expect(eff.strictness).toBe('strict');
    expect(eff.delayMinutes).toBe(1440);
  });
});
