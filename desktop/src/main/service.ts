import { DEFAULT_REASONS, isLang, locale, t, type Key, type Lang, type Params } from '../shared/i18n';
import type { AppState, LockChange, Result } from '../shared/types';
import { buildDisableScript, buildEnableScript, isSupported, type Script } from './enforcement';
import {
  applyLockChange, authorize, consumeAuthorization, isStrengthening, LOCKOUT_MINUTES, MAX_FAILED_ATTEMPTS,
  pendingExpiresAt, requestDelay, validateLockChange, type AuthResult,
} from './lock';
import { evaluate, probeFor, type HealthProblem } from './health';
import { getProvider, PROVIDERS } from './providers';
import { MAX_BLOCKED_SITES, normalizeDomain, SITE_GROUPS } from './sites';
import type { Settings, SettingsStore } from './store';
import { resetStreak, summarize } from './streak';

type AuthFailure = Exclude<AuthResult, { ok: true }>;

/** All the app's decisions, separate from Electron so they can be tested. */
export type ProbeRunner = (file: string, args: string[]) => Promise<string>;

export interface ServiceOptions {
  /** 'service' inside the background service, which owns the settings; 'local' in the app itself. */
  mode?: 'local' | 'service';
  /** Called after protection was repaired by itself, with what had been wrong. */
  onRepair?: (problems: HealthProblem[]) => void;
}

export class SteadfastService {
  private health?: { checkedAt: string; problems: HealthProblem[] };
  private readonly mode: 'local' | 'service';

  constructor(
    private readonly store: SettingsStore,
    private readonly platform: string,
    private readonly run: (script: Script) => Promise<void>,
    private readonly now: () => Date = () => new Date(),
    private readonly probe?: ProbeRunner,
    private readonly options: ServiceOptions = {},
  ) {
    this.mode = options.mode ?? 'local';
  }

  get language(): Lang {
    return this.store.get().language;
  }

  /** Translates into the user's language. */
  t(key: Key, params?: Params): string {
    return t(this.language, key, params);
  }

  getState(): AppState {
    const s = this.store.get();
    return {
      language: s.language,
      platform: this.platform,
      supported: isSupported(this.platform),
      dryRun: process.env.STEADFAST_DRY_RUN === '1',
      protection: { ...s.protection },
      providers: PROVIDERS.map(({ id, name, description }) => ({ id, name, description })),
      lock: {
        mode: s.lock.mode,
        delayHours: s.lock.delayHours,
        pendingUntil: s.lock.pendingUntil,
        pendingExpiresAt: pendingExpiresAt(s.lock),
        hasPartnerCode: Boolean(s.lock.partner),
      },
      streak: summarize(s.streak, this.now()),
      reasons: [...s.reasons],
      background: { mode: this.mode, repairs: s.repairs.count, lastRepairAt: s.repairs.lastAt, installable: false },
      blockedSites: [...s.blockedSites],
      siteGroups: SITE_GROUPS.map((g) => ({ ...g, domains: [...g.domains] })),
      health: s.protection.enabled && this.health
        ? { checkedAt: this.health.checkedAt, problems: this.health.problems.map((p) => ({ kind: p.kind, fixable: p.fixable, message: t(s.language, p.key, p.params) })) }
        : undefined,
    };
  }

  /** Runs the watchdog. Returns the problems found (empty when all is well, or when protection is off). */
  async checkHealth(): Promise<Result> {
    const s = this.store.get();
    const provider = getProvider(s.protection.providerId);
    if (!s.protection.enabled || !provider || !isSupported(this.platform) || !this.probe) {
      this.health = undefined;
      return this.ok();
    }
    try {
      const { file, args } = probeFor(this.platform);
      const output = await this.probe(file, args);
      this.health = { checkedAt: this.now().toISOString(), problems: evaluate(output, provider) };
    } catch (error) {
      return this.fail('error.checkFailed', { error: (error as Error).message });
    }
    return this.ok();
  }

