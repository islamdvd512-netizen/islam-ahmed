import { readFileSync, readdirSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join } from 'node:path';
import { formatInviteCode } from './ids.js';
import { type DeviceRow, Hub, HubError, type PartnerRow } from './hub.js';

const MAX_BODY = 16 * 1024;

export interface AppOptions {
  publicUrl: string;
  vapidPublicKey: string;
  trustProxy: boolean;
  /** Folder with the partner web app. */
  staticDir: string;
  now?: () => number;
}

type Ctx = {
  req: IncomingMessage;
  method: string;
  url: URL;
  params: string[];
  ip: string;
  body: () => Promise<Record<string, unknown>>;
  device: () => DeviceRow;
  partner: () => PartnerRow;
  optionalPartner: () => PartnerRow | null;
};
type Reply = { status?: number; json: unknown };
type Handler = (ctx: Ctx) => Promise<Reply> | Reply;

/** Fixed-window counters, enough to slow down code guessing and sign-up floods. */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; until: number }>();
  constructor(private readonly now: () => number = Date.now) {}

  take(key: string, limit: number, windowMs: number): boolean {
    const t = this.now();
    const entry = this.hits.get(key);
    if (!entry || entry.until <= t) {
      this.hits.set(key, { count: 1, until: t + windowMs });
      if (this.hits.size > 50_000) this.prune(t);
      return true;
    }
    entry.count++;
    return entry.count <= limit;
  }

  private prune(t: number): void {
    for (const [key, entry] of this.hits) if (entry.until <= t) this.hits.delete(key);
  }
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
};

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; " +
  "manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'";

function loadStatic(dir: string): Map<string, { body: Buffer; type: string }> {
  const files = new Map<string, { body: Buffer; type: string }>();
  for (const name of readdirSync(dir)) {
    const type = TYPES[extname(name)];
    if (type) files.set(`/${name}`, { body: readFileSync(join(dir, name)), type });
  }
  return files;
}

