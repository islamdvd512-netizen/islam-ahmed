import { createConnection, createServer, type Server, type Socket } from 'node:net';
import { chmodSync, rmSync } from 'node:fs';
import type { AppState, LockChange, Result } from '../../shared/types';
import type { Endpoint } from './paths';

/**
 * The app and the background service talk in newline-delimited JSON over a local socket:
 *   request:  {"id":1,"method":"getState","params":[]}
 *   response: {"id":1,"result":...}  or  {"id":1,"error":"..."}
 * Anything that doesn't start with "{" (for example an HTTP request a web page sends to the
 * loopback port) is dropped at once. Every weakening action is checked by the lock inside the
 * service, so it doesn't matter which local program connects.
 */

export const METHODS = [
  'getState', 'enableProtection', 'requestDisable', 'cancelDisable', 'disableProtection', 'setLock',
  'resetStreak', 'setReasons', 'setBlockedSites', 'checkHealth', 'setLanguage', 'removeService',
  'cloudConnect', 'cloudInvite', 'cloudSync', 'cloudTrust', 'cloudRemovePartner', 'cloudDisconnect',
  'cloudRequestApproval', 'cloudCancelRequest', 'cloudShareStreak',
] as const;
export type Method = typeof METHODS[number];

export const MAX_MESSAGE_BYTES = 64 * 1024;

export type RemoveResult = Result & { settings?: unknown };

/** What both the in-app service and the background service offer the app. */
export interface Backend {
  getState(): Promise<AppState>;
  enableProtection(providerId: string): Promise<Result>;
  requestDisable(): Promise<Result>;
  cancelDisable(): Promise<Result>;
  disableProtection(partnerCode?: string): Promise<Result>;
  setLock(change: LockChange, partnerCode?: string): Promise<Result>;
  resetStreak(note?: string): Promise<Result>;
  setReasons(reasons: string[]): Promise<Result>;
  setBlockedSites(sites: string[], partnerCode?: string): Promise<Result>;
  checkHealth(): Promise<Result>;
  setLanguage(language: string): Promise<Result>;
  removeService(partnerCode?: string): Promise<RemoveResult>;
  cloudConnect(server: string, deviceName: string): Promise<Result>;
  cloudInvite(): Promise<Result>;
  cloudSync(): Promise<Result>;
  cloudTrust(partnerId: string, partnerCode?: string): Promise<Result>;
  cloudRemovePartner(partnerId: string, partnerCode?: string): Promise<Result>;
  cloudDisconnect(partnerCode?: string): Promise<Result>;
  cloudRequestApproval(action: string, reason: string): Promise<Result>;
  cloudCancelRequest(): Promise<Result>;
  cloudShareStreak(share: boolean): Promise<Result>;
}

export type Handlers = Record<Method, (params: unknown[]) => Promise<unknown>>;

function isMethod(value: unknown): value is Method {
  return typeof value === 'string' && (METHODS as readonly string[]).includes(value);
}

