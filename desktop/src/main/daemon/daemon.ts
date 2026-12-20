/**
 * The background service. Runs as SYSTEM (Windows) or root (macOS, Linux), started by the OS at boot
 * and restarted if it stops. It owns the settings, repairs protection by itself, and answers the app.
 *
 * Started by the app's own executable with ELECTRON_RUN_AS_NODE=1, so it is plain Node: no Electron here.
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Platform } from '../../shared/types';
import { CloudSyncer } from '../cloud-sync';
import { isSupported } from '../enforcement';
import { SteadfastService } from '../service';
import { SettingsStore } from '../store';
import { backendFor, handlersFor } from './handlers';
import { buildRemoveScript } from './install';
import { daemonPaths } from './paths';
import { serve } from './protocol';
import { runDirect, runProbe } from './run';

/** How often protection is checked and repaired. */
const HEAL_MS = 2 * 60 * 1000;

const current = process.platform;
if (!isSupported(current)) {
  console.error(`Unsupported platform: ${current}`);
  process.exit(1);
}
const platform: Platform = current;

const paths = daemonPaths(platform, process.env);
mkdirSync(paths.dataDir, { recursive: true, mode: 0o700 });

/** An append-only record of what happened (later shared with accountability partners). */
function record(event: Record<string, unknown>): void {
  try {
    appendFileSync(paths.eventsFile, `${JSON.stringify({ at: new Date().toISOString(), ...event })}\n`, { mode: 0o600 });
  } catch { /* the data folder may have just been removed */ }
}

function appVersion(): string {
  try {
    return String(JSON.parse(readFileSync(join(__dirname, '..', '..', '..', 'package.json'), 'utf8')).version ?? '');
  } catch {
    return '';
  }
}

const syncer = new CloudSyncer(() => service);
const service = new SteadfastService(new SettingsStore(paths.settingsFile), platform, runDirect, () => new Date(), runProbe, {
  mode: 'service',
  onRepair: (problems) => record({ type: 'repair', problems: problems.map((p) => p.key) }),
  onCloudEvent: () => syncer.kick(),
  version: appVersion(),
});

let healing = false;
async function heal(): Promise<void> {
  if (healing) return;
  healing = true;
  try {
    await service.selfHeal();
  } catch (error) {
    record({ type: 'error', message: (error as Error).message });
  } finally {
    healing = false;
  }
}

async function removeSelf(): Promise<void> {
  record({ type: 'removed' });
  syncer.stop();
  // Tell partners before going away (the app keeps the queue too, in case this can't get through).
  await Promise.race([syncer.now(), new Promise((r) => setTimeout(r, 8000))]);
  try {
    await runDirect(buildRemoveScript(platform));
  } finally {
    process.exit(0);
  }
}

serve(handlersFor(backendFor(service, () => void removeSelf())), paths.endpoint)
  .then(() => {
    record({ type: 'start', pid: process.pid });
    setTimeout(() => void heal(), 5000);
    setInterval(() => void heal(), HEAL_MS);
    syncer.start();
  })
  .catch((error: Error) => {
    console.error(`Could not listen: ${error.message}`);
    process.exit(1); // the OS starts the service again
  });

for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(0));