  /** Replaces the block list. Adding is always allowed; removing a site needs the lock's permission. */
  async setBlockedSites(input: string[], partnerCode?: string): Promise<Result> {
    if (!Array.isArray(input)) return this.fail('error.sitesList');
    const next: string[] = [];
    const invalid: string[] = [];
    for (const raw of input) {
      if (!String(raw).trim()) continue;
      const d = normalizeDomain(raw);
      if (d) { if (!next.includes(d)) next.push(d); } else invalid.push(String(raw).trim().slice(0, 60));
    }
    if (invalid.length) return this.fail('error.notDomains', { list: invalid.slice(0, 5).join(', ') });
    if (next.length > MAX_BLOCKED_SITES) return this.fail('error.tooManySites', { max: MAX_BLOCKED_SITES });

    const s = this.store.get();
    const removing = s.blockedSites.some((d) => !next.includes(d));
    if (removing && s.protection.enabled) {
      const denied = this.checkAuth(s, partnerCode);
      if (denied) return denied;
    }
    if (s.protection.enabled) {
      const provider = getProvider(s.protection.providerId);
      if (provider && isSupported(this.platform)) {
        try {
          await this.run(buildEnableScript(this.platform, provider, next));
        } catch (error) {
          return this.fail('error.sitesFailed', { error: (error as Error).message });
        }
      }
      if (removing) s.lock = consumeAuthorization(s.lock);
    }
    s.blockedSites = next;
    this.store.save(s);
    return this.ok();
  }

  async enableProtection(providerId: string): Promise<Result> {
    const provider = getProvider(providerId);
    if (!provider) return this.fail('error.unknownFilter');
    if (!isSupported(this.platform)) return this.fail('error.unsupported');
    const s = this.store.get();
    try {
      await this.run(buildEnableScript(this.platform, provider, s.blockedSites));
    } catch (error) {
      return this.fail('error.enableFailed', { error: (error as Error).message });
    }
    s.protection = { enabled: true, providerId: provider.id, enabledAt: s.protection.enabled ? s.protection.enabledAt : this.now().toISOString() };
    this.store.save(s);
    await this.checkHealth();
    return this.ok();
  }

  requestDisable(): Result {
    const s = this.store.get();
    if (s.lock.mode !== 'delay') return this.ok();
    s.lock = requestDelay(s.lock, this.now());
    this.store.save(s);
    return this.ok();
  }

  cancelDisable(): Result {
    const s = this.store.get();
    s.lock = consumeAuthorization(s.lock);
    this.store.save(s);
    return this.ok();
  }

  async disableProtection(partnerCode?: string): Promise<Result> {
    if (!isSupported(this.platform)) return this.fail('error.unsupported');
    const s = this.store.get();
    const denied = this.checkAuth(s, partnerCode);
    if (denied) return denied;
    try {
      await this.run(buildDisableScript(this.platform));
    } catch (error) {
      return this.fail('error.disableFailed', { error: (error as Error).message });
    }
    s.protection = { enabled: false, providerId: s.protection.providerId };
    s.lock = consumeAuthorization(s.lock);
    this.store.save(s);
    this.health = undefined;
    return this.ok();
  }

  setLock(change: LockChange, partnerCode?: string): Result {
    const s = this.store.get();
    const next = { mode: change.mode, delayHours: Number(change.delayHours ?? s.lock.delayHours), newPartnerCode: change.newPartnerCode };
    const invalid = validateLockChange(next, s.lock);
    if (invalid) return this.fail(invalid.key, invalid.params);
    if (!isStrengthening(s.lock, next)) {
      const denied = this.checkAuth(s, partnerCode);
      if (denied) return denied;
    }
    s.lock = applyLockChange(s.lock, next);
    this.store.save(s);
    return this.ok();
  }

  resetStreak(note?: string): Result {
    const s = this.store.get();
    s.streak = resetStreak(s.streak, this.now(), typeof note === 'string' ? note : undefined);
    this.store.save(s);
    return this.ok();
  }

