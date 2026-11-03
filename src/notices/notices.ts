import { randomUUID } from 'node:crypto';
import type { Database } from '../database';

/** What a notice tells its host: a booking made on an instant listing, or a request made on one that asks first. */
export type NoticeKind = 'booking-confirmed' | 'booking-requested';

/** A notice as the notification service receives it. */
export interface Notice {
  id: string;
  kind: NoticeKind;
  hostId: string;
  bookingId: string;
}

/** How long the service has to answer one attempt. An attempt it does not answer in time has failed. */
export const NOTICE_TIMEOUT_MS = 2000;
/** The wait before the first retry, and the longest wait between later ones. Each is within the limits the service needs. */
const FIRST_RETRY_MS = 500;
const LONGEST_RETRY_MS = 4000;

/**
 * The notification service's URL, from `NOTIFY_URL`. Unset or blank means no service: nothing is sent. Anything else
 * that is not an http or https URL stops the application from starting.
 */
export function notifyUrlFromEnvironment(value: string | undefined): string | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const url = value.trim();
  let protocol: string;
  try {
    protocol = new URL(url).protocol;
  } catch {
    throw new Error('NOTIFY_URL must be an http or https URL');
  }
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new Error('NOTIFY_URL must be an http or https URL');
  }
  return url;
}

/**
 * Sends the notices of new bookings to the notification service. A notice is written in the transaction that makes its
 * booking (`record`), so it survives a crash, and it is sent until the service accepts it with a `2xx`: a refusal or an
 * attempt not answered within `NOTICE_TIMEOUT_MS` is sent again, with the same body, after a short wait. Each notice
 * is sent by its own loop, so one service that is slow to answer does not hold back the others. Without a URL,
 * `record` writes nothing and nothing is sent.
 *
 * Notices not yet accepted are picked up when the application is created, so a server started after a crash sends
 * what the stopped one had not delivered, and again after each new booking (`wake`).
 */
export class Notices {
  private readonly deliveries = new Map<string, Promise<void>>();
  private readonly stopping = new AbortController();

  constructor(
    private readonly database: Database,
    /** The service's URL, or `undefined` when no service is configured. */
    private readonly url: string | undefined,
  ) {
    // A failed read is not lost: the next wake, which the next booking makes, sends what is unaccepted.
    this.wake().catch(() => undefined);
  }

  /**
   * Records the notice of a booking just made, in the transaction that makes it. A booking made on a listing that asks
   * first is `booking-requested`; one confirmed at once is `booking-confirmed`.
   */
  async record(bookingId: string, hostId: string, kind: NoticeKind, at: string): Promise<void> {
    if (this.url === undefined) {
      return;
    }
    await this.database.run('INSERT INTO notices (id, booking_id, kind, host_id, created_at) VALUES (?, ?, ?, ?, ?)', [
      randomUUID(),
      bookingId,
      kind,
      hostId,
      at,
    ]);
  }

  /** Starts sending every notice not yet accepted that is not already being sent. Calling it again is harmless. */
  async wake(): Promise<void> {
    if (this.url === undefined || this.stopping.signal.aborted) {
      return;
    }
    const unaccepted = await this.database.all<{ id: string; kind: NoticeKind; host_id: string; booking_id: string }>(
      'SELECT id, kind, host_id, booking_id FROM notices WHERE accepted_at IS NULL ORDER BY created_at, seq',
    );
    for (const row of unaccepted) {
      if (this.deliveries.has(row.id)) {
        continue;
      }
      const notice: Notice = { id: row.id, kind: row.kind, hostId: row.host_id, bookingId: row.booking_id };
      const delivery = this.deliver(notice)
        // A failure writing the acceptance leaves the notice unaccepted: the next wake sends it again.
        .catch(() => undefined)
        .finally(() => this.deliveries.delete(notice.id));
      this.deliveries.set(notice.id, delivery);
    }
  }

  /**
   * Stops sending and resolves once no delivery is in progress, so the database can be closed after it. A notice still
   * unaccepted stays so, and is sent by the next application on the same database.
   */
  async stop(): Promise<void> {
    this.stopping.abort();
    await Promise.allSettled([...this.deliveries.values()]);
  }

  /** Sends one notice until it is accepted, or until the application stops. */
  private async deliver(notice: Notice): Promise<void> {
    let wait = FIRST_RETRY_MS;
    while (!this.stopping.signal.aborted) {
      if (await this.send(notice)) {
        await this.database.run('UPDATE notices SET accepted_at = ? WHERE id = ? AND accepted_at IS NULL', [
          new Date().toISOString(),
          notice.id,
        ]);
        return;
      }
      if (!(await sleep(wait, this.stopping.signal))) {
        return;
      }
      wait = Math.min(wait * 2, LONGEST_RETRY_MS);
    }
  }

  /** One attempt. It is accepted only by a `2xx` within the timeout; anything else, including no answer in time, is not. */
  private async send(notice: Notice): Promise<boolean> {
    const body = { id: notice.id, kind: notice.kind, hostId: notice.hostId, bookingId: notice.bookingId };
    const signal = AbortSignal.any([this.stopping.signal, AbortSignal.timeout(NOTICE_TIMEOUT_MS)]);
    try {
      const response = await fetch(this.url!, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
      await response.body?.cancel().catch(() => undefined);
      return response.status >= 200 && response.status < 300;
    } catch {
      return false;
    }
  }
}

/** Waits `ms`, and resolves `true`; or resolves `false` at once if `signal` aborts first. */
function sleep(ms: number, signal: AbortSignal): Promise<boolean> {
  return new Promise(resolve => {
    if (signal.aborted) {
      resolve(false);
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
