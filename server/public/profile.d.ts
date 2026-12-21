// Types for profile.js (the browser module), so tests can use it from TypeScript. Not served.
export type LockKind = 'iphone' | 'supervised' | 'mac';
export const DNS: Record<'cleanbrowsing-family' | 'cloudflare-family', { name: string; url: string; addresses: string[] }>;
export const KINDS: LockKind[];
export const MIN_PASSWORD: number;
export function randomPassword(length?: number, random?: (n: number) => Uint8Array): string;
export function escapeXml(text: string): string;
export function buildProfile(options: {
  kind: LockKind;
  dns: 'cleanbrowsing-family' | 'cloudflare-family';
  password: string;
  label?: string;
  uuid?: () => string;
}): string;
export function profileFileName(kind: string): string;
