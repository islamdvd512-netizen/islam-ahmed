import { DEFAULT_REASONS, isLang, locale, t, type Key, type Lang, type Params } from '../shared/i18n';
import type { AppState, CloudState, LockChange, Result } from '../shared/types';
import {
  checkApproval, CLOUD_ACTIONS, CloudClient, CloudError, fingerprint, MAX_QUEUE, normalizeServer,
  type CloudAction, type CloudEvent, type CloudEventKind, type CloudPartner, type CloudSettings, type Fetch, type ServerRequest,
} from './cloud';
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
  /** Called when there is something new for the partner server, so the owner can sync soon. */
  onCloudEvent?: () => void;
  /** For tests: how to reach the partner server. */
  fetch?: Fetch;
  /** App version reported to partners. */
  version?: string;
  /** Server offered when connecting. */
  defaultServer?: string;
}

/** Health problems as partners see them. */
const PROBLEM_EVENT: Record<HealthProblem['kind'], CloudEventKind> = {
  dns: 'dns', vpn: 'vpn', proxy: 'proxy', hosts: 'filter-removed', policy: 'filter-removed',
};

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
      cloud: s.cloud ? cloudState(s.cloud, this.now()) : undefined,
      defaultServer: this.options.defaultServer ?? '',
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
      const before = new Set((this.health?.problems ?? []).map((p) => `${p.kind}\t${p.params?.name ?? ''}`));
      const problems = evaluate(output, provider);
      this.health = { checkedAt: this.now().toISOString(), problems };
      // Tell partners about each problem when it first appears (the server also holds back repeats).
      const fresh = problems.filter((p) => !before.has(`${p.kind}\t${p.params?.name ?? ''}`));
      for (const p of fresh) {
        const name = p.kind === 'vpn' || p.kind === 'proxy' ? String(p.params?.name ?? '') : undefined;
        this.report(PROBLEM_EVENT[p.kind], name ? { name } : undefined);
      }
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
      const denied = this.checkAuth(s, partnerCode, 'remove-sites');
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
    const removed = s.blockedSites.filter((d) => !next.includes(d)).length;
    s.blockedSites = next;
    this.store.save(s);
    if (removed && s.protection.enabled) this.report('sites-removed', { count: removed });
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
    const wasOn = s.protection.enabled;
    s.protection = { enabled: true, providerId: provider.id, enabledAt: wasOn ? s.protection.enabledAt : this.now().toISOString() };
    this.store.save(s);
    if (!wasOn) this.report('protection-on');
    await this.checkHealth();
    return this.ok();
  }

  requestDisable(): Result {
    const s = this.store.get();
    if (s.lock.mode !== 'delay') return this.ok();
    const had = s.lock.pendingUntil;
    s.lock = requestDelay(s.lock, this.now());
    this.store.save(s);
    if (s.lock.pendingUntil !== had) this.report('disable-requested');
    return this.ok();
  }

  cancelDisable(): Result {
    const s = this.store.get();
    const had = Boolean(s.lock.pendingUntil);
    s.lock = consumeAuthorization(s.lock);
    this.store.save(s);
    if (had) this.report('disable-cancelled');
    return this.ok();
  }

  async disableProtection(partnerCode?: string): Promise<Result> {
    if (!isSupported(this.platform)) return this.fail('error.unsupported');
    const s = this.store.get();
    const denied = this.checkAuth(s, partnerCode, 'disable');
    if (denied) return denied;
    try {
      await this.run(buildDisableScript(this.platform));
    } catch (error) {
      return this.fail('error.disableFailed', { error: (error as Error).message });
    }
    const wasOn = s.protection.enabled;
    s.protection = { enabled: false, providerId: s.protection.providerId };
    s.lock = consumeAuthorization(s.lock);
    this.store.save(s);
    this.health = undefined;
    if (wasOn) this.report('protection-off');
    return this.ok();
  }

  setLock(change: LockChange, partnerCode?: string): Result {
    const s = this.store.get();
    const next = { mode: change.mode, delayHours: Number(change.delayHours ?? s.lock.delayHours), newPartnerCode: change.newPartnerCode };
    const invalid = validateLockChange(next, s.lock);
    if (invalid) return this.fail(invalid.key, invalid.params);
    const loosening = !isStrengthening(s.lock, next);
    if (loosening) {
      const denied = this.checkAuth(s, partnerCode, 'loosen-lock');
      if (denied) return denied;
    }
    s.lock = applyLockChange(s.lock, next);
    this.store.save(s);
    if (loosening) this.report('lock-loosened');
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
      const denied = this.checkAuth(s, partnerCode, 'remove-service');
      if (denied) return denied;
      s.lock = consumeAuthorization(s.lock);
    }
    this.store.save(s);
    this.report('service-removed');
    return this.ok();
  }

  /** A copy of all settings, handed back to the app when the background service is removed. */
  exportSettings(): Settings {
    return this.store.get();
  }

  // ---------- partner alerts ----------

  /** Queues an event for partners. Nothing happens unless the user connected a partner server. */
  private report(kind: CloudEventKind, params?: CloudEvent['params']): void {
    const s = this.store.get();
    if (!s.cloud) return;
    s.cloud.queue = [...s.cloud.queue, { kind, at: this.now().toISOString(), ...(params ? { params } : {}) }].slice(-MAX_QUEUE);
    this.store.save(s);
    this.options.onCloudEvent?.();
  }

  private client(cloud?: CloudSettings): CloudClient {
    return new CloudClient(cloud?.server ?? '', cloud?.token, this.options.fetch);
  }

  private cloudFail(error: unknown): Result {
    if (error instanceof CloudError) {
      if (error.code === 'network') return this.fail('error.cloudNetwork');
      if (error.status === 401) return this.fail('error.cloudSignedOut');
      return this.fail('error.cloud', { error: error.message });
    }
    return this.fail('error.cloud', { error: (error as Error).message });
  }

  /** Registers this computer with a partner server. */
  async cloudConnect(serverInput: string, deviceName: string): Promise<Result> {
    if (this.store.get().cloud) return this.fail('error.cloudConnected');
    const server = normalizeServer(String(serverInput ?? ''));
    if (!server) return this.fail('error.cloudServer');
    const name = String(deviceName ?? '').trim().slice(0, 60) || this.t('cloud.defaultName');
    try {
      const reg = await this.client({ server } as CloudSettings).call<{ deviceId: string; token: string }>('POST', '/v1/devices', {
        name, platform: this.platform, lang: this.language,
      });
      const s = this.store.get();
      s.cloud = { server, deviceId: reg.deviceId, token: reg.token, trusted: [], pending: [], queue: [], shareStreak: false };
      this.store.save(s);
    } catch (error) {
      return this.cloudFail(error);
    }
    return this.cloudSync();
  }

  async cloudInvite(): Promise<Result> {
    const cloud = this.store.get().cloud;
    if (!cloud) return this.fail('error.cloudNotConnected');
    try {
      const invite = await this.client(cloud).call<{ code: string; display: string; link: string; expiresAt: string }>('POST', '/v1/device/invites');
      const s = this.store.get();
      if (s.cloud) s.cloud.invite = invite;
      this.store.save(s);
    } catch (error) {
      return this.cloudFail(error);
    }
    return this.ok();
  }

  /**
   * Checks in: sends status and queued events, refreshes the partner list and looks for an answer
   * to an open approval request. Safe to call often.
   */
  async cloudSync(): Promise<Result> {
    let cloud = this.store.get().cloud;
    if (!cloud) return this.ok();
    const client = this.client(cloud);
    try {
      const s = this.store.get();
      const problems = [...new Set((this.health?.problems ?? []).map((p) => PROBLEM_EVENT[p.kind]))];
      await client.call('POST', '/v1/device/heartbeat', {
        protection: s.protection.enabled,
        lockMode: s.lock.mode,
        service: this.mode === 'service',
        problems,
        version: this.options.version ?? '',
        ...(cloud.shareStreak ? { streakDays: summarize(s.streak, this.now()).days } : {}),
      });

      // Send what's queued, oldest first, then drop exactly what was sent.
      while (cloud.queue.length) {
        const batch = cloud.queue.slice(0, 50);
        await client.call('POST', '/v1/device/events', { events: batch });
        const fresh = this.store.get();
        if (!fresh.cloud) return this.ok();
        fresh.cloud.queue = fresh.cloud.queue.slice(batch.length);
        this.store.save(fresh);
        cloud = fresh.cloud;
      }

      const { partners } = await client.call<{ partners: CloudPartner[] }>('GET', '/v1/device/partners');
      let request: ServerRequest | undefined;
      if (cloud.request && cloud.request.status === 'pending') {
        request = await client.call<ServerRequest>('GET', `/v1/device/requests/${encodeURIComponent(cloud.request.id)}`);
      }

      const fresh = this.store.get();
      if (!fresh.cloud) return this.ok();
      const c = fresh.cloud;
      const listed = new Map(partners.map((p) => [p.id, p]));
      const known = new Set([...c.trusted, ...c.pending].map((p) => p.id));
      // Invites work once: a partner we didn't know before means it was used.
      if (partners.some((p) => !known.has(p.id))) delete c.invite;
      // Partners who left stop being trusted. Names may change; keys may not.
      c.trusted = c.trusted.filter((p) => listed.get(p.id)?.publicKey === p.publicKey).map((p) => ({ ...p, name: listed.get(p.id)!.name }));
      c.pending = partners
        .filter((p) => !c.trusted.some((t) => t.id === p.id))
        .map((p) => ({ id: p.id, name: p.name, publicKey: p.publicKey, fingerprint: fingerprint(p.publicKey), since: p.since }));
      if (c.invite && Date.parse(c.invite.expiresAt) <= this.now().getTime()) delete c.invite;
      if (c.approval && Date.parse(c.approval.expiresAt) <= this.now().getTime()) delete c.approval;
      if (request && c.request && c.request.id === request.id) {
        c.request = { ...c.request, status: request.status };
        if (request.status === 'approved') {
          const checked = checkApproval(c, request, this.now());
          if ('partner' in checked) {
            c.approval = { action: request.action, expiresAt: checked.expiresAt, partnerName: checked.partner.name };
            delete c.request;
          } else {
            c.request = { ...c.request, status: `rejected-${checked.reason}` };
          }
        }
      }
      c.lastSyncAt = this.now().toISOString();
      delete c.lastError;
      this.store.save(fresh);
    } catch (error) {
      const fresh = this.store.get();
      if (fresh.cloud) {
        fresh.cloud.lastError = error instanceof CloudError && error.status === 401 ? 'signed-out' : error instanceof CloudError && error.code === 'network' ? 'network' : 'server';
        this.store.save(fresh);
      }
      return this.cloudFail(error);
    }
    return this.ok();
  }

  /**
   * Accepts approvals from a partner who joined. This adds a way to unlock, so it needs the
   * lock's permission like any loosening (a server can't quietly add a partner of its own).
   */
  async cloudTrust(partnerId: string, partnerCode?: string): Promise<Result> {
    const s = this.store.get();
    const partner = s.cloud?.pending.find((p) => p.id === partnerId);
    if (!s.cloud || !partner) return this.fail('error.cloudNoPartner');
    const denied = this.checkAuth(s, partnerCode, 'loosen-lock');
    if (denied) return denied;
    s.lock = consumeAuthorization(s.lock);
    s.cloud.trusted = [...s.cloud.trusted, { ...partner, fingerprint: fingerprint(partner.publicKey) }];
    s.cloud.pending = s.cloud.pending.filter((p) => p.id !== partnerId);
    delete s.cloud.invite;
    this.store.save(s);
    return this.ok();
  }

  /** Stops sharing with a partner. Loosens accountability, so it needs the lock; every partner is told. */
  async cloudRemovePartner(partnerId: string, partnerCode?: string): Promise<Result> {
    const s = this.store.get();
    if (!s.cloud) return this.fail('error.cloudNotConnected');
    const known = [...s.cloud.trusted, ...s.cloud.pending].some((p) => p.id === partnerId);
    if (!known) return this.fail('error.cloudNoPartner');
    const isTrusted = s.cloud.trusted.some((p) => p.id === partnerId);
    if (isTrusted) {
      const denied = this.checkAuth(s, partnerCode, 'loosen-lock');
      if (denied) return denied;
      s.lock = consumeAuthorization(s.lock);
    }
    try {
      await this.client(s.cloud).call('DELETE', `/v1/device/partners/${encodeURIComponent(partnerId)}`);
    } catch (error) {
      if (!(error instanceof CloudError && error.status === 404)) {
        this.store.save(s); // keep the used-up permission and cleared failures
        return this.cloudFail(error);
      }
    }
    s.cloud.trusted = s.cloud.trusted.filter((p) => p.id !== partnerId);
    s.cloud.pending = s.cloud.pending.filter((p) => p.id !== partnerId);
    this.store.save(s);
    return this.ok();
  }

  /** Leaves the partner server. Partners are told by the server before the device is deleted. */
  async cloudDisconnect(partnerCode?: string): Promise<Result> {
    const s = this.store.get();
    if (!s.cloud) return this.ok();
    if (s.cloud.trusted.length > 0 || s.protection.enabled) {
      const denied = this.checkAuth(s, partnerCode, 'loosen-lock');
      if (denied) return denied;
      s.lock = consumeAuthorization(s.lock);
    }
    try {
      await this.client(s.cloud).call('DELETE', '/v1/device');
    } catch (error) {
      if (!(error instanceof CloudError && error.status === 401)) {
        this.store.save(s);
        return this.cloudFail(error);
      }
    }
    delete s.cloud;
    this.store.save(s);
    return this.ok();
  }

  /** Asks trusted partners to approve one action. Their answer arrives with the next sync. */
  async cloudRequestApproval(action: string, reason: string): Promise<Result> {
    const cloud = this.store.get().cloud;
    if (!cloud) return this.fail('error.cloudNotConnected');
    if (!(CLOUD_ACTIONS as readonly string[]).includes(action)) return this.fail('error.cloudAction');
    if (cloud.trusted.length === 0) return this.fail('error.cloudNoTrusted');
    try {
      const request = await this.client(cloud).call<ServerRequest>('POST', '/v1/device/requests', {
        action, reason: String(reason ?? '').slice(0, 280),
      });
      const s = this.store.get();
      if (s.cloud) s.cloud.request = { id: request.id, action: request.action, createdAt: request.createdAt, status: request.status };
      this.store.save(s);
    } catch (error) {
      return this.cloudFail(error);
    }
    return this.ok();
  }

  async cloudCancelRequest(): Promise<Result> {
    const s = this.store.get();
    const request = s.cloud?.request;
    if (!s.cloud || !request) return this.ok();
    if (request.status === 'pending') {
      try {
        await this.client(s.cloud).call('POST', `/v1/device/requests/${encodeURIComponent(request.id)}/cancel`);
      } catch (error) {
        if (!(error instanceof CloudError && error.status === 404)) return this.cloudFail(error);
      }
    }
    delete s.cloud.request;
    this.store.save(s);
    return this.ok();
  }

  cloudShareStreak(share: boolean): Result {
    const s = this.store.get();
    if (!s.cloud) return this.fail('error.cloudNotConnected');
    s.cloud.shareStreak = share === true;
    this.store.save(s);
    return this.ok();
  }

  /**
   * The lock check, with a pause after too many wrong partner codes. Returns the failure, or
   * undefined when allowed. On success it clears the failure count in `s` (the caller saves `s`).
   */
  private checkAuth(s: Settings, partnerCode: string | undefined, action: CloudAction): Result | undefined {
    const now = this.now();
    // A partner's signed approval for exactly this action counts once, in any lock mode.
    const approval = s.cloud?.approval;
    if (approval && approval.action === action && Date.parse(approval.expiresAt) > now.getTime()) {
      if (s.cloud) delete s.cloud.approval;
      const { failedAttempts: _a, lockedUntil: _l, ...rest } = s.lock;
      s.lock = rest;
      return undefined;
    }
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
      if (attempts >= MAX_FAILED_ATTEMPTS) this.report('locked-out');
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

function cloudState(c: CloudSettings, now: Date): CloudState {
  const info = ({ id, name, fingerprint: fp, since }: CloudPartner) => ({ id, name, fingerprint: fp, since });
  return {
    server: c.server,
    trusted: c.trusted.map(info),
    pending: c.pending.map(info),
    invite: c.invite && Date.parse(c.invite.expiresAt) > now.getTime()
      ? { display: c.invite.display, link: c.invite.link, expiresAt: c.invite.expiresAt }
      : undefined,
    request: c.request ? { action: c.request.action, status: c.request.status, createdAt: c.request.createdAt } : undefined,
    approval: c.approval && Date.parse(c.approval.expiresAt) > now.getTime() ? { ...c.approval } : undefined,
    shareStreak: c.shareStreak,
    queued: c.queue.length,
    lastSyncAt: c.lastSyncAt,
    lastError: c.lastError,
  };
}
