import { describe, expect, it } from 'vitest';
import { decide, type Prediction } from '../src/shared/decide.js';

function p(scores: Partial<Record<Prediction['className'], number>>): Prediction[] {
  return Object.entries(scores).map(([className, probability]) => ({ className: className as Prediction['className'], probability: probability! }));
}

describe('decide', () => {
  it('shows neutral images and drawings at every level', () => {
    for (const level of ['relaxed', 'balanced', 'strict'] as const) {
      expect(decide(p({ Neutral: 0.9, Drawing: 0.08, Sexy: 0.02 }), level)).toBe('show');
      expect(decide(p({ Drawing: 0.95, Neutral: 0.05 }), level)).toBe('show');
    }
  });
  it('hides explicit images at every level', () => {
    for (const level of ['relaxed', 'balanced', 'strict'] as const) {
      expect(decide(p({ Porn: 0.9, Sexy: 0.1 }), level)).toBe('hide');
      expect(decide(p({ Hentai: 0.85, Drawing: 0.15 }), level)).toBe('hide');
    }
  });
  it('gets stricter step by step', () => {
    const revealing = p({ Sexy: 0.8, Neutral: 0.2 });
    expect(decide(revealing, 'relaxed')).toBe('show');
    expect(decide(revealing, 'balanced')).toBe('hide');
    const borderline = p({ Sexy: 0.3, Porn: 0.15, Neutral: 0.55 });
    expect(decide(borderline, 'balanced')).toBe('show');
    expect(decide(borderline, 'strict')).toBe('hide');
  });
  it('catches images the model splits between porn and hentai', () => {
    expect(decide(p({ Porn: 0.4, Hentai: 0.35, Neutral: 0.25 }), 'balanced')).toBe('hide');
  });
  it('only strict keeps images that could not be checked hidden', () => {
    expect(decide(null, 'relaxed')).toBe('show');
    expect(decide(null, 'balanced')).toBe('show');
    expect(decide(null, 'strict')).toBe('hold');
    expect(decide([], 'strict')).toBe('hold');
  });
  it('ignores bad numbers', () => {
    expect(decide(p({ Porn: Number.NaN, Neutral: 1 }), 'strict')).toBe('show');
  });
});
