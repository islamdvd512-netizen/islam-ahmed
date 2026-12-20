import { createHash, createPublicKey, verify } from 'node:crypto';

/**
 * Talking to the partner alerts server. The server only relays: every approval is checked here,
 * on this computer, against the partner key saved when the user trusted that partner.
 */

export type CloudAction = 'disable' | 'remove-service' | 'loosen-lock' | 'remove-sites';
export const CLOUD_ACTIONS: readonly CloudAction[] = ['disable', 'remove-service', 'loosen-lock', 'remove-sites'];

export type CloudEventKind =
  | 'protection-on' | 'protection-off' | 'disable-requested' | 'disable-cancelled' | 'lock-loosened'
  | 'locked-out' | 'sites-removed' | 'vpn' | 'proxy' | 'dns' | 'filter-removed' | 'service-removed';

export interface CloudEvent {
  kind: CloudEventKind;
  at: string;
  params?: { name?: string; count?: number };
}

export interface CloudPartner {
  id: string;
  name: string;
  publicKey: string;
  fingerprint: string;
  since: string;
}

export interface CloudSettings {
  server: string;
  deviceId: string;
  token: string;
  /** Partners whose approvals this computer accepts. Adding one needs the lock's permission. */
  trusted: CloudPartner[];
  /** Partners the server lists that aren't trusted yet. */
  pending: CloudPartner[];
  /** Events not yet delivered (kept across restarts and offline time). */
  queue: CloudEvent[];
  shareStreak: boolean;
  invite?: { code: string; display: string; link: string; expiresAt: string };
  request?: { id: string; action: CloudAction; createdAt: string; status: string };
  /** A checked approval that hasn't been used yet. */
  approval?: { action: CloudAction; expiresAt: string; partnerName: string };
  lastSyncAt?: string;
  lastError?: string;
}

export const MAX_QUEUE = 200;
export const SYNC_MINUTES = 10;

/** Same text the partner's phone signs (see server/src/ids.ts). */
export function approvalMessage(deviceId: string, requestId: string, action: string, expiresAt: string): string {
  return ['steadfast-approval/1', deviceId, requestId, action, expiresAt].join('\n');
}

export function verifyApproval(publicKey: string, message: string, signature: string): boolean {
  if (!/^[A-Za-z0-9_-]{43}$/.test(publicKey) || !/^[A-Za-z0-9_-]{86}$/.test(signature)) return false;
  try {
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: publicKey }, format: 'jwk' });
    return verify(null, Buffer.from(message, 'utf8'), key, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** The safety code, computed here rather than trusted from the server. Same as server/src/ids.ts. */
export function fingerprint(publicKey: string): string {
  const digest = createHash('sha256').update(Buffer.from(publicKey, 'base64url')).digest();
  let bits = 0n;
  for (let i = 0; i < 8; i++) bits = (bits << 8n) | BigInt(digest[i]!);
  bits >>= 4n;
  let out = '';
  for (let i = 0; i < 12; i++) {
    out = ALPHABET[Number(bits & 31n)] + out;
    bits >>= 5n;
  }
  return `${out.slice(0, 4)} ${out.slice(4, 8)} ${out.slice(8)}`;
}

/** Only https, except a server on this computer (for development and self-hosting tests). */
export function normalizeServer(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return url.origin + url.pathname.replace(/\/+$/, '');
}

export class CloudError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

export type Fetch = typeof fetch;

export class CloudClient {
  constructor(
    private readonly server: string,
    private readonly token?: string,
    private readonly fetchImpl: Fetch = fetch,
  ) {}

  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchImpl(this.server + path, {
        method,
        headers: {
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
        redirect: 'error',
      });
    } catch (error) {
      throw new CloudError(0, 'network', (error as Error).message);
    }
    const data = (await response.json().catch(() => ({}))) as { error?: string; message?: string };
    if (!response.ok) throw new CloudError(response.status, data.error ?? 'error', data.message ?? response.statusText);
    return data as T;
  }
}

export interface ServerRequest {
  id: string;
  action: CloudAction;
  status: 'pending' | 'approved' | 'denied' | 'cancelled' | 'expired';
  createdAt: string;
  approval?: { partnerId: string; expiresAt: string; signature: string };
}

/**
 * Checks an approval the server says was given. Returns why it can't be used, or null when it's good.
 * The signature must come from a partner this computer trusts, for this device, request and action,
 * and must not have run out.
 */
export function checkApproval(
  cloud: Pick<CloudSettings, 'deviceId' | 'trusted'>,
  request: ServerRequest,
  now: Date,
): { partner: CloudPartner; expiresAt: string } | { reason: 'untrusted' | 'bad-signature' | 'expired' | 'not-approved' } {
  const approval = request.approval;
  if (request.status !== 'approved' || !approval) return { reason: 'not-approved' };
  const partner = cloud.trusted.find((p) => p.id === approval.partnerId);
  if (!partner) return { reason: 'untrusted' };
  const expires = Date.parse(approval.expiresAt);
  if (!Number.isFinite(expires) || expires <= now.getTime()) return { reason: 'expired' };
  // Never accept a long-lived approval, whatever the server says.
  if (expires > now.getTime() + 24 * 3_600_000 + 60_000) return { reason: 'bad-signature' };
  const message = approvalMessage(cloud.deviceId, request.id, request.action, approval.expiresAt);
  if (!verifyApproval(partner.publicKey, message, approval.signature)) return { reason: 'bad-signature' };
  return { partner, expiresAt: approval.expiresAt };
}
