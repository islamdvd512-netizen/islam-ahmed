import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Key, Params } from '../shared/i18n';
import type { LockMode } from '../shared/types';

/**
 * The lock decides who may weaken protection (turn it off, or loosen the lock itself).
 *  - none:    the user may do it at once.
 *  - delay:   the user asks, waits `delayHours`, then has a window to confirm.
 *  - partner: a code known only to a trusted person is needed.
 */
export interface LockSettings {
  mode: LockMode;
  delayHours: number;
  pendingUntil?: string;
  partner?: { salt: string; hash: string };
  /** Wrong partner codes in a row, and until when entering codes is paused. */
  failedAttempts?: number;
  lockedUntil?: string;
}

/** After this many wrong partner codes, entering codes pauses for LOCKOUT_MINUTES. */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;

export const MIN_PARTNER_CODE_LENGTH = 6;
export const MIN_DELAY_HOURS = 1;
export const MAX_DELAY_HOURS = 72;
/** How long a delayed turn-off stays available once the wait is over. */
export const CONFIRM_WINDOW_HOURS = 24;

const HOUR = 60 * 60 * 1000;

export type AuthResult =
  | { ok: true }
  | {
      ok: false;
      code: 'code-required' | 'wrong-code' | 'delay-required' | 'delay-pending';
      availableAt?: string;
    };

export function hashCode(code: string): { salt: string; hash: string } {
  const salt = randomBytes(16).toString('hex');
  return { salt, hash: scryptSync(code, salt, 32).toString('hex') };
}

export function verifyCode(code: string, stored: { salt: string; hash: string }): boolean {
  const actual = scryptSync(code, stored.salt, 32);
  const expected = Buffer.from(stored.hash, 'hex');
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}

export function pendingExpiresAt(lock: LockSettings): string | undefined {
  if (!lock.pendingUntil) return undefined;
  return new Date(Date.parse(lock.pendingUntil) + CONFIRM_WINDOW_HOURS * HOUR).toISOString();
}

/** Whether the user may weaken protection right now. */
export function authorize(lock: LockSettings, now: Date, partnerCode?: string): AuthResult {
  switch (lock.mode) {
    case 'none':
      return { ok: true };
    case 'delay': {
      if (!lock.pendingUntil) return { ok: false, code: 'delay-required' };
      const from = Date.parse(lock.pendingUntil);
      const until = from + CONFIRM_WINDOW_HOURS * HOUR;
      if (now.getTime() < from) return { ok: false, code: 'delay-pending', availableAt: lock.pendingUntil };
      if (now.getTime() > until) return { ok: false, code: 'delay-required' };
      return { ok: true };
    }
    case 'partner': {
      if (!lock.partner) return { ok: true }; // No code was ever set: nothing to check against.
      if (!partnerCode) return { ok: false, code: 'code-required' };
      return verifyCode(partnerCode, lock.partner) ? { ok: true } : { ok: false, code: 'wrong-code' };
    }
  }
}

/** Starts the waiting period of the delay lock. Keeps a request that is still running. */
export function requestDelay(lock: LockSettings, now: Date): LockSettings {
  if (lock.mode !== 'delay') return lock;
  const auth = authorize(lock, now);
  if (lock.pendingUntil && (auth.ok || (!auth.ok && auth.code === 'delay-pending'))) return lock;
  return { ...lock, pendingUntil: new Date(now.getTime() + lock.delayHours * HOUR).toISOString() };
}

/** After a weakening action is done, a delay lock needs a new wait next time. */
export function consumeAuthorization(lock: LockSettings): LockSettings {
  const { pendingUntil: _used, ...rest } = lock;
  return rest;
}

const STRENGTH: Record<LockMode, number> = { none: 0, delay: 1, partner: 2 };

/** True when the new lock is at least as strict as the current one, so no authorization is needed. */
export function isStrengthening(current: LockSettings, next: { mode: LockMode; delayHours: number; newPartnerCode?: string }): boolean {
  if (STRENGTH[next.mode] !== STRENGTH[current.mode]) return STRENGTH[next.mode] > STRENGTH[current.mode];
  if (next.mode === 'delay') return next.delayHours >= current.delayHours;
  if (next.mode === 'partner') return !current.partner; // Replacing an existing code needs the old one.
  return true;
}

export function validateLockChange(next: { mode: LockMode; delayHours: number; newPartnerCode?: string }, current: LockSettings): { key: Key; params?: Params } | undefined {
  if (!['none', 'delay', 'partner'].includes(next.mode)) return { key: 'error.lockType' };
  if (next.mode === 'delay' && (!Number.isFinite(next.delayHours) || next.delayHours < MIN_DELAY_HOURS || next.delayHours > MAX_DELAY_HOURS)) {
    return { key: 'error.delayRange', params: { min: MIN_DELAY_HOURS, max: MAX_DELAY_HOURS } };
  }
  if (next.mode === 'partner') {
    const code = next.newPartnerCode;
    if (code === undefined && current.mode === 'partner' && current.partner) return undefined; // Keep the existing code.
    if (!code || code.length < MIN_PARTNER_CODE_LENGTH) {
      return { key: 'error.codeLength', params: { min: MIN_PARTNER_CODE_LENGTH } };
    }
  }
  return undefined;
}

export function applyLockChange(current: LockSettings, next: { mode: LockMode; delayHours: number; newPartnerCode?: string }): LockSettings {
  const result: LockSettings = { mode: next.mode, delayHours: next.mode === 'delay' ? next.delayHours : current.delayHours };
  if (next.mode === 'partner') {
    result.partner = next.newPartnerCode ? hashCode(next.newPartnerCode) : current.partner;
  }
  return result;
}
