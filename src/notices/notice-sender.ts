import type { NoticeBody } from './notice';
import type { NoticeStore } from './notice-store';

/** How long the notification service has to answer one notice before that counts as a refusal. */
export const ANSWER_TIMEOUT_MS = 2000;
const FIRST_RETRY_MS = 500;
const LONGEST_RETRY_MS = 5000;

/** The wait after the `failures`-th refusal, before the notice is sent again: 0.5s, then doubling, at most 5s. */
export function retryDelay(failures: number): number {
  return Math.min(FIRST_RETRY_MS * 2 ** (failures - 1), LONGEST_RETRY_MS);
}

/**
 * Sends the notices to the notification service at `url`, until it accepts each one with a 2xx. Each notice has its own
 * loop: a refused or silent notice waits its own retry delay, and holds up no other. A notice is sent again with the same
 * body, so the service can tell it is the same notice. Once accepted, it is marked so and never sent again. Without a
 * `url`, nothing is sent.
 */
export class NoticeSender {
  private readonly loops = new Map<string, Promise<void>>();
  private readonly aborter = new AbortController();
  private stopped = false;

  constructor(
    private readonly store: NoticeStore,
    private readonly url: string | undefined,
  ) {}

  /**
   * Starts sending every notice not yet accepted and not already being sent. Call it when the server starts, so that
   * notices left by a stop are sent, and after each booking is recorded.
   */
  async wake(): Promise<void> {
    if (this.url === undefined || this.stopped) {
      return;
    }
    for (const notice of await this.store.unaccepted()) {
      if (!this.loops.has(notice.id)) {
        this.loops.set(
          notice.id,
          this.sendUntilAccepted(notice).finally(() => this.loops.delete(notice.id)),
        );
      }
    }
  }

  /** Stops sending: what is in flight is cancelled, and nothing is marked that was not accepted. */
  async stop(): Promise<void> {
    this.stopped = true;
    this.aborter.abort();
    await Promise.all([...this.loops.values()]);
  }

  private async sendUntilAccepted(notice: NoticeBody): Promise<void> {
    for (let failures = 0; ; failures++) {
      if (await this.deliver(notice)) {
        await this.store.markAccepted(notice.id, new Date().toISOString());
        return;
      }
      if (this.stopped) {
        return;
      }
      await this.pause(retryDelay(failures + 1));
      if (this.stopped) {
        return;
      }
    }
  }

  /** Sends the notice once. True when the service accepted it with a 2xx. */
  private async deliver(notice: NoticeBody): Promise<boolean> {
    try {
      const response = await fetch(this.url as string, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(notice),
        signal: AbortSignal.any([this.aborter.signal, AbortSignal.timeout(ANSWER_TIMEOUT_MS)]),
      });
      await response.body?.cancel();
      return response.status >= 200 && response.status < 300;
    } catch {
      return false;
    }
  }

  /** Waits `ms` milliseconds, or until the sender stops. */
  private pause(ms: number): Promise<void> {
    const signal = this.aborter.signal;
    return new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      signal.addEventListener('abort', done, { once: true });
    });
  }
}
