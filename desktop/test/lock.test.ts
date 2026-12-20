import { describe, expect, it } from 'vitest';
import {
  applyLockChange, authorize, consumeAuthorization, hashCode, isStrengthening,
  requestDelay, validateLockChange, verifyCode, type LockSettings,
} from '../src/main/lock';

const T0 = new Date('2026-01-01T10:00:00Z');
const hours = (h: number) => new Date(T0.getTime() + h * 3_600_000);

describe('partner code hashing', () => {
  it('verifies the right code and rejects others', () => {
    const stored = hashCode('trusted-123');
    expect(verifyCode('trusted-123', stored)).toBe(true);
    expect(verifyCode('trusted-124', stored)).toBe(false);
    expect(stored.hash).not.toContain('trusted');
  });
});

describe('authorize', () => {
  it('allows at once with no lock', () => {
    expect(authorize({ mode: 'none', delayHours: 24 }, T0)).toEqual({ ok: true });
  });

  it('needs a request, a wait, and confirms only within the window', () => {
    let lock: LockSettings = { mode: 'delay', delayHours: 24 };
    expect(authorize(lock, T0)).toMatchObject({ ok: false, code: 'delay-required' });
    lock = requestDelay(lock, T0);
    expect(authorize(lock, hours(23))).toMatchObject({ ok: false, code: 'delay-pending', availableAt: hours(24).toISOString() });
    expect(authorize(lock, hours(24))).toEqual({ ok: true });
    expect(authorize(lock, hours(48))).toEqual({ ok: true });
    expect(authorize(lock, hours(48.1))).toMatchObject({ ok: false, code: 'delay-required' });
  });

  it('does not restart a running wait when asked again', () => {
    const first = requestDelay({ mode: 'delay', delayHours: 24 }, T0);
    expect(requestDelay(first, hours(5))).toBe(first);
  });

  it('starts a new wait once the confirm window expired', () => {
    const first = requestDelay({ mode: 'delay', delayHours: 24 }, T0);
    const second = requestDelay(first, hours(60));
    expect(second.pendingUntil).toBe(hours(84).toISOString());
  });

  it('needs a new wait after the authorization was used', () => {
    const used = consumeAuthorization(requestDelay({ mode: 'delay', delayHours: 2 }, T0));
    expect(authorize(used, hours(3))).toMatchObject({ ok: false, code: 'delay-required' });
  });

  it('needs the partner code', () => {
    const lock: LockSettings = { mode: 'partner', delayHours: 24, partner: hashCode('secret-code') };
    expect(authorize(lock, T0)).toMatchObject({ ok: false, code: 'code-required' });
    expect(authorize(lock, T0, 'nope-nope')).toMatchObject({ ok: false, code: 'wrong-code' });
    expect(authorize(lock, T0, 'secret-code')).toEqual({ ok: true });
  });
});

describe('lock changes', () => {
  const none: LockSettings = { mode: 'none', delayHours: 24 };
  const delay: LockSettings = { mode: 'delay', delayHours: 24 };
  const partner: LockSettings = { mode: 'partner', delayHours: 24, partner: hashCode('secret-code') };

  it('lets a lock get stricter freely, but not looser', () => {
    expect(isStrengthening(none, { mode: 'delay', delayHours: 1 })).toBe(true);
    expect(isStrengthening(delay, { mode: 'partner', delayHours: 24, newPartnerCode: 'abcdef' })).toBe(true);
    expect(isStrengthening(delay, { mode: 'delay', delayHours: 48 })).toBe(true);
    expect(isStrengthening(delay, { mode: 'delay', delayHours: 2 })).toBe(false);
    expect(isStrengthening(partner, { mode: 'none', delayHours: 24 })).toBe(false);
    expect(isStrengthening(partner, { mode: 'partner', delayHours: 24, newPartnerCode: 'other-code' })).toBe(false);
  });

  it('validates input', () => {
    expect(validateLockChange({ mode: 'delay', delayHours: 0 }, none)).toEqual({ key: 'error.delayRange', params: { min: 1, max: 72 } });
    expect(validateLockChange({ mode: 'delay', delayHours: 100 }, none)).toMatchObject({ key: 'error.delayRange' });
    expect(validateLockChange({ mode: 'partner', delayHours: 24, newPartnerCode: '123' }, none)).toEqual({ key: 'error.codeLength', params: { min: 6 } });
    expect(validateLockChange({ mode: 'partner', delayHours: 24 }, partner)).toBeUndefined();
  });

  it('keeps the existing partner code when none is given', () => {
    const next = applyLockChange(partner, { mode: 'partner', delayHours: 24 });
    expect(next.partner).toEqual(partner.partner);
    expect(applyLockChange(partner, { mode: 'none', delayHours: 24 }).partner).toBeUndefined();
  });
});
