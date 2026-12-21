import type { Strictness } from './settings.js';

export type ImageClass = 'Drawing' | 'Hentai' | 'Neutral' | 'Porn' | 'Sexy';
export interface Prediction {
  className: ImageClass;
  probability: number;
}

/**
 * What a content script does with an element:
 * - show: the image was checked and is fine;
 * - hide: it was flagged;
 * - hold: it couldn't be checked and the settings say to keep it hidden.
 */
export type Verdict = 'show' | 'hide' | 'hold';

interface Limits {
  porn: number;
  hentai: number;
  /** Porn + Hentai together. */
  explicit: number;
  /** Revealing but not explicit; null means not hidden at this level. */
  sexy: number | null;
  /** Sexy + Porn together (catches borderline images the model splits between the two). */
  suggestive: number | null;
  /** Keep images that fail to load or decode hidden. */
  holdUnknown: boolean;
}

export const LIMITS: Record<Strictness, Limits> = {
  relaxed: { porn: 0.75, hentai: 0.75, explicit: 0.85, sexy: null, suggestive: null, holdUnknown: false },
  balanced: { porn: 0.5, hentai: 0.55, explicit: 0.6, sexy: 0.75, suggestive: 0.7, holdUnknown: false },
  strict: { porn: 0.25, hentai: 0.3, explicit: 0.35, sexy: 0.35, suggestive: 0.4, holdUnknown: true },
};

export function scores(predictions: readonly Prediction[]): Record<ImageClass, number> {
  const s: Record<ImageClass, number> = { Drawing: 0, Hentai: 0, Neutral: 0, Porn: 0, Sexy: 0 };
  for (const p of predictions) {
    if (p.className in s && Number.isFinite(p.probability)) s[p.className] = p.probability;
  }
  return s;
}

export function decide(predictions: readonly Prediction[] | null, strictness: Strictness): Verdict {
  const limits = LIMITS[strictness];
  if (!predictions || predictions.length === 0) return limits.holdUnknown ? 'hold' : 'show';
  const s = scores(predictions);
  if (s.Porn >= limits.porn || s.Hentai >= limits.hentai || s.Porn + s.Hentai >= limits.explicit) return 'hide';
  if (limits.sexy !== null && s.Sexy >= limits.sexy) return 'hide';
  if (limits.suggestive !== null && s.Sexy + s.Porn >= limits.suggestive) return 'hide';
  return 'show';
}

