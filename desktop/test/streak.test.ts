import { describe, expect, it } from 'vitest';
import { newStreak, resetStreak, summarize } from '../src/main/streak';

const T0 = new Date('2026-01-01T10:00:00Z');
const days = (d: number) => new Date(T0.getTime() + d * 86_400_000);

describe('streak', () => {
  it('counts whole days', () => {
    const s = newStreak(T0);
    expect(summarize(s, days(0.9)).days).toBe(0);
    expect(summarize(s, days(3)).days).toBe(3);
  });

  it('keeps the best streak and history across a reset', () => {
    let s = newStreak(T0);
    s = resetStreak(s, days(10), '  late night, phone in bed  ');
    expect(summarize(s, days(12))).toMatchObject({ days: 2, bestDays: 10, resets: 1 });
    expect(s.history[0]).toMatchObject({ days: 10, note: 'late night, phone in bed' });
    s = resetStreak(s, days(13));
    expect(summarize(s, days(13))).toMatchObject({ days: 0, bestDays: 10, resets: 2 });
    expect(s.history[1]).not.toHaveProperty('note');
  });
});
