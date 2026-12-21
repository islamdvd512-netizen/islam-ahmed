import { posix, win32 } from 'node:path';
import type { Platform } from '../../shared/types';

/** Where the app reaches the background service: a Unix socket, or on Windows a loopback TCP port. */
export type Endpoint = { path: string } | { host: string; port: number };

export interface DaemonPaths {
  /** Only the service (root / SYSTEM) can read or write here. */
  dataDir: string;
  settingsFile: string;
  eventsFile: string;
  endpoint: Endpoint;
}

export const WINDOWS_PORT = 47621;
export const TASK_NAME = 'Steadfast';
export const TASK_PATH = '\\Steadfast\\';
export const MAC_LABEL = 'app.steadfast.daemon';
export const MAC_PLIST = `/Library/LaunchDaemons/${MAC_LABEL}.plist`;
export const LINUX_UNIT = '/etc/systemd/system/steadfast.service';

/**
 * STEADFAST_DATA_DIR and STEADFAST_ENDPOINT (a socket path, or a port number) override the
 * defaults, for development and tests.
 */
export function daemonPaths(platform: Platform, env: Record<string, string | undefined> = {}): DaemonPaths {
  const join = platform === 'win32' ? win32.join : posix.join;
  const dataDir = env.STEADFAST_DATA_DIR
    ?? (platform === 'win32' ? win32.join(env.ProgramData ?? 'C:\\ProgramData', 'Steadfast')
      : platform === 'darwin' ? '/Library/Application Support/Steadfast'
      : '/var/lib/steadfast');
  let endpoint: Endpoint = platform === 'win32' ? { host: '127.0.0.1', port: WINDOWS_PORT }
    : { path: platform === 'darwin' ? '/var/run/steadfast.sock' : '/run/steadfast.sock' };
  const override = env.STEADFAST_ENDPOINT;
  if (override) endpoint = /^\d+$/.test(override) ? { host: '127.0.0.1', port: Number(override) } : { path: override };
  return { dataDir, settingsFile: join(dataDir, 'settings.json'), eventsFile: join(dataDir, 'events.jsonl'), endpoint };
}
