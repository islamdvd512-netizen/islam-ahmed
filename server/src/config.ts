import { join } from 'node:path';

export interface Config {
  port: number;
  host: string;
  /** Folder for the database. */
  dataDir: string;
  /** Address people open, used in invite links and as the push "subject". */
  publicUrl: string;
  /** Contact for push services (mailto: or https:). */
  pushContact: string;
  /** Only behind a reverse proxy: read the client address from X-Forwarded-For. */
  trustProxy: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT ?? 8787);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be a port number.');
  const publicUrl = (env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/+$/, '');
  new URL(publicUrl); // throws on a bad address
  return {
    port,
    host: env.HOST ?? '0.0.0.0',
    dataDir: env.DATA_DIR ?? join(process.cwd(), 'data'),
    publicUrl,
    pushContact: env.PUSH_CONTACT ?? publicUrl,
    trustProxy: env.TRUST_PROXY === '1',
  };
}
