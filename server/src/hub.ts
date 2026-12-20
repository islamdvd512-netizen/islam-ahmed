import {
  type Action,
  type AlertKind,
  type AlertParams,
  type DeviceEvent,
  SEVERITY,
  type Severity,
  cleanParams,
  isAction,
  isDeviceEvent,
} from './alerts.js';
import { type Db, tx } from './db.js';
import {
  approvalMessage,
  fingerprint,
  hashSecret,
  isPublicKey,
  joinMessage,
  newId,
  newInviteCode,
  newToken,
  normalizeInviteCode,
  verifySignature,
} from './ids.js';

const HOUR = 3_600_000;
const MINUTE = 60_000;

export const LIMITS = {
  partnersPerDevice: 5,
  devicesPerPartner: 20,
  activeInvites: 5,
  inviteHours: 24,
  requestHours: 24,
  approvalMaxMinutes: 24 * 60,
  eventsPerBatch: 50,
  /** The same alert again within this time is stored but doesn't buzz anyone's phone. */
  quietMinutes: 10,
  offlineHours: { min: 2, max: 168, default: 24 },
  alertsPage: 100,
};

export const LANGS = ['en', 'ar'] as const;
export type Lang = (typeof LANGS)[number];
const PLATFORMS = ['win32', 'darwin', 'linux', 'android', 'ios'] as const;
const LOCK_MODES = ['none', 'delay', 'partner'] as const;
const PROBLEMS = ['dns', 'vpn', 'proxy', 'filter-removed'] as const;

export class HubError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface DeviceRow {
  id: string;
  name: string;
  platform: string;
  lang: Lang;
  createdAt: number;
  lastSeen: number | null;
  status: DeviceStatus | null;
  offlineSince: number | null;
}

export interface PartnerRow {
  id: string;
  name: string;
  publicKey: string;
  lang: Lang;
  createdAt: number;
}

export interface DeviceStatus {
  protection: boolean;
  lockMode: (typeof LOCK_MODES)[number];
  service: boolean;
  problems: (typeof PROBLEMS)[number][];
  version: string;
  streakDays?: number;
}

export interface Alert {
  id: number;
  deviceId: string;
  deviceName: string;
  kind: AlertKind;
  severity: Severity;
  params: AlertParams;
  at: string;
}

export interface PushMessage {
  alert: Alert;
}

/** Delivers alerts to partners' phones. The server works without one (alerts still show on the dashboard). */
export interface Notifier {
  notify(partnerIds: string[], message: PushMessage): Promise<void> | void;
}

export interface RequestView {
  id: string;
  deviceId: string;
  action: Action;
  reason: string;
  status: 'pending' | 'approved' | 'denied' | 'cancelled' | 'expired';
  createdAt: string;
  expiresAt: string;
  decidedBy?: string;
  approval?: { partnerId: string; expiresAt: string; signature: string };
}

const iso = (ms: number) => new Date(ms).toISOString();
const str = (v: unknown) => (v === null || v === undefined ? null : String(v));
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

function cleanText(value: unknown, max: number, fallback?: string): string {
  if (typeof value !== 'string') {
    if (fallback !== undefined) return fallback;
    throw new HubError(400, 'invalid', 'Text expected.');
  }
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  if (!text) {
    if (fallback !== undefined) return fallback;
    throw new HubError(400, 'invalid', 'Text is empty.');
  }
  return text;
}

function cleanLang(value: unknown): Lang {
  return (LANGS as readonly unknown[]).includes(value) ? (value as Lang) : 'en';
}

export function cleanStatus(raw: unknown): DeviceStatus {
  if (!raw || typeof raw !== 'object') throw new HubError(400, 'invalid', 'Status expected.');
  const r = raw as Record<string, unknown>;
  const status: DeviceStatus = {
    protection: r.protection === true,
    lockMode: (LOCK_MODES as readonly unknown[]).includes(r.lockMode) ? (r.lockMode as DeviceStatus['lockMode']) : 'none',
    service: r.service === true,
    problems: Array.isArray(r.problems)
      ? [...new Set(r.problems.filter((p): p is DeviceStatus['problems'][number] => (PROBLEMS as readonly unknown[]).includes(p)))]
      : [],
    version: typeof r.version === 'string' ? r.version.replace(/[^0-9A-Za-z.+-]/g, '').slice(0, 24) : '',
  };
  if (typeof r.streakDays === 'number' && Number.isInteger(r.streakDays) && r.streakDays >= 0 && r.streakDays < 100000) {
    status.streakDays = r.streakDays;
  }
  return status;
}

