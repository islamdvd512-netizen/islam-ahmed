import * as webPush from 'web-push';
import { type Db, getMeta, setMeta } from './db.js';
import type { Notifier, PushMessage } from './hub.js';

export interface Vapid {
  publicKey: string;
  privateKey: string;
}

/** Push-service keys are made once and kept in the database, so phones stay subscribed across restarts. */
export function vapidKeys(db: Db, env: NodeJS.ProcessEnv = process.env): Vapid {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
  const stored = getMeta(db, 'vapid');
  if (stored) return JSON.parse(stored) as Vapid;
  const keys = webPush.generateVAPIDKeys();
  setMeta(db, 'vapid', JSON.stringify(keys));
  return keys;
}

type Send = (subscription: webPush.PushSubscription, payload: string, options: webPush.RequestOptions) => Promise<unknown>;

/**
 * Web Push straight to the partner's phone or browser. The message is encrypted for that browser,
 * so the push service (Google, Apple, Mozilla) can't read it. It carries only the alert kind and device name.
 */
export class PushNotifier implements Notifier {
  private readonly send: Send;

  constructor(
    private readonly db: Db,
    vapid: Vapid,
    contact: string,
    send?: Send,
  ) {
    if (send) this.send = send;
    else {
      webPush.setVapidDetails(contact.startsWith('mailto:') || contact.startsWith('https:') ? contact : `mailto:${contact}`, vapid.publicKey, vapid.privateKey);
      this.send = (s, p, o) => webPush.sendNotification(s, p, o);
    }
  }

  async notify(partnerIds: string[], message: PushMessage): Promise<void> {
    if (partnerIds.length === 0) return;
    const marks = partnerIds.map(() => '?').join(',');
    const subscriptions = this.db
      .prepare(
        `SELECT s.endpoint, s.p256dh, s.auth, p.lang FROM push_subscriptions s JOIN partners p ON p.id = s.partner_id
         WHERE s.partner_id IN (${marks})`,
      )
      .all(...partnerIds);
    const urgency = message.alert.severity === 'urgent' ? 'high' : 'normal';
    await Promise.all(
      subscriptions.map(async (r) => {
        const endpoint = String(r.endpoint);
        try {
          // The phone writes the words itself, in the partner's language.
          const payload = JSON.stringify({ alert: message.alert, lang: String(r.lang) });
          await this.send({ endpoint, keys: { p256dh: String(r.p256dh), auth: String(r.auth) } }, payload, {
            TTL: 7 * 24 * 3600,
            urgency,
            timeout: 10_000,
          });
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          // The browser unsubscribed or the subscription expired: forget it.
          if (status === 404 || status === 410) this.db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
          else console.error(`push to ${new URL(endpoint).host} failed:`, status ?? (error instanceof Error ? error.message : error));
        }
      }),
    );
  }
}
