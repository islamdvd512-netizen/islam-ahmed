import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_PROVIDER_ID } from './providers';
import type { LockSettings } from './lock';
import { newStreak, type StreakSettings } from './streak';

export interface Settings {
  version: 1;
  protection: { enabled: boolean; providerId: string; enabledAt?: string };
  lock: LockSettings;
  streak: StreakSettings;
  reasons: string[];
  blockedSites: string[];
}

export const DEFAULT_REASONS = [
  'I want to be fully present with the people I love.',
  'I want my mind clear and my time back.',
  'I am stronger than an urge. It always passes.',
];

export function defaultSettings(now: Date): Settings {
  return {
    version: 1,
    protection: { enabled: false, providerId: DEFAULT_PROVIDER_ID },
    lock: { mode: 'none', delayHours: 24 },
    streak: newStreak(now),
    reasons: [...DEFAULT_REASONS],
    blockedSites: [],
  };
}

/** Settings kept as one JSON file, written atomically so a crash never leaves half a file. */
export class SettingsStore {
  private settings: Settings;

  constructor(private readonly file: string, now = new Date()) {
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
    if (!existsSync(this.file)) return defaultSettings(now);
    try {
      const parsed = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Settings>;
      const base = defaultSettings(now);
      return {
        ...base,
        ...parsed,
        protection: { ...base.protection, ...parsed.protection },
        lock: { ...base.lock, ...parsed.lock },
        streak: { ...base.streak, ...parsed.streak },
        version: 1,
      };
    } catch {
      return defaultSettings(now);
    }
  }
}
