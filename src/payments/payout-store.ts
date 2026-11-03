import { randomUUID } from 'node:crypto';
import type { Database } from '../database';
import type { DayOfWeek } from '../listings/arrival-days';

/**
 * A payout as its host lists it, under the provider's id: of the bookings `bookingIds`, which it pays, the amount the provider
 * gave back. `reference` is what the provider was given: the booking's id for one booking, else the payout's own id.
 * It is pending until the provider says it is `paid` or `failed`, and both are final.
 */
export interface Payout {
  readonly id: string;
  readonly reference: string;
  readonly bookingIds: readonly string[];
  readonly amount: number;
  readonly status: 'pending' | 'paid' | 'failed';
  readonly createdAt: string;
}

/**
 * A booking that may be paid out: its stay is confirmed or cancelled, it was paid, and its host's payout account is enabled.
 * Nothing is known of its refunds here, nor of its check-in date against the time (see the payout job). `fee` is the
 * provider's fee for its payment, and `schedule` and `weekday` the schedule its host has (see the payout schedule).
 */
export interface PayoutCandidate {
  readonly bookingId: string;
  readonly hostId: string;
  readonly accountId: string;
  readonly checkIn: string;
  readonly total: number;
  readonly fee: number;
  readonly schedule: 'daily' | 'weekly';
  readonly weekday: DayOfWeek | null;
}

/** What a payout pays of one booking, in cents: its due amount, as the payout job worked it out. */
export interface PayoutLine {
  readonly bookingId: string;
  readonly amount: number;
}

/**
 * A payout OpenStay is to ask the provider for, as it is kept: what it pays, and the key it is asked with. It is asked
 * again with the same key until the provider answers.
 */
export interface RequestedPayout {
  readonly id: string;
  readonly accountId: string;
  readonly reference: string;
  readonly amount: number;
  readonly key: string;
}

interface CandidateRow {
  booking_id: string;
  host_id: string;
  account_id: string;
  check_in: string;
  total: number;
  fee: number;
  schedule: 'daily' | 'weekly';
  weekday: DayOfWeek | null;
}

interface RequestedRow {
  id: string;
  account_id: string;
  reference: string;
  amount: number;
  idempotency_key: string;
}

interface PayoutRow {
  id: string;
  provider_id: string;
  reference: string;
  amount: number;
  status: Payout['status'];
  created_at: string;
}

/** Reads and writes payouts in the database. */
export class PayoutStore {
  constructor(private readonly db: Database) {}

  /**
   * The bookings that may be paid out, the oldest first: confirmed or cancelled, paid at least once, of a host whose payout
   * account is enabled, and with no payout of theirs pending or paid. A lapsed booking is never one: its payment is refunded
   * in full. Nor is one with a dispute open, which is held until it closes, or one with a dispute lost, which is paid nothing
   * more: a dispute won leaves it one as before.
   */
  async candidates(): Promise<PayoutCandidate[]> {
    const rows = await this.db.all<CandidateRow>(
      `SELECT bookings.id AS booking_id, bookings.host_id, payout_accounts.id AS account_id, bookings.check_in,
           bookings.total,
           COALESCE((SELECT SUM(payments.fee) FROM payments
             WHERE payments.booking_id = bookings.id AND payments.status = 'succeeded'), 0) AS fee,
           COALESCE(payout_schedules.schedule, 'daily') AS schedule, payout_schedules.weekday
         FROM bookings
         JOIN payout_accounts ON payout_accounts.host_id = bookings.host_id AND payout_accounts.status = 'enabled'
         LEFT JOIN payout_schedules ON payout_schedules.host_id = bookings.host_id
         WHERE bookings.status IN ('confirmed', 'cancelled')
           AND EXISTS (SELECT 1 FROM payments WHERE payments.booking_id = bookings.id AND payments.status = 'succeeded')
           AND NOT EXISTS (SELECT 1 FROM payout_bookings
             JOIN payouts ON payouts.id = payout_bookings.payout_id
             WHERE payout_bookings.booking_id = bookings.id AND payouts.status IN ('pending', 'paid'))
           AND NOT EXISTS (SELECT 1 FROM disputes WHERE disputes.booking_id = bookings.id AND disputes.status IN ('open', 'lost'))
         ORDER BY bookings.seq`,
    );
    return rows.map(row => ({
      bookingId: row.booking_id,
      hostId: row.host_id,
      accountId: row.account_id,
      checkIn: row.check_in,
      total: row.total,
      fee: row.fee,
      schedule: row.schedule,
      weekday: row.weekday,
    }));
  }