export function createApp(hub: Hub, options: AppOptions) {
  const limiter = new RateLimiter(options.now);
  const files = loadStatic(options.staticDir);
  const routes: { method: string; pattern: RegExp; handler: Handler }[] = [];
  const route = (method: string, path: string, handler: Handler) => {
    routes.push({ method, pattern: new RegExp(`^${path.replace(/:[a-z]+/g, '([A-Za-z0-9_-]{1,64})')}$`), handler });
  };
  const limit = (key: string, max: number, windowMs: number) => {
    if (!limiter.take(key, max, windowMs)) throw new HubError(429, 'slow-down', 'Too many tries. Please wait a little and try again.');
  };

  // ----- devices -----
  route('POST', '/v1/devices', async (c) => {
    limit(`register:${c.ip}`, 20, HOUR);
    const result = hub.registerDevice(await c.body());
    return { status: 201, json: result };
  });
  route('GET', '/v1/device', (c) => {
    const d = c.device();
    return { json: { id: d.id, name: d.name, partners: hub.devicePartners(d) } };
  });
  route('PATCH', '/v1/device', async (c) => {
    hub.updateDevice(c.device(), await c.body());
    return { json: { ok: true } };
  });
  route('DELETE', '/v1/device', (c) => {
    hub.deleteDevice(c.device());
    return { json: { ok: true } };
  });
  route('POST', '/v1/device/heartbeat', async (c) => {
    const d = c.device();
    limit(`beat:${d.id}`, 120, HOUR);
    return { json: hub.heartbeat(d, await c.body()) };
  });
  route('POST', '/v1/device/events', async (c) => {
    const d = c.device();
    limit(`events:${d.id}`, 120, HOUR);
    return { json: hub.report(d, (await c.body()).events) };
  });
  route('POST', '/v1/device/invites', (c) => {
    const d = c.device();
    limit(`invite:${d.id}`, 20, HOUR);
    const invite = hub.createInvite(d);
    return {
      status: 201,
      json: { ...invite, display: formatInviteCode(invite.code), link: `${options.publicUrl}/#join=${invite.code}` },
    };
  });
  route('GET', '/v1/device/partners', (c) => ({ json: { partners: hub.devicePartners(c.device()) } }));
  route('DELETE', '/v1/device/partners/:id', (c) => {
    hub.removePartner(c.device(), c.params[0]!);
    return { json: { ok: true } };
  });
  route('POST', '/v1/device/requests', async (c) => {
    const d = c.device();
    limit(`request:${d.id}`, 30, HOUR);
    return { status: 201, json: hub.createRequest(d, await c.body()) };
  });
  route('GET', '/v1/device/requests/:id', (c) => ({ json: hub.getRequest(c.device(), c.params[0]!) }));
  route('POST', '/v1/device/requests/:id/cancel', (c) => ({ json: hub.cancelRequest(c.device(), c.params[0]!) }));

  // ----- partners -----
  route('POST', '/v1/partners/join', async (c) => {
    // Invite codes are guessable only by brute force, so tries are counted per address.
    limit(`join:${c.ip}`, 10, 15 * MINUTE);
    const result = hub.join(await c.body(), c.optionalPartner());
    return { status: 201, json: result };
  });
  route('GET', '/v1/partner', (c) => ({ json: hub.overview(c.partner()) }));
  route('PATCH', '/v1/partner', async (c) => {
    hub.updatePartner(c.partner(), await c.body());
    return { json: { ok: true } };
  });
  route('DELETE', '/v1/partner', (c) => {
    hub.deletePartner(c.partner());
    return { json: { ok: true } };
  });
  route('GET', '/v1/partner/alerts', (c) => {
    const before = Number(c.url.searchParams.get('before') ?? 0);
    const max = Number(c.url.searchParams.get('limit') ?? 50);
    return {
      json: {
        alerts: hub.alerts(c.partner(), {
          deviceId: c.url.searchParams.get('device') ?? undefined,
          before: Number.isInteger(before) && before > 0 ? before : undefined,
          limit: Number.isInteger(max) ? max : 50,
        }),
      },
    };
  });
  route('PATCH', '/v1/partner/devices/:id', async (c) => {
    hub.setOfflineHours(c.partner(), c.params[0]!, (await c.body()).offlineHours);
    return { json: { ok: true } };
  });
  route('DELETE', '/v1/partner/devices/:id', (c) => {
    hub.leave(c.partner(), c.params[0]!);
    return { json: { ok: true } };
  });
  route('POST', '/v1/partner/requests/:id/approve', async (c) => ({ json: hub.approve(c.partner(), c.params[0]!, await c.body()) }));
  route('POST', '/v1/partner/requests/:id/deny', (c) => ({ json: hub.deny(c.partner(), c.params[0]!) }));
  route('GET', '/v1/push/key', () => ({ json: { publicKey: options.vapidPublicKey } }));
  route('POST', '/v1/partner/push', async (c) => {
    hub.addPushSubscription(c.partner(), (await c.body()).subscription);
    return { status: 201, json: { ok: true } };
  });
  route('DELETE', '/v1/partner/push', async (c) => {
    hub.removePushSubscription(c.partner(), (await c.body()).endpoint);
    return { json: { ok: true } };
  });
  route('GET', '/healthz', () => ({ json: { ok: true } }));

  function clientIp(req: IncomingMessage): string {
    if (options.trustProxy) {
      const forwarded = req.headers['x-forwarded-for'];
      const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
      if (first) return first;
    }
    return req.socket.remoteAddress ?? 'unknown';
  }

  function bearer(req: IncomingMessage): string | null {
    const header = req.headers.authorization;
    const match = header ? /^Bearer ([A-Za-z0-9_-]{20,100})$/.exec(header) : null;
    return match ? match[1]! : null;
  }

  function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const type = req.headers['content-type'] ?? '';
      if (!/^application\/json\b/i.test(type)) {
        req.resume();
        reject(new HubError(415, 'invalid', 'Send JSON.'));
        return;
      }
      let size = 0;
      let tooBig = false;
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => {
        if (tooBig) return;
        size += chunk.length;
        if (size > MAX_BODY) {
          // Answer now; the connection is closed after the reply instead of reading the rest.
          tooBig = true;
          req.pause();
          reject(new HubError(413, 'too-big', 'Request too large.'));
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (tooBig) return;
        try {
          const parsed: unknown = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
          resolve(parsed as Record<string, unknown>);
        } catch {
          reject(new HubError(400, 'invalid', 'Not valid JSON.'));
        }
      });
      req.on('error', reject);
    });
  }

  function send(res: ServerResponse, status: number, json: unknown): void {
    const body = JSON.stringify(json);
    if (status === 413 || status === 415) res.shouldKeepAlive = false;
    res.writeHead(status, {
      ...SECURITY_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Length': Buffer.byteLength(body),
    });
    res.end(body);
  }

  function serveStatic(res: ServerResponse, path: string, method: string): boolean {
    const file = files.get(path === '/' ? '/index.html' : path);
    if (!file || (method !== 'GET' && method !== 'HEAD')) return false;
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      'Content-Type': file.type,
      'Content-Length': file.body.length,
      'Content-Security-Policy': CSP,
      // The service worker and page must update promptly; everything is small.
      'Cache-Control': 'no-cache',
      ...(path === '/sw.js' ? { 'Service-Worker-Allowed': '/' } : {}),
    });
    res.end(method === 'HEAD' ? undefined : file.body);
    return true;
  }

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? 'GET';
    let url: URL;
    try {
      url = new URL(req.url ?? '/', 'http://local');
    } catch {
      send(res, 400, { error: 'invalid', message: 'Bad address.' });
      return;
    }
    if (!url.pathname.startsWith('/v1/') && url.pathname !== '/healthz') {
      if (!serveStatic(res, url.pathname, method)) send(res, 404, { error: 'not-found', message: 'Not found.' });
      return;
    }
    let matched = false;
    for (const r of routes) {
      const m = r.pattern.exec(url.pathname);
      if (!m) continue;
      matched = true;
      if (r.method !== method) continue;
      const ip = clientIp(req);
      const ctx: Ctx = {
        req,
        method,
        url,
        params: m.slice(1),
        ip,
        body: () => readBody(req),
        device: () => {
          const token = bearer(req);
          const device = token ? hub.deviceByToken(token) : null;
          if (!device) throw new HubError(401, 'unauthorized', 'Sign in again.');
          return device;
        },
        partner: () => {
          const token = bearer(req);
          const partner = token ? hub.partnerByToken(token) : null;
          if (!partner) throw new HubError(401, 'unauthorized', 'Sign in again.');
          return partner;
        },
        optionalPartner: () => {
          const token = bearer(req);
          if (!token) return null;
          const partner = hub.partnerByToken(token);
          if (!partner) throw new HubError(401, 'unauthorized', 'Sign in again.');
          return partner;
        },
      };
      try {
        const reply = await r.handler(ctx);
        send(res, reply.status ?? 200, reply.json);
      } catch (error) {
        if (error instanceof HubError) send(res, error.status, { error: error.code, message: error.message });
        else {
          console.error(error);
          send(res, 500, { error: 'server', message: 'Something went wrong.' });
        }
      }
      return;
    }
    send(res, matched ? 405 : 404, matched ? { error: 'method', message: 'Method not allowed.' } : { error: 'not-found', message: 'Not found.' });
  };
}