/** Starts the service's socket server. Resolves once it listens. */
export function serve(handlers: Handlers, endpoint: Endpoint): Promise<Server> {
  if ('path' in endpoint) rmSync(endpoint.path, { force: true });
  const server = createServer((socket: Socket) => {
    socket.setEncoding('utf8');
    socket.setTimeout(5 * 60_000, () => socket.destroy());
    let buffer = '';
    socket.on('error', () => socket.destroy());
    socket.on('data', (chunk: string) => {
      if (buffer.length === 0 && chunk.length > 0 && !chunk.trimStart().startsWith('{') && chunk.trim() !== '') {
        socket.destroy();
        return;
      }
      buffer += chunk;
      if (buffer.length > MAX_MESSAGE_BYTES) { socket.destroy(); return; }
      let newline: number;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        void respond(handlers, line).then((reply) => { if (!socket.destroyed) socket.write(`${reply}\n`); });
      }
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(endpoint, () => {
      server.off('error', reject);
      if ('path' in endpoint) chmodSync(endpoint.path, 0o666); // every local user's app may connect
      resolve(server);
    });
  });
}

async function respond(handlers: Handlers, line: string): Promise<string> {
  let request: { id?: unknown; method?: unknown; params?: unknown };
  try {
    request = JSON.parse(line);
  } catch {
    return JSON.stringify({ id: null, error: 'Bad request.' });
  }
  const id = typeof request.id === 'number' ? request.id : null;
  if (!isMethod(request.method)) return JSON.stringify({ id, error: 'Unknown method.' });
  const params = Array.isArray(request.params) ? request.params : [];
  try {
    return JSON.stringify({ id, result: await handlers[request.method](params) });
  } catch (error) {
    return JSON.stringify({ id, error: (error as Error).message || 'Failed.' });
  }
}

/** The app's side: one short connection per call. */
export class DaemonClient implements Backend {
  private nextId = 1;

  constructor(private readonly endpoint: Endpoint) {}

  call<T>(method: Method, params: unknown[] = [], timeoutMs = 180_000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const id = this.nextId++;
      const socket = createConnection(this.endpoint);
      let buffer = '';
      let settled = false;
      const finish = (error?: Error, value?: T) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        if (error) reject(error); else resolve(value as T);
      };
      const timer = setTimeout(() => finish(new Error('The background service did not answer.')), timeoutMs);
      socket.setEncoding('utf8');
      socket.on('connect', () => socket.write(`${JSON.stringify({ id, method, params })}\n`));
      socket.on('data', (chunk: string) => {
        buffer += chunk;
        const newline = buffer.indexOf('\n');
        if (newline < 0) return;
        try {
          const reply = JSON.parse(buffer.slice(0, newline)) as { result?: T; error?: string };
          if (reply.error) finish(new Error(reply.error)); else finish(undefined, reply.result as T);
        } catch (error) {
          finish(error as Error);
        }
      });
      socket.on('error', (error) => finish(error));
      socket.on('close', () => finish(new Error('The background service closed the connection.')));
    });
  }

  async isRunning(): Promise<boolean> {
    try {
      await this.call('getState', [], 2000);
      return true;
    } catch {
      return false;
    }
  }

  getState() { return this.call<AppState>('getState'); }
  enableProtection(providerId: string) { return this.call<Result>('enableProtection', [providerId]); }
  requestDisable() { return this.call<Result>('requestDisable'); }
  cancelDisable() { return this.call<Result>('cancelDisable'); }
  disableProtection(partnerCode?: string) { return this.call<Result>('disableProtection', [partnerCode]); }
  setLock(change: LockChange, partnerCode?: string) { return this.call<Result>('setLock', [change, partnerCode]); }
  resetStreak(note?: string) { return this.call<Result>('resetStreak', [note]); }
  setReasons(reasons: string[]) { return this.call<Result>('setReasons', [reasons]); }
  setBlockedSites(sites: string[], partnerCode?: string) { return this.call<Result>('setBlockedSites', [sites, partnerCode]); }
  checkHealth() { return this.call<Result>('checkHealth'); }
  setLanguage(language: string) { return this.call<Result>('setLanguage', [language]); }
  removeService(partnerCode?: string) { return this.call<RemoveResult>('removeService', [partnerCode]); }
  cloudConnect(server: string, deviceName: string) { return this.call<Result>('cloudConnect', [server, deviceName]); }
  cloudInvite() { return this.call<Result>('cloudInvite'); }
  cloudSync() { return this.call<Result>('cloudSync'); }
  cloudTrust(partnerId: string, partnerCode?: string) { return this.call<Result>('cloudTrust', [partnerId, partnerCode]); }
  cloudRemovePartner(partnerId: string, partnerCode?: string) { return this.call<Result>('cloudRemovePartner', [partnerId, partnerCode]); }
  cloudDisconnect(partnerCode?: string) { return this.call<Result>('cloudDisconnect', [partnerCode]); }
  cloudRequestApproval(action: string, reason: string) { return this.call<Result>('cloudRequestApproval', [action, reason]); }
  cloudCancelRequest() { return this.call<Result>('cloudCancelRequest'); }
  cloudShareStreak(share: boolean) { return this.call<Result>('cloudShareStreak', [share]); }
}
