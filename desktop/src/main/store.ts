import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_REASONS, isLang, type Lang } from '../shared/i18n';
import { DEFAULT_PROVIDER_ID } from './providers';
import type { CloudSettings } from './cloud';
import type { LockSettings } from './lock';
import { newStreak, type StreakSettings } from './streak';

export interface Settings {
  version: 1;
  language: Lang;
  protection: { enabled: boolean; providerId: string; enabledAt?: string };
  lock: LockSettings;
  streak: StreakSettings;
  reasons: string[];
  blockedSites: string[];
  /** How often the background service repaired protection by itself. */
  repairs: { count: number; lastAt?: string };
  /** Partner alerts, when connected to a partner server. */
  cloud?: CloudSettings;
}

export function defaultSettings(now: Date, language: Lang = 'en'): Settings {
  return {
    version: 1,
    language,
    protection: { enabled: false, providerId: DEFAULT_PROVIDER_ID },
    lock: { mode: 'none', delayHours: 24 },
    streak: newStreak(now),
    reasons: [...DEFAULT_REASONS[language]],
    blockedSites: [],
    repairs: { count: 0 },
  };
}

/** Settings kept as one JSON file, written atomically so a crash never leaves half a file. */
export class SettingsStore {
  private settings: Settings;

  constructor(private readonly file: string, now = new Date(), private readonly defaultLanguage: Lang = 'en') {
    this.settings = this.load(now);
  }

  get(): Settings {
    return structuredClone(this.settings);
  }

  save(next: Settings): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    renameSync(tmp, this.file);
    this.settings = structuredClone(next);
  }

  private load(now: Date): Settings {
    if (!existsSync(this.file)) return defaultSettings(now, this.defaultLanguage);
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Settings>;
      const base = defaultSettings(now, isLang(parsed.language) ? parsed.language : this.defaultLanguage);
      return {
        ...base,
        ...parsed,
        protection: { ...base.protection, ...parsed.protection },
        lock: { ...base.lock, ...parsed.lock },
        streak: { ...base.streak, ...parsed.streak },
        repairs: { ...base.repairs, ...parsed.repairs },
        language: base.language,
        version: 1,
      };
    } catch {
      return defaultSettings(now, this.defaultLanguage);
    }
  }
}
