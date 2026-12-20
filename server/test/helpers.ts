import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { openDb } from '../src/db.js';
import { Hub, type Notifier, type PushMessage } from '../src/hub.js';
import { approvalMessage, joinMessage, normalizeInviteCode } from '../src/ids.js';

export class Clock {
  constructor(public ms = Date.parse('2026-03-01T12:00:00Z')) {}
  now = () => this.ms;
  advance(minutes: number) {
    this.ms += minutes * 60_000;
  }
}

export class FakeNotifier implements Notifier {
  sent: { partnerIds: string[]; message: PushMessage }[] = [];
  notify(partnerIds: string[], message: PushMessage) {
    this.sent.push({ partnerIds: [...partnerIds].sort(), message });
  }
  kinds() {
    return this.sent.map((s) => s.message.alert.kind);
  }
  clear() {
    this.sent = [];
  }
}

export function partnerKeys(): { publicKey: string; privateKey: KeyObject } {
  const pair = generateKeyPairSync('ed25519');
  const jwk = pair.publicKey.export({ format: 'jwk' });
  return { publicKey: String(jwk.x), privateKey: pair.privateKey };
}

export function signApproval(privateKey: KeyObject, deviceId: string, requestId: string, action: string, expiresAt: string): string {
  return sign(null, Buffer.from(approvalMessage(deviceId, requestId, action, expiresAt)), privateKey).toString('base64url');
}

export function setup() {
  const clock = new Clock();
  const notifier = new FakeNotifier();
  const db = openDb(':memory:');
  const hub = new Hub(db, clock.now, notifier);
  return { clock, notifier, db, hub };
}

export const ON = { protection: true, lockMode: 'partner', service: true, problems: [], version: '0.1.0' };

/** What the partner app sends to join: its new public key, and proof it holds the private half. */
export function newPartner(code: string, name: string, extra: Record<string, unknown> = {}) {
  const keys = partnerKeys();
  const proof = sign(null, Buffer.from(joinMessage(normalizeInviteCode(code)!)), keys.privateKey).toString('base64url');
  return { input: { code, name, publicKey: keys.publicKey, proof, ...extra }, keys };
}
