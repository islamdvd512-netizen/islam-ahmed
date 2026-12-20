import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { Hub } from './hub.js';
import { PushNotifier, vapidKeys } from './push.js';

const SWEEP_EVERY_MS = 5 * 60_000;

const config = loadConfig();
const db = openDb(config.dataDir);
const vapid = vapidKeys(db);
const hub = new Hub(db);
hub.setNotifier(new PushNotifier(db, vapid, config.pushContact));

const staticDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const handle = createApp(hub, { publicUrl: config.publicUrl, vapidPublicKey: vapid.publicKey, trustProxy: config.trustProxy, staticDir });
const server = createServer((req, res) => void handle(req, res));
server.headersTimeout = 15_000;
server.requestTimeout = 30_000;

const sweep = () => {
  try {
    const n = hub.sweep();
    if (n) console.log(`offline alerts for ${n} device(s)`);
  } catch (error) {
    console.error('sweep failed:', error);
  }
};
const timer = setInterval(sweep, SWEEP_EVERY_MS);
setTimeout(sweep, 10_000).unref();

server.listen(config.port, config.host, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  console.log(`Steadfast partner server on port ${port}, public address ${config.publicUrl}`);
});

function stop() {
  clearInterval(timer);
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
