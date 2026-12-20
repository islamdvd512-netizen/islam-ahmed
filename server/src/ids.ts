import { createHash, createPublicKey, randomBytes, randomInt, timingSafeEqual, verify } from 'node:crypto';

/** A random secret for an Authorization header. Only its hash is stored. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

export function newId(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString('base64url')}`;
}

export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('base64url');
}

export function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// Crockford base32 without I, L, O, U: easy to read out and type.
const INVITE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const INVITE_LENGTH = 10; // 50 bits, single use, expires in a day, guesses rate-limited

export function newInviteCode(): string {
  let code = '';
  for (let i = 0; i < INVITE_LENGTH; i++) code += INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)];
  return code;
}

/** Accepts what a person types: any case, spaces or dashes, O for 0 and I/L for 1. */
export function normalizeInviteCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (code.length !== INVITE_LENGTH) return null;
  for (const ch of code) if (!INVITE_ALPHABET.includes(ch)) return null;
  return code;
}

export function formatInviteCode(code: string): string {
  return `${code.slice(0, 5)}-${code.slice(5)}`;
}

/** Ed25519 public keys travel as the raw 32 bytes in base64url. */
export function isPublicKey(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(value)) return false;
  try {
    createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: value }, format: 'jwk' });
    return true;
  } catch {
    return false;
  }
}

export function verifySignature(publicKey: string, message: string, signature: string): boolean {
  if (!/^[A-Za-z0-9_-]{86}$/.test(signature)) return false;
  try {
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: publicKey }, format: 'jwk' });
    return verify(null, Buffer.from(message, 'utf8'), key, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}

/**
 * A short code both sides can compare to make sure the server didn't swap the partner's key:
 * the first 60 bits of SHA-256 of the key, in groups of four digits-and-letters.
 */
export function fingerprint(publicKey: string): string {
  const digest = createHash('sha256').update(Buffer.from(publicKey, 'base64url')).digest();
  let bits = 0n;
  for (let i = 0; i < 8; i++) bits = (bits << 8n) | BigInt(digest[i]!);
  bits >>= 4n; // 60 bits
  let out = '';
  for (let i = 0; i < 12; i++) {
    out = INVITE_ALPHABET[Number(bits & 31n)] + out;
    bits >>= 5n;
  }
  return `${out.slice(0, 4)} ${out.slice(4, 8)} ${out.slice(8)}`;
}

/** What a new partner signs when joining, to show they hold the private half of their key. */
export function joinMessage(code: string): string {
  return `steadfast-join/1\n${code}`;
}

/** The exact text a partner signs to approve one request. The desktop app checks the same text. */
export function approvalMessage(deviceId: string, requestId: string, action: string, expiresAt: string): string {
  return ['steadfast-approval/1', deviceId, requestId, action, expiresAt].join('\n');
}