  setReasons(reasons: string[]): Result {
    if (!Array.isArray(reasons)) return this.fail('error.reasonsList');
    const s: Settings = this.store.get();
    s.reasons = reasons.map((r) => String(r).trim().slice(0, 300)).filter(Boolean).slice(0, 20);
    this.store.save(s);
    return this.ok();
  }

  /** Switches the language. Reasons the user never changed follow the new language. */
  setLanguage(language: unknown): Result {
    if (!isLang(language)) return this.fail('error.language');
    const s = this.store.get();
    const untouched = s.reasons.length === DEFAULT_REASONS[s.language].length
      && s.reasons.every((r, i) => r === DEFAULT_REASONS[s.language][i]);
    if (untouched) s.reasons = [...DEFAULT_REASONS[language]];
    s.language = language;
    this.store.save(s);
    return this.ok();
  }

  /**
   * Background service only: checks protection and, if something fixable is wrong, re-applies it
   * without asking anyone. Returns true when it repaired something.
   */
  async selfHeal(): Promise<boolean> {
    await this.checkHealth();
    const s = this.store.get();
    const provider = getProvider(s.protection.providerId);
    const problems = this.health?.problems ?? [];
    if (!s.protection.enabled || !provider || !isSupported(this.platform) || !problems.some((p) => p.fixable)) return false;
    try {
      await this.run(buildEnableScript(this.platform, provider, s.blockedSites));
    } catch {
      return false;
    }
    const fresh = this.store.get();
    fresh.repairs = { count: fresh.repairs.count + 1, lastAt: this.now().toISOString() };
    this.store.save(fresh);
    this.options.onRepair?.(problems);
    await this.checkHealth();
    return true;
  }

  /** Background service only: may the service be removed now? Needs the lock while protection is on. */
  authorizeRemoval(partnerCode?: string): Result {
    if (this.mode !== 'service') return this.fail('error.notService');
    const s = this.store.get();
    if (s.protection.enabled) {
      const denied = this.checkAuth(s, partnerCode);
      if (denied) return denied;
      s.lock = consumeAuthorization(s.lock);
    }
    this.store.save(s);
    return this.ok();
  }

  /** A copy of all settings, handed back to the app when the background service is removed. */
  exportSettings(): Settings {
    return this.store.get();
  }

  /**
   * The lock check, with a pause after too many wrong partner codes. Returns the failure, or
   * undefined when allowed. On success it clears the failure count in `s` (the caller saves `s`).
   */
  private checkAuth(s: Settings, partnerCode?: string): Result | undefined {
    const now = this.now();
    if (s.lock.mode === 'partner' && s.lock.lockedUntil && Date.parse(s.lock.lockedUntil) > now.getTime()) {
      const time = new Date(s.lock.lockedUntil).toLocaleTimeString(locale(this.language), { hour: '2-digit', minute: '2-digit' });
      return { ok: false, error: this.t('error.tooManyAttempts', { time }), code: 'too-many-attempts', availableAt: s.lock.lockedUntil, state: this.getState() };
    }
    const auth = authorize(s.lock, now, partnerCode);
    if (auth.ok) {
      const { failedAttempts: _a, lockedUntil: _l, ...rest } = s.lock;
      s.lock = rest;
      return undefined;
    }
    if (auth.code === 'wrong-code') {
      const attempts = (s.lock.failedAttempts ?? 0) + 1;
      s.lock = attempts >= MAX_FAILED_ATTEMPTS
        ? { ...s.lock, failedAttempts: 0, lockedUntil: new Date(now.getTime() + LOCKOUT_MINUTES * 60_000).toISOString() }
        : { ...s.lock, failedAttempts: attempts };
      this.store.save(s);
    }
    return this.authFail(auth);
  }

  private ok(): Result {
    return { ok: true, state: this.getState() };
  }

  private fail(key: Key, params?: Params): Result {
    return { ok: false, error: this.t(key, params), state: this.getState() };
  }

  private authFail(auth: AuthFailure): Result {
    return { ok: false, error: this.t(`error.${auth.code}`), code: auth.code, availableAt: auth.availableAt, state: this.getState() };
  }
}
