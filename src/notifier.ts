import { all, Database, one, run, transaction } from './db';

/** How long a notice is held by the attempt that claimed it: longer than an attempt can last. */
const LEASE_MS = 3000;
const ATTEMPT_TIMEOUT_MS = 2000;
const POLL_MS = 100;

/** The wait after the n-th failed attempt: the first retry within a second, none later than five. */
export const backoff = (attempts: number) => Math.min(500 * 2 ** (attempts - 1), 4000);

/**
 * Sends the notices recorded with the bookings (the outbox) to the notification service until it
 * accepts each one. A notice is claimed in a transaction before it is sent, so that two servers on one
 * file do not send it at once; a server killed mid-attempt leaves the claim to lapse, and the notice is
 * sent again, under the same id.
 */
export function startNotifier(db: Database, url: string) {
  let stopped = false;
  let polling = false;
  const inFlight = new Set<Promise<void>>();

  const claim = () =>
    transaction(db, async () => {
      const now = Date.now();
      const due = await all(
        db,
        'SELECT * FROM notices WHERE accepted_at IS NULL AND next_attempt_at <= ? ORDER BY next_attempt_at LIMIT 20',
        now,
      );
      for (const notice of due)
        await run(
          db,
          'UPDATE notices SET next_attempt_at = ?, attempts = attempts + 1 WHERE id = ?',
          now + LEASE_MS,
          String(notice.id),
        );
      return due;
    });

  const attempt = async (id: string, body: string) => {
    let accepted = false;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
      });
      await response.arrayBuffer().catch(() => undefined);
      accepted = response.status >= 200 && response.status < 300;
    } catch {
      accepted = false;
    }
    if (stopped) return;
    await transaction(db, async () => {
      if (accepted) await run(db, 'UPDATE notices SET accepted_at = ? WHERE id = ?', Date.now(), id);
      else {
        const row = await one(db, 'SELECT attempts FROM notices WHERE id = ?', id);
        await run(
          db,
          'UPDATE notices SET next_attempt_at = ? WHERE id = ? AND accepted_at IS NULL',
          Date.now() + backoff(Number(row?.attempts ?? 1)),
          id,
        );
      }
    });
  };

  const poll = async () => {
    if (stopped || polling) return;
    polling = true;
    try {
      for (const notice of await claim()) {
        const body = JSON.stringify({
          id: notice.id,
          kind: notice.kind,
          hostId: notice.host_id,
          bookingId: notice.booking_id,
        });
        const sending = attempt(String(notice.id), body).catch(() => undefined);
        inFlight.add(sending);
        void sending.finally(() => inFlight.delete(sending));
      }
    } catch {
      // the file is busy: the next poll tries again
    } finally {
      polling = false;
    }
  };

  const timer = setInterval(() => void poll(), POLL_MS);
  void poll();
  return {
    wake: () => setImmediate(() => void poll()),
    async stop() {
      stopped = true;
      clearInterval(timer);
      await Promise.allSettled([...inFlight]);
    },
  };
}
