import { all, Database, run, transaction } from './db';
import { lapseIfOverdue } from './money';
import { recordPayouts, sendPayouts } from './payouts';
import { PaymentProvider } from './provider';

/**
 * The work nobody asks for (request 30): bookings left unpaid lapse, refunds are asked of the provider
 * until it takes them. It runs every `intervalSeconds` at least, and sooner when woken. Every ask of the
 * provider carries a key named after what OpenStay recorded first, so that two servers, or one again
 * after a crash, ask once.
 */
export function startJobs(db: Database, provider: PaymentProvider, intervalSeconds: number) {
  let running: Promise<void> | undefined;
  let again = false;
  let stopped = false;

  const lapse = async () => {
    const now = Date.now();
    const overdue = await all(
      db,
      `SELECT id FROM bookings WHERE status = 'confirmed' AND payment_id IS NULL AND due_by IS NOT NULL AND due_by <= ?
         AND declared = 0`,
      now,
    );
    for (const booking of overdue) await transaction(db, () => lapseIfOverdue(db, String(booking.id), now));
  };

  /** Asks the provider for every refund still owed, once the payment it refunds is known (request 31). */
  const refunds = async () => {
    if (!provider.configured) return;
    const owed = await all(
      db,
      `SELECT r.id, r.booking_id, r.amount, r.attempt, COALESCE(r.payment_id, b.payment_id) AS payment
       FROM refunds r JOIN bookings b ON b.id = r.booking_id WHERE r.status = 'owed' ORDER BY r.created_at`,
    );
    for (const refund of owed) {
      if (stopped || !refund.payment) continue;
      const [id, attempt] = [String(refund.id), Number(refund.attempt)];
      const answer = await provider.post(
        '/refunds',
        { payment: String(refund.payment), amount: Number(refund.amount), reference: String(refund.booking_id) },
        `refund-${id}-${attempt}`,
      );
      if (answer.status === 200 || answer.status === 201) {
        const providerId = String(answer.body.id);
        await transaction(db, async () => {
          await run(
            db,
            'INSERT INTO refund_attempts (provider_id, refund_id) VALUES (?, ?) ON CONFLICT DO NOTHING',
            providerId,
            id,
          );
          await run(
            db,
            `UPDATE refunds SET status = 'pending', provider_id = ?, payment_id = ? WHERE id = ? AND status = 'owed'
               AND attempt = ?`,
            providerId,
            String(refund.payment),
            id,
            attempt,
          );
        });
      } else if (answer.status >= 400 && answer.status < 500)
        // Refused: asked again at the next run, under a new key, since the provider would replay a refusal.
        await run(
          db,
          `UPDATE refunds SET attempt = attempt + 1 WHERE id = ? AND status = 'owed' AND attempt = ?`,
          id,
          attempt,
        );
    }
  };

  const work = async () => {
    do {
      again = false;
      try {
        await lapse();
        await refunds();
        if (provider.configured) {
          await recordPayouts(db);
          await sendPayouts(db, provider);
        }
      } catch {
        // the store or the provider is busy: the next run tries again
      }
    } while (again && !stopped);
  };

  const wake = () => {
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    running = work().finally(() => (running = undefined));
  };

  const timer = setInterval(wake, intervalSeconds * 1000);
  return {
    wake: () => setImmediate(wake),
    async stop() {
      stopped = true;
      clearInterval(timer);
      await running;
    },
  };
}