export class Hub {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
    private notifier?: Notifier,
  ) {}

  setNotifier(notifier: Notifier): void {
    this.notifier = notifier;
  }

  // ---------- identities ----------

  registerDevice(input: { name?: unknown; platform?: unknown; lang?: unknown }): { deviceId: string; token: string } {
    const platform = (PLATFORMS as readonly unknown[]).includes(input.platform) ? String(input.platform) : null;
    if (!platform) throw new HubError(400, 'invalid', 'Unknown platform.');
    const id = newId('dev');
    const token = newToken();
    const t = this.now();
    this.db
      .prepare('INSERT INTO devices (id, token_hash, name, platform, lang, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, hashSecret(token), cleanText(input.name, 60, 'Computer'), platform, cleanLang(input.lang), t, t);
    return { deviceId: id, token };
  }

  deviceByToken(token: string): DeviceRow | null {
    const row = this.db.prepare('SELECT * FROM devices WHERE token_hash = ?').get(hashSecret(token));
    return row ? this.mapDevice(row) : null;
  }

  partnerByToken(token: string): PartnerRow | null {
    const row = this.db.prepare('SELECT * FROM partners WHERE token_hash = ?').get(hashSecret(token));
    return row ? this.mapPartner(row) : null;
  }

  updateDevice(device: DeviceRow, input: { name?: unknown; lang?: unknown }): void {
    this.db
      .prepare('UPDATE devices SET name = ?, lang = ? WHERE id = ?')
      .run(cleanText(input.name, 60, device.name), input.lang === undefined ? device.lang : cleanLang(input.lang), device.id);
  }

  /** The user deleted their account on this device. Partners are told first. */
  deleteDevice(device: DeviceRow): void {
    const alert = this.addAlert(device, 'device-removed', {}, { push: false });
    const partners = this.partnerIdsOf(device.id);
    this.db.prepare('DELETE FROM devices WHERE id = ?').run(device.id);
    void this.push(partners, alert);
  }

  // ---------- pairing ----------

  createInvite(device: DeviceRow): { code: string; expiresAt: string } {
    const t = this.now();
    return tx(this.db, () => {
      this.db.prepare('DELETE FROM invites WHERE expires_at <= ?').run(t);
      const active = Number(this.db.prepare('SELECT COUNT(*) AS n FROM invites WHERE device_id = ?').get(device.id)?.n ?? 0);
      if (active >= LIMITS.activeInvites) throw new HubError(429, 'too-many-invites', 'Too many open invites. Use one or wait a day.');
      if (this.partnerIdsOf(device.id).length >= LIMITS.partnersPerDevice) {
        throw new HubError(409, 'too-many-partners', `A device can have at most ${LIMITS.partnersPerDevice} partners.`);
      }
      const code = newInviteCode();
      const expires = t + LIMITS.inviteHours * HOUR;
      this.db.prepare('INSERT INTO invites (code_hash, device_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(hashSecret(code), device.id, t, expires);
      return { code, expiresAt: iso(expires) };
    });
  }

  /**
   * A partner accepts an invite. New partners bring the public half of a key made in their browser,
   * which signs their approvals; the private half never leaves their phone.
   */
  join(
    input: { code?: unknown; name?: unknown; publicKey?: unknown; proof?: unknown; lang?: unknown },
    existing: PartnerRow | null,
  ): { partner: PartnerRow; token?: string; device: { id: string; name: string } } {
    const code = typeof input.code === 'string' ? normalizeInviteCode(input.code) : null;
    if (!code) throw new HubError(400, 'bad-code', 'That invite code is not valid.');
    const t = this.now();
    let deviceRow: DeviceRow | undefined;
    const created = tx(this.db, () => {
      const invite = this.db.prepare('SELECT device_id, expires_at FROM invites WHERE code_hash = ?').get(hashSecret(code));
      if (!invite || Number(invite.expires_at) <= t) throw new HubError(404, 'bad-code', 'That invite code is not valid or has expired.');
      const row = this.db.prepare('SELECT * FROM devices WHERE id = ?').get(String(invite.device_id));
      if (!row) throw new HubError(404, 'bad-code', 'That invite code is not valid or has expired.');
      const device = this.mapDevice(row);
      deviceRow = device;

      let partner = existing;
      let token: string | undefined;
      if (!partner) {
        if (!isPublicKey(input.publicKey) || typeof input.proof !== 'string' || !verifySignature(input.publicKey, joinMessage(code), input.proof)) {
          throw new HubError(400, 'invalid', 'A signing key is needed.');
        }
        token = newToken();
        partner = {
          id: newId('par'),
          name: cleanText(input.name, 60),
          publicKey: input.publicKey,
          lang: cleanLang(input.lang),
          createdAt: t,
        };
        this.db
          .prepare('INSERT INTO partners (id, token_hash, name, public_key, lang, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(partner.id, hashSecret(token), partner.name, partner.publicKey, partner.lang, t);
      }
      const already = this.db.prepare('SELECT 1 FROM links WHERE device_id = ? AND partner_id = ?').get(device.id, partner.id);
      if (!already) {
        if (this.partnerIdsOf(device.id).length >= LIMITS.partnersPerDevice) {
          throw new HubError(409, 'too-many-partners', `A device can have at most ${LIMITS.partnersPerDevice} partners.`);
        }
        const count = Number(this.db.prepare('SELECT COUNT(*) AS n FROM links WHERE partner_id = ?').get(partner.id)?.n ?? 0);
        if (count >= LIMITS.devicesPerPartner) throw new HubError(409, 'too-many-devices', 'You are already a partner on too many devices.');
        this.db
        const lastAlert = Number(this.db.prepare('SELECT COALESCE(MAX(id), 0) AS id FROM alerts WHERE device_id = ?').get(device.id)?.id ?? 0);
        this.db
          .prepare('INSERT INTO links (device_id, partner_id, created_at, offline_hours, alerts_after) VALUES (?, ?, ?, ?, ?)')
          .run(device.id, partner.id, t, LIMITS.offlineHours.default, lastAlert);
      }
      this.db.prepare('DELETE FROM invites WHERE code_hash = ?').run(hashSecret(code));
      return { partner, token, device: { id: device.id, name: device.name } };
    });
    if (deviceRow) this.addAlert(deviceRow, 'paired', { name: created.partner.name });
    return created;
  }

  devicePartners(device: DeviceRow): { id: string; name: string; publicKey: string; fingerprint: string; since: string }[] {
    return this.db
      .prepare(
        'SELECT p.id, p.name, p.public_key, l.created_at FROM links l JOIN partners p ON p.id = l.partner_id WHERE l.device_id = ? ORDER BY l.created_at',
      )
      .all(device.id)
      .map((r) => ({
        id: String(r.id),
        name: String(r.name),
        publicKey: String(r.public_key),
        fingerprint: fingerprint(String(r.public_key)),
        since: iso(Number(r.created_at)),
      }));
  }

  /** The device stops sharing with a partner. Every partner, the removed one included, hears about it. */
  removePartner(device: DeviceRow, partnerId: string): void {
    const partners = this.partnerIdsOf(device.id);
    if (!partners.includes(partnerId)) throw new HubError(404, 'not-found', 'No such partner.');
    const name = String(this.db.prepare('SELECT name FROM partners WHERE id = ?').get(partnerId)?.name ?? '');
    const alert = this.addAlert(device, 'partner-left', { name }, { push: false });
    this.db.prepare('DELETE FROM links WHERE device_id = ? AND partner_id = ?').run(device.id, partnerId);
    void this.push(partners, alert);
  }

  /** The partner stops being a partner for a device. */
  leave(partner: PartnerRow, deviceId: string): void {
    const device = this.linkedDevice(partner, deviceId);
    this.db.prepare('DELETE FROM links WHERE device_id = ? AND partner_id = ?').run(device.id, partner.id);
    this.addAlert(device, 'partner-left', { name: partner.name });
  }

  // ---------- device reports ----------

  heartbeat(device: DeviceRow, rawStatus: unknown): { serverTime: string } {
    const status = cleanStatus(rawStatus);
    const t = this.now();
    let told: string[] = [];
    tx(this.db, () => {
      if (device.offlineSince !== null) {
        told = this.db
          .prepare('SELECT partner_id FROM links WHERE device_id = ? AND offline_notified = 1')
          .all(device.id)
          .map((r) => String(r.partner_id));
        this.db.prepare('UPDATE links SET offline_notified = 0 WHERE device_id = ?').run(device.id);
      }
      this.db.prepare('UPDATE devices SET last_seen = ?, status = ?, offline_since = NULL WHERE id = ?').run(t, JSON.stringify(status), device.id);
    });
    if (device.offlineSince !== null) {
      const hours = Math.round((t - device.offlineSince) / HOUR);
      const alert = this.addAlert(device, 'online', { hours }, { push: false });
      // Only the partners who were told it went quiet need to hear it's back.
      void this.push(told, alert);
    }
    return { serverTime: iso(t) };
  }

  /** Events the device noticed, possibly queued while it was offline. Returns how many were taken. */
  report(device: DeviceRow, events: unknown): { accepted: number } {
    if (!Array.isArray(events) || events.length > LIMITS.eventsPerBatch) throw new HubError(400, 'invalid', 'A list of up to 50 events is expected.');
    const t = this.now();
    let accepted = 0;
    for (const raw of events) {
      if (!raw || typeof raw !== 'object') continue;
      const e = raw as Record<string, unknown>;
      if (!isDeviceEvent(e.kind)) continue;
      let at = typeof e.at === 'string' ? Date.parse(e.at) : NaN;
      // Clocks drift; events from the future or older than 30 days get the arrival time.
      if (!Number.isFinite(at) || at > t + 5 * MINUTE || at < t - 30 * 24 * HOUR) at = t;
      this.addAlert(device, e.kind as DeviceEvent, cleanParams(e.params), { at, push: at > t - 7 * 24 * HOUR });
      accepted++;
    }
    this.db.prepare('UPDATE devices SET last_seen = ? WHERE id = ?').run(t, device.id);
    return { accepted };
  }

  // ---------- remote approval ----------

  createRequest(device: DeviceRow, input: { action?: unknown; reason?: unknown }): RequestView {
    if (!isAction(input.action)) throw new HubError(400, 'invalid', 'Unknown action.');
    if (this.partnerIdsOf(device.id).length === 0) throw new HubError(409, 'no-partner', 'There is no partner to ask.');
    const t = this.now();
    this.expireRequests(t);
    const open = this.db.prepare("SELECT * FROM requests WHERE device_id = ? AND action = ? AND status = 'pending'").get(device.id, input.action);
    if (open) return this.mapRequest(open);
    const id = newId('req');
    const reason = cleanText(input.reason, 280, '');
    this.db
      .prepare("INSERT INTO requests (id, device_id, action, reason, created_at, expires_at, status) VALUES (?, ?, ?, ?, ?, ?, 'pending')")
      .run(id, device.id, input.action, reason, t, t + LIMITS.requestHours * HOUR);
    this.addAlert(device, 'request', { action: input.action, requestId: id, ...(reason ? { reason } : {}) });
    return this.mapRequest(this.db.prepare('SELECT * FROM requests WHERE id = ?').get(id)!);
  }

  getRequest(device: DeviceRow, id: string): RequestView {
    this.expireRequests(this.now());
    const row = this.db.prepare('SELECT * FROM requests WHERE id = ? AND device_id = ?').get(id, device.id);
    if (!row) throw new HubError(404, 'not-found', 'No such request.');
    return this.mapRequest(row);
  }

  cancelRequest(device: DeviceRow, id: string): RequestView {
    const request = this.getRequest(device, id);
    if (request.status === 'pending') {
      this.db.prepare("UPDATE requests SET status = 'cancelled', decided_at = ? WHERE id = ?").run(this.now(), id);
    }
    return this.getRequest(device, id);
  }

  /**
   * The partner's browser signed the approval. The server checks the signature, but the desktop app
   * checks it again with the key it saved at pairing, so a server that lies can't unlock anyone.
   */
  approve(partner: PartnerRow, requestId: string, input: { expiresAt?: unknown; signature?: unknown }): RequestView {
    const { row, device } = this.partnerRequest(partner, requestId);
    const t = this.now();
    if (String(row.status) !== 'pending') throw new HubError(409, 'decided', 'This request was already answered.');
    const expiresAt = typeof input.expiresAt === 'string' ? input.expiresAt : '';
    const expiresMs = Date.parse(expiresAt);
    if (!Number.isFinite(expiresMs) || iso(expiresMs) !== expiresAt || expiresMs <= t || expiresMs > t + LIMITS.approvalMaxMinutes * MINUTE) {
      throw new HubError(400, 'invalid', 'The approval needs an end time within a day.');
    }
    const message = approvalMessage(device.id, requestId, String(row.action), expiresAt);
    if (typeof input.signature !== 'string' || !verifySignature(partner.publicKey, message, input.signature)) {
      throw new HubError(400, 'bad-signature', 'The approval signature is not valid.');
    }
    this.db
      .prepare("UPDATE requests SET status = 'approved', decided_by = ?, decided_at = ?, approval_expires = ?, signature = ? WHERE id = ?")
      .run(partner.id, t, expiresAt, input.signature, requestId);
    return this.mapRequest(this.db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId)!);
  }

  deny(partner: PartnerRow, requestId: string): RequestView {
    const { row } = this.partnerRequest(partner, requestId);
    if (String(row.status) !== 'pending') throw new HubError(409, 'decided', 'This request was already answered.');
    this.db.prepare("UPDATE requests SET status = 'denied', decided_by = ?, decided_at = ? WHERE id = ?").run(partner.id, this.now(), requestId);
    return this.mapRequest(this.db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId)!);
  }

  // ---------- partner views ----------

  overview(partner: PartnerRow) {
    const t = this.now();
    this.expireRequests(t);
    const devices = this.db
      .prepare(
        `SELECT d.*, l.offline_hours, l.created_at AS linked_at FROM links l JOIN devices d ON d.id = l.device_id
         WHERE l.partner_id = ? ORDER BY l.created_at`,
      )
      .all(partner.id)
      .map((r) => {
        const d = this.mapDevice(r);
        const offlineHours = Number(r.offline_hours);
        const online = d.lastSeen !== null && t - d.lastSeen < Math.min(offlineHours * HOUR, 30 * MINUTE);
        const requests = this.db
          .prepare("SELECT * FROM requests WHERE device_id = ? AND status = 'pending' ORDER BY created_at")
          .all(d.id)
          .map((q) => this.mapRequest(q));
        return {
          id: d.id,
          name: d.name,
          platform: d.platform,
          lastSeen: d.lastSeen === null ? null : iso(d.lastSeen),
          online,
          offline: d.offlineSince !== null,
          status: d.status,
          protectedNow: !!d.status?.protection && d.status.problems.length === 0 && d.offlineSince === null,
          offlineHours,
          since: iso(Number(r.linked_at)),
          requests,
        };
      });
    return { partner: { id: partner.id, name: partner.name, lang: partner.lang, fingerprint: fingerprint(partner.publicKey) }, devices };
  }

  /** Alerts for the partner's devices, newest first, only from the time they became a partner. */
  alerts(partner: PartnerRow, options: { deviceId?: string; before?: number; limit?: number } = {}): Alert[] {
    const limit = Math.min(Math.max(1, options.limit ?? 50), LIMITS.alertsPage);
    const params: (string | number)[] = [partner.id];
    let where = 'l.partner_id = ? AND a.id > l.alerts_after';
    if (options.deviceId) {
      where += ' AND a.device_id = ?';
      params.push(options.deviceId);
    }
    if (options.before) {
      where += ' AND a.id < ?';
      params.push(options.before);
    }
    params.push(limit);
    return this.db
      .prepare(
        `SELECT a.*, d.name AS device_name FROM alerts a JOIN links l ON l.device_id = a.device_id JOIN devices d ON d.id = a.device_id
         WHERE ${where} ORDER BY a.id DESC LIMIT ?`,
      )
      .all(...params)
      .map((r) => this.mapAlert(r));
  }

  setOfflineHours(partner: PartnerRow, deviceId: string, hours: unknown): void {
    const device = this.linkedDevice(partner, deviceId);
    const { min, max } = LIMITS.offlineHours;
    if (typeof hours !== 'number' || !Number.isInteger(hours) || hours < min || hours > max) {
      throw new HubError(400, 'invalid', `Pick between ${min} and ${max} hours.`);
    }
    this.db.prepare('UPDATE links SET offline_hours = ? WHERE device_id = ? AND partner_id = ?').run(hours, device.id, partner.id);
  }

  updatePartner(partner: PartnerRow, input: { name?: unknown; lang?: unknown }): void {
    this.db
      .prepare('UPDATE partners SET name = ?, lang = ? WHERE id = ?')
      .run(cleanText(input.name, 60, partner.name), input.lang === undefined ? partner.lang : cleanLang(input.lang), partner.id);
  }

  deletePartner(partner: PartnerRow): void {
    for (const r of this.db.prepare('SELECT device_id FROM links WHERE partner_id = ?').all(partner.id)) {
      this.leave(partner, String(r.device_id));
    }
    this.db.prepare('DELETE FROM partners WHERE id = ?').run(partner.id);
  }

  // ---------- push subscriptions ----------

  addPushSubscription(partner: PartnerRow, raw: unknown): void {
    const sub = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
    const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint : '';
    let url: URL;
    try {
      url = new URL(endpoint);
    } catch {
      throw new HubError(400, 'invalid', 'Not a push subscription.');
    }
    const p256dh = sub?.keys?.p256dh;
    const auth = sub?.keys?.auth;
    if (url.protocol !== 'https:' || endpoint.length > 1000 || typeof p256dh !== 'string' || typeof auth !== 'string' ||
        !/^[A-Za-z0-9_-]{80,100}={0,2}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}={0,2}$/.test(auth)) {
      throw new HubError(400, 'invalid', 'Not a push subscription.');
    }
    const count = Number(this.db.prepare('SELECT COUNT(*) AS n FROM push_subscriptions WHERE partner_id = ?').get(partner.id)?.n ?? 0);
    if (count >= 10) this.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = (SELECT endpoint FROM push_subscriptions WHERE partner_id = ? ORDER BY created_at LIMIT 1)').run(partner.id);
    this.db
      .prepare(
        `INSERT INTO push_subscriptions (endpoint, partner_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET partner_id = excluded.partner_id, p256dh = excluded.p256dh, auth = excluded.auth`,
      )
      .run(endpoint, partner.id, p256dh, auth, this.now());
  }

  removePushSubscription(partner: PartnerRow, endpoint: unknown): void {
    this.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND partner_id = ?').run(String(endpoint ?? ''), partner.id);
  }

  // ---------- background work ----------

  /**
   * A device that stops checking in may have been switched off, or the app may have been removed.
   * Each partner picks how long to wait before hearing about it.
   */
  sweep(): number {
    const t = this.now();
    this.expireRequests(t);
    this.db.prepare('DELETE FROM invites WHERE expires_at <= ?').run(t);
    const due = this.db
      .prepare(
        `SELECT l.device_id, l.partner_id FROM links l JOIN devices d ON d.id = l.device_id
         WHERE l.offline_notified = 0 AND d.last_seen IS NOT NULL AND d.last_seen < ? - l.offline_hours * ${HOUR}`,
      )
      .all(t);
    const byDevice = new Map<string, string[]>();
    for (const r of due) byDevice.set(String(r.device_id), [...(byDevice.get(String(r.device_id)) ?? []), String(r.partner_id)]);
    for (const [deviceId, partners] of byDevice) {
      const device = this.mapDevice(this.db.prepare('SELECT * FROM devices WHERE id = ?').get(deviceId)!);
      const mark = this.db.prepare('UPDATE links SET offline_notified = 1 WHERE device_id = ? AND partner_id = ?');
      for (const p of partners) mark.run(deviceId, p);
      let alert: Alert;
      if (device.offlineSince === null) {
        this.db.prepare('UPDATE devices SET offline_since = ? WHERE id = ?').run(device.lastSeen, deviceId);
        alert = this.addAlert(device, 'offline', { hours: Math.floor((t - device.lastSeen!) / HOUR) }, { push: false });
      } else {
        alert = this.latestAlert(deviceId, 'offline') ?? this.addAlert(device, 'offline', { hours: Math.floor((t - device.lastSeen!) / HOUR) }, { push: false });
      }
      void this.push(partners, alert);
    }
    return byDevice.size;
  }

  // ---------- internals ----------

  private addAlert(device: DeviceRow, kind: AlertKind, params: AlertParams, options: { at?: number; push?: boolean } = {}): Alert {
    const t = this.now();
    const at = options.at ?? t;
    const quiet = this.db
      .prepare('SELECT 1 FROM alerts WHERE device_id = ? AND kind = ? AND params = ? AND created_at > ?')
      .get(device.id, kind, JSON.stringify(params), t - LIMITS.quietMinutes * MINUTE);
    const result = this.db
      .prepare('INSERT INTO alerts (device_id, kind, params, at, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(device.id, kind, JSON.stringify(params), at, t);
    const alert: Alert = { id: Number(result.lastInsertRowid), deviceId: device.id, deviceName: device.name, kind, severity: SEVERITY[kind], params, at: iso(at) };
    if (options.push !== false && !quiet && alert.severity !== 'info') void this.push(this.partnerIdsOf(device.id), alert);
    return alert;
  }

  private latestAlert(deviceId: string, kind: AlertKind): Alert | null {
    const row = this.db
      .prepare('SELECT a.*, d.name AS device_name FROM alerts a JOIN devices d ON d.id = a.device_id WHERE a.device_id = ? AND a.kind = ? ORDER BY a.id DESC LIMIT 1')
      .get(deviceId, kind);
    return row ? this.mapAlert(row) : null;
  }

  private async push(partnerIds: string[], alert: Alert): Promise<void> {
    if (!this.notifier || partnerIds.length === 0) return;
    try {
      await this.notifier.notify(partnerIds, { alert });
    } catch (error) {
      console.error('push failed:', error instanceof Error ? error.message : error);
    }
  }

  private partnerIdsOf(deviceId: string): string[] {
    return this.db.prepare('SELECT partner_id FROM links WHERE device_id = ?').all(deviceId).map((r) => String(r.partner_id));
  }

  private linkedDevice(partner: PartnerRow, deviceId: string): DeviceRow {
    const row = this.db
      .prepare('SELECT d.* FROM devices d JOIN links l ON l.device_id = d.id WHERE d.id = ? AND l.partner_id = ?')
      .get(deviceId, partner.id);
    if (!row) throw new HubError(404, 'not-found', 'No such device.');
    return this.mapDevice(row);
  }

  private partnerRequest(partner: PartnerRow, requestId: string) {
    this.expireRequests(this.now());
    const row = this.db.prepare('SELECT * FROM requests WHERE id = ?').get(requestId);
    if (!row) throw new HubError(404, 'not-found', 'No such request.');
    const device = this.linkedDevice(partner, String(row.device_id));
    return { row, device };
  }

  private expireRequests(t: number): void {
    this.db.prepare("UPDATE requests SET status = 'expired' WHERE status = 'pending' AND expires_at <= ?").run(t);
  }

  private mapDevice(r: Record<string, unknown>): DeviceRow {
    return {
      id: String(r.id),
      name: String(r.name),
      platform: String(r.platform),
      lang: cleanLang(r.lang),
      createdAt: Number(r.created_at),
      lastSeen: num(r.last_seen),
      status: r.status ? (JSON.parse(String(r.status)) as DeviceStatus) : null,
      offlineSince: num(r.offline_since),
    };
  }

  private mapPartner(r: Record<string, unknown>): PartnerRow {
    return { id: String(r.id), name: String(r.name), publicKey: String(r.public_key), lang: cleanLang(r.lang), createdAt: Number(r.created_at) };
  }

  private mapAlert(r: Record<string, unknown>): Alert {
    const kind = String(r.kind) as AlertKind;
    return {
      id: Number(r.id),
      deviceId: String(r.device_id),
      deviceName: String(r.device_name),
      kind,
      severity: SEVERITY[kind] ?? 'info',
      params: JSON.parse(String(r.params)) as AlertParams,
      at: iso(Number(r.at)),
    };
  }

  private mapRequest(r: Record<string, unknown>): RequestView {
    const view: RequestView = {
      id: String(r.id),
      deviceId: String(r.device_id),
      action: String(r.action) as Action,
      reason: String(r.reason),
      status: String(r.status) as RequestView['status'],
      createdAt: iso(Number(r.created_at)),
      expiresAt: iso(Number(r.expires_at)),
    };
    const decidedBy = str(r.decided_by);
    if (decidedBy) view.decidedBy = decidedBy;
    if (view.status === 'approved' && decidedBy && r.signature && r.approval_expires) {
      view.approval = { partnerId: decidedBy, expiresAt: String(r.approval_expires), signature: String(r.signature) };
    }
    return view;
  }
}
