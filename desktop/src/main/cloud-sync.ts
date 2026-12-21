import { SYNC_MINUTES } from './cloud';

interface Syncable {
  cloudSync(): Promise<unknown>;
}

/**
 * Keeps one copy of the app in touch with the partner server: a check-in every 10 minutes,
 * and soon after anything partners should hear about. Only one sync runs at a time.
 */
export class CloudSyncer {
  private timer?: NodeJS.Timeout;
  private soon?: NodeJS.Timeout;
  private running?: Promise<void>;
  private again = false;

  constructor(
    private readonly target: () => Syncable | undefined,
    private readonly onDone: () => void = () => {},
    private readonly everyMs = SYNC_MINUTES * 60_000,
    private readonly delayMs = 2_000,
  ) {}

  start(): void {
    this.stop();
    this.timer = setInterval(() => void this.now(), this.everyMs);
    this.kick();
  }

  stop(): void {
    clearInterval(this.timer);
    clearTimeout(this.soon);
    this.timer = undefined;
  }

  /** Something happened: sync in a moment (several events in a row make one sync). */
  kick(): void {
    clearTimeout(this.soon);
    this.soon = setTimeout(() => void this.now(), this.delayMs);
  }

  /** Syncs now, or right after the sync that is already running. */
  async now(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        try {
          await this.target()?.cloudSync();
        } catch {
          /* recorded in the settings by the service; tried again later */
        }
      } while (this.again);
    })().finally(() => {
      this.running = undefined;
      this.onDone();
    });
    return this.running;
  }
}