  /**
   * Keeps a payout to be asked for, of `lines`, before the provider is asked: a crash after the provider opened it then leaves
   * the same payout to ask again, not a second one. A payout of one booking is referenced by the booking, and asked with the
   * key `payout:<booking>`, with `:<n>` after the `n` payouts of that booking so far, failed ones included, as before. A payout
   * of several is referenced by its own id, and asked with `payout:<id>`.
   */
  async keep(hostId: string, accountId: string, lines: readonly PayoutLine[], at: string): Promise<RequestedPayout> {
    return this.db.transaction(async () => {
      const id = randomUUID();
      const amount = lines.reduce((sum, line) => sum + line.amount, 0);
      let reference: string = id;
      let key = `payout:${id}`;
      if (lines.length === 1) {
        const [line] = lines;
        const earlier = await this.db.get<{ count: number }>(
          'SELECT COUNT(*) AS count FROM payout_bookings WHERE booking_id = $1',
          [line.bookingId],
        );
        const attempts = earlier?.count ?? 0;
        reference = line.bookingId;
        key = attempts === 0 ? `payout:${line.bookingId}` : `payout:${line.bookingId}:${attempts}`;
      }
      await this.db.run(
        "INSERT INTO payouts (id, reference, host_id, account_id, idempotency_key, amount, status, created_at) VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7)",
        [id, reference, hostId, accountId, key, amount, at],
      );
      for (const line of lines) {
        await this.db.run('INSERT INTO payout_bookings (payout_id, booking_id, amount) VALUES ($1, $2, $3)', [
          id,
          line.bookingId,
          line.amount,
        ]);
      }
      return { id, accountId, reference, amount, key };
    });
  }

  /**
   * The payouts kept but not yet opened by the provider, the oldest first: each is to be asked again, with its key, for the
   * bookings it lists.
   */
  async unanswered(): Promise<Array<RequestedPayout & { readonly bookingIds: readonly string[] }>> {
    const rows = await this.db.all<RequestedRow>(
      "SELECT id, account_id, reference, amount, idempotency_key FROM payouts WHERE provider_id IS NULL AND status = 'pending' ORDER BY seq",
    );
    const result = [];
    for (const row of rows) {
      const lines = await this.db.all<{ booking_id: string }>(
        `SELECT payout_bookings.booking_id FROM payout_bookings
           JOIN bookings ON bookings.id = payout_bookings.booking_id
           WHERE payout_bookings.payout_id = $1 ORDER BY bookings.seq`,
        [row.id],
      );
      result.push({
        id: row.id,
        accountId: row.account_id,
        reference: row.reference,
        amount: row.amount,
        key: row.idempotency_key,
        bookingIds: lines.map(line => line.booking_id),
      });
    }
    return result;
  }

  /** What a booking's payout counts on: its total, the fee of its payment, and whether a dispute of it is open or lost. */
  async bookingFacts(
    bookingId: string,
  ): Promise<{ total: number; fee: number; disputeOpen: boolean; disputeLost: boolean }> {
    const row = await this.db.get<{ total: number; fee: number; open: boolean; lost: boolean }>(
      `SELECT bookings.total,
           COALESCE((SELECT SUM(payments.fee) FROM payments
             WHERE payments.booking_id = bookings.id AND payments.status = 'succeeded'), 0) AS fee,
           EXISTS (SELECT 1 FROM disputes WHERE disputes.booking_id = bookings.id AND disputes.status = 'open') AS open,
           EXISTS (SELECT 1 FROM disputes WHERE disputes.booking_id = bookings.id AND disputes.status = 'lost') AS lost
         FROM bookings WHERE bookings.id = $1`,
      [bookingId],
    );
    if (row === undefined) {
      throw new Error(`the booking ${bookingId} of a payout is not kept`);
    }
    return { total: row.total, fee: row.fee, disputeOpen: row.open, disputeLost: row.lost };
  }

