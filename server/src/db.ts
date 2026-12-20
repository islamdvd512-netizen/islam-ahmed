import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS devices (
     id TEXT PRIMARY KEY,
     token_hash TEXT NOT NULL UNIQUE,
     name TEXT NOT NULL,
     platform TEXT NOT NULL,
     lang TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     last_seen INTEGER,
     status TEXT,
     offline_since INTEGER
   )`,
  `CREATE TABLE IF NOT EXISTS partners (
     id TEXT PRIMARY KEY,
     token_hash TEXT NOT NULL UNIQUE,
     name TEXT NOT NULL,
     public_key TEXT NOT NULL,
     lang TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS links (
     device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
     partner_id TEXT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
     created_at INTEGER NOT NULL,
     offline_hours INTEGER NOT NULL DEFAULT 24,
     offline_notified INTEGER NOT NULL DEFAULT 0,
     alerts_after INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (device_id, partner_id)
   )`,
  `CREATE TABLE IF NOT EXISTS invites (
     code_hash TEXT PRIMARY KEY,
     device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
     created_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS alerts (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
     kind TEXT NOT NULL,
     params TEXT NOT NULL,
     at INTEGER NOT NULL,
     created_at INTEGER NOT NULL
   )`,
  `CREATE INDEX IF NOT EXISTS alerts_device ON alerts (device_id, id DESC)`,
  `CREATE TABLE IF NOT EXISTS requests (
     id TEXT PRIMARY KEY,
     device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
     action TEXT NOT NULL,
     reason TEXT NOT NULL,
     created_at INTEGER NOT NULL,
     expires_at INTEGER NOT NULL,
     status TEXT NOT NULL,
     decided_by TEXT,
     decided_at INTEGER,
     approval_expires TEXT,
     signature TEXT
   )`,
  `CREATE INDEX IF NOT EXISTS requests_device ON requests (device_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS push_subscriptions (
     endpoint TEXT PRIMARY KEY,
     partner_id TEXT NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
     p256dh TEXT NOT NULL,
     auth TEXT NOT NULL,
     created_at INTEGER NOT NULL
   )`,
];

export type Db = DatabaseSync;

/** Opens (or creates) the database. Pass ':memory:' for tests. */
export function openDb(location: string): Db {
  if (location !== ':memory:') mkdirSync(location, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(location === ':memory:' ? location : join(location, 'steadfast.db'));
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  for (const statement of SCHEMA) db.exec(statement);
  return db;
}

export function getMeta(db: Db, key: string): string | undefined {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key);
  return row ? String(row.value) : undefined;
}

export function setMeta(db: Db, key: string, value: string): void {
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

/** Runs work in one transaction. */
export function tx<T>(db: Db, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
