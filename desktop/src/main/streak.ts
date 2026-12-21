export interface StreakSettings {
  startedAt: string;
  bestDays: number;
  history: { at: string; days: number; note?: string }[];
}

const DAY = 24 * 60 * 60 * 1000;

export function newStreak(now: Date): StreakSettings {
  return { startedAt: now.toISOString(), bestDays: 0, history: [] };
}

export function streakDays(streak: StreakSettings, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - Date.parse(streak.startedAt)) / DAY));
}

export function summarize(streak: StreakSettings, now: Date) {
  const days = streakDays(streak, now);
  return {
    startedAt: streak.startedAt,
    days,
    bestDays: Math.max(streak.bestDays, days),
    resets: streak.history.length,
  };
}

/** Starts a new streak. The old one is kept in the history: a slip is part of the journey, not the end of it. */
export function resetStreak(streak: StreakSettings, now: Date, note?: string): StreakSettings {
  const days = streakDays(streak, now);
  const entry = note && note.trim() ? { at: now.toISOString(), days, note: note.trim().slice(0, 500) } : { at: now.toISOString(), days };
  return {
    startedAt: now.toISOString(),
    bestDays: Math.max(streak.bestDays, days),
    history: [...streak.history, entry],
  };
}
