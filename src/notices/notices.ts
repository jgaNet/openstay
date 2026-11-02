import { randomUUID } from 'node:crypto';
import type { Database } from '../database';

/** What a notice tells the host: a booking confirmed at once, or a request waiting for the host's decision. */
export type NoticeKind = 'booking-confirmed' | 'booking-requested';

/** A notice the notification service has not accepted yet: its own id, what it says, and the booking it is about. */
export interface Notice {
  id: string;
  kind: NoticeKind;
  hostId: string;
  bookingId: string;
}

/** The longest the notification service may take to answer one notice, in milliseconds. */
export const NOTICE_TIMEOUT_MS = 2_000;
/** The wait before the first resend of a notice the service refused, in milliseconds. */
export const FIRST_RESEND_MS = 1_000;
/** The longest wait between two attempts at one notice, in milliseconds. */
export const MAX_RESEND_MS = 5_000;

/** Checks the notification service's address (`NOTIFY_URL`): an http or https address. Returns it. */
export function checkNotifyUrl(url: string): string {
  let protocol: string;
  try {
    protocol = new URL(url).protocol;
  } catch {
    throw new Error('NOTIFY_URL is an http or https address');
  }
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error('NOTIFY_URL is an http or https address');
  }
  return url;
}

/**
 * Sends the host notices of the bookings the application makes, to the notification service at `url`. Without a `url`
 * nothing is recorded and nothing is sent.
 *
 * A notice is written in the same transaction as the booking it is about, so a booking that was recorded has its notice
 * and one that was not has none. It is sent once the transaction has committed, and sent again, with the same id and
 * body, until the service answers with a 2xx: a notice the service accepted is marked in the database and never sent
 * again. The same id lets the service recognise a notice sent twice, after a crash between its acceptance and the mark.
 * Starting the application sends every notice not yet accepted, so a server killed mid-way resumes where it stopped.
 */
export class Notices {
  private readonly deliveries = new Map<string, Promise<void>>();
  private readonly aborts = new AbortController();
  private stopped = false;

  constructor(
    private readonly database: Database,
    private readonly url?: string,
  ) {}

  /**
   * Records the notice of a new booking. Call it inside the transaction that makes the booking. Returns the notice to
   * `deliver` once that transaction has committed, or `undefined` when no service is configured.
   */
  async record(bookingId: string, hostId: string, kind: NoticeKind, at: string): Promise<Notice | undefined> {
    if (this.url === undefined) {
      return undefined;
    }
    const notice: Notice = { id: randomUUID(), kind, hostId, bookingId };
    await this.database
      .prepare('INSERT INTO notices (id, booking_id, host_id, kind, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(notice.id, bookingId, hostId, kind, at);
    return notice;
  }

  /** Sends a notice in the background, until the service accepts it. Call it once the notice's transaction has committed. */
  async deliver(notice: Notice): Promise<void> {
    await this.start(notice);
  }

  /** Sends, in the background, every notice the database holds that the service has not accepted yet. */
  async resume(): Promise<void> {
    if (this.url === undefined) {
      return;
    }
    const pending = (await this.database
      .prepare('SELECT id, kind, host_id, booking_id FROM notices WHERE accepted_at IS NULL ORDER BY created_at, id')
      .all()) as unknown as { id: string; kind: NoticeKind; host_id: string; booking_id: string }[];
    for (const row of pending) {
      await this.start({ id: row.id, kind: row.kind, hostId: row.host_id, bookingId: row.booking_id });
    }
  }

  /**
   * Stops sending: the attempt in flight is abandoned and the wait before a resend ends. A notice not yet accepted stays in
   * the database, to be sent when the application starts again. Waits until every sender has finished, so the database
   * can be closed after it returns.
   */
  async stop(): Promise<void> {
    this.stopped = true;
    this.aborts.abort();
    await Promise.allSettled([...this.deliveries.values()]);
  }

  private async start(notice: Notice): Promise<void> {
    const url = this.url;
    if (url === undefined || this.stopped || this.deliveries.has(notice.id)) {
      return;
    }
    const delivery = this.sendUntilAccepted(notice, url).finally(() => this.deliveries.delete(notice.id));
    this.deliveries.set(notice.id, delivery);
  }

  /** Sends the notice, and resends it after each refusal, until it is accepted or the application stops. Never rejects. */
  private async sendUntilAccepted(notice: Notice, url: string): Promise<void> {
    let refusals = 0;
    while (!this.stopped) {
      if ((await this.attempt(notice, url)) && (await this.markAccepted(notice.id))) {
        return;
      }
      refusals += 1;
      await sleep(Math.min(FIRST_RESEND_MS * 2 ** (refusals - 1), MAX_RESEND_MS), this.aborts.signal);
    }
  }

  /** One attempt: true when the service answers with a 2xx within `NOTICE_TIMEOUT_MS`. Never rejects. */
  private async attempt(notice: Notice, url: string): Promise<boolean> {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: notice.id, kind: notice.kind, hostId: notice.hostId, bookingId: notice.bookingId }),
        signal: AbortSignal.any([this.aborts.signal, AbortSignal.timeout(NOTICE_TIMEOUT_MS)]),
      });
      const accepted = response.ok;
      await response.text();
      return accepted;
    } catch {
      return false;
    }
  }

  /** Marks a notice the service accepted. False when the database could not be written: the notice is then sent again. */
  private async markAccepted(id: string): Promise<boolean> {
    try {
      await this.database.prepare('UPDATE notices SET accepted_at = ? WHERE id = ?').run(new Date().toISOString(), id);
      return true;
    } catch {
      return false;
    }
  }
}

/** Waits `ms` milliseconds, or until `signal` aborts, whichever comes first. Never rejects. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}