  /**
   * Sets what each booking of the kept payout `id` pays now, and the payout's amount as their sum, while the provider has not
   * opened it. A payout the provider opened keeps what it gave back.
   */
  async reprice(id: string, lines: readonly PayoutLine[]): Promise<void> {
    await this.db.transaction(async () => {
      for (const line of lines) {
        await this.db.run('UPDATE payout_bookings SET amount = $1 WHERE payout_id = $2 AND booking_id = $3', [
          line.amount,
          id,
          line.bookingId,
        ]);
      }
      await this.db.run(
        'UPDATE payouts SET amount = (SELECT COALESCE(SUM(amount), 0) FROM payout_bookings WHERE payout_id = $1) WHERE id = $1 AND provider_id IS NULL',
        [id],
      );
    });
  }

  /**
   * The provider opened the payout `id` as `providerId`, for `amount`, which it gave back. Only a payout not opened yet is
   * changed: one opened already keeps what it was.
   */
  async opened(id: string, providerId: string, amount: number): Promise<void> {
    await this.db.run('UPDATE payouts SET provider_id = $1, amount = $2 WHERE id = $3 AND provider_id IS NULL', [
      providerId,
      amount,
      id,
    ]);
  }

  /**
   * The provider says the payout `providerId` is paid, at `at`, when its webhook was handled. Only a pending payout can be:
   * an unknown one changes nothing.
   */
  async markPaid(providerId: string, at: string): Promise<void> {
    await this.db.run(
      "UPDATE payouts SET status = 'paid', paid_at = $1 WHERE provider_id = $2 AND status = 'pending'",
      [at, providerId],
    );
  }

  /** The provider says the payout `providerId` failed. Only a pending payout can fail: an unknown one changes nothing. */
  async markFailed(providerId: string): Promise<void> {
    await this.db.run("UPDATE payouts SET status = 'failed' WHERE provider_id = $1 AND status = 'pending'", [
      providerId,
    ]);
  }

  /**
   * The payouts of a host the provider opened, the most recent first, failed ones included: a failed payout is owed again and
   * paid by the one that replaces it, which is listed too, so the host sees both and only the replacement can read paid. Each
   * lists its bookings, in the order they were made.
   */
  async forHost(hostId: string): Promise<Payout[]> {
    const rows = await this.db.all<PayoutRow>(
      'SELECT id, provider_id, reference, amount, status, created_at FROM payouts WHERE host_id = $1 AND provider_id IS NOT NULL ORDER BY created_at DESC, seq DESC',
      [hostId],
    );
    const lines = await this.db.all<{ payout_id: string; booking_id: string }>(
      `SELECT payout_bookings.payout_id, payout_bookings.booking_id
         FROM payout_bookings
         JOIN payouts ON payouts.id = payout_bookings.payout_id
         JOIN bookings ON bookings.id = payout_bookings.booking_id
         WHERE payouts.host_id = $1 AND payouts.provider_id IS NOT NULL
         ORDER BY bookings.seq`,
      [hostId],
    );
    const bookingsOf = new Map<string, string[]>();
    for (const line of lines) {
      bookingsOf.set(line.payout_id, [...(bookingsOf.get(line.payout_id) ?? []), line.booking_id]);
    }
    return rows.map(row => ({
      id: row.provider_id,
      reference: row.reference,
      bookingIds: bookingsOf.get(row.id) ?? [],
      amount: row.amount,
      status: row.status,
      createdAt: row.created_at,
    }));
  }
}
