import { ConcurrencyConflictException, IResult, Result } from '@Architecture/Domain';
import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { Payout, PayoutSnapshot } from '@Contexts/Payments/Domain/Payout/Payout';
import { PayoutStatus } from '@Contexts/Payments/Domain/Payout/PayoutReadModels';
import { IPayoutRepository } from '@Contexts/Payments/Domain/Payout/Ports/IPayoutRepository';

/**
 * A payout is a row, and the bookings it pays are rows of their own (ADR 49): a daily payout pays one, a weekly one several. A booking
 * has at most one payout that is not failed: `live` is 1 while the payout is owed, pending or paid, and a partial unique index on the
 * booking refuses a second live row for it, whatever the sweep finds. A failed payout clears its rows' `live`, which leaves the bookings
 * free for the payout that gives way to it (ADR 37, ADR 38). The provider's payout id is unique where there is one, and is looked up by
 * a webhook.
 */
export const PAYOUTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS payouts (
    seq SERIAL PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    reference TEXT NOT NULL,
    host_id TEXT NOT NULL,
    provider_account_id TEXT NOT NULL,
    owed_on TEXT NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL,
    attempt INTEGER NOT NULL,
    provider_payout_id TEXT UNIQUE,
    requested_at TEXT,
    paid_at TEXT,
    version INTEGER NOT NULL
  );
  ALTER TABLE payouts ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'EUR';
  -- What the host owed Akoste and the payout deducted (ADR 161): amount is what the provider is asked, the bookings less this.
  ALTER TABLE payouts ADD COLUMN IF NOT EXISTS deducted INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS payout_bookings (
    seq SERIAL PRIMARY KEY,
    payout_id TEXT NOT NULL,
    booking_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    live INTEGER NOT NULL DEFAULT 1,
    UNIQUE (payout_id, booking_id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS payout_bookings_one_live ON payout_bookings (booking_id) WHERE live = 1;
  CREATE INDEX IF NOT EXISTS payout_bookings_by_payout ON payout_bookings (payout_id, seq);
  CREATE INDEX IF NOT EXISTS payouts_by_host ON payouts (host_id, status, requested_at);
  CREATE INDEX IF NOT EXISTS payouts_by_host_day ON payouts (host_id, owed_on);
  CREATE INDEX IF NOT EXISTS payouts_by_reference ON payouts (reference, seq);
  CREATE INDEX IF NOT EXISTS payouts_by_status ON payouts (status, seq);
`;

type PayoutRow = {
  id: string;
  reference: string;
  host_id: string;
  provider_account_id: string;
  owed_on: string;
  amount: number;
  deducted: number;
  currency: string;
  status: PayoutStatus;
  attempt: number;
  provider_payout_id: string | null;
  requested_at: string | null;
  paid_at: string | null;
  version: number;
};

type PayoutBookingRow = { payout_id: string; booking_id: string; amount: number };

/**
 * The payouts in the database. A new payout is written at version 0 and stored at 1, with its bookings; each change after that is stored
 * at the version it was read at plus one, and only if the row is still at that version (a conflict otherwise).
 */
export class PostgresPayouts implements IPayoutRepository {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payouts', PAYOUTS_SCHEMA);
  }

  async findByProviderPayoutId(providerPayoutId: string): Promise<Payout | null> {
    const row = await this.database.get<PayoutRow>(
      'SELECT * FROM payouts WHERE provider_payout_id = ?',
      providerPayoutId,
    );
    const [payout] = await this.#hydrate(row ? [row] : []);
    return payout ?? null;
  }

  async findOwed(limit: number): Promise<Payout[]> {
    // A payout is held while any of its bookings is disputed or its dispute was lost (ADR 43), or a claim on it is undecided (ADR 118).
    const rows = await this.database.all<PayoutRow>(
      `SELECT o.* FROM payouts o
        WHERE o.status = 'owed'
          AND NOT EXISTS (
            SELECT 1 FROM payout_bookings b
              JOIN payments p ON p.booking_id = b.booking_id
             WHERE b.payout_id = o.id AND (p.disputed = 1 OR COALESCE(p.dispute_outcome, '') = 'lost' OR p.held_by_claim IS NOT NULL)
          )
        ORDER BY o.seq ASC LIMIT ?`,
      limit,
    );
    return this.#hydrate(rows);
  }

  async hasLivePayout(bookingId: string): Promise<boolean> {
    const row = await this.database.get<{ one: number }>(
      'SELECT 1 AS one FROM payout_bookings WHERE booking_id = ? AND live = 1 LIMIT 1',
      bookingId,
    );
    return row !== undefined && row !== null;
  }

  async findLiveByBooking(bookingId: string): Promise<Payout | null> {
    const row = await this.database.get<PayoutRow>(
      `SELECT o.* FROM payouts o JOIN payout_bookings b ON b.payout_id = o.id
        WHERE b.booking_id = ? AND b.live = 1 LIMIT 1`,
      bookingId,
    );
    const [payout] = await this.#hydrate(row ? [row] : []);
    return payout ?? null;
  }

  async findByReference(reference: string): Promise<Payout[]> {
    const rows = await this.database.all<PayoutRow>(
      'SELECT * FROM payouts WHERE reference = ? ORDER BY seq ASC',
      reference,
    );
    return this.#hydrate(rows);
  }

  async findByHostOn(hostId: string, owedOn: string): Promise<Payout[]> {
    // A weekly host's payouts of a day are decided one sweep at a time (ADR 214, I4; ADR 217): a second sweep reads what the first opened.
    await this.database.lock(`payouts-of:${hostId}:${owedOn}`);
    const rows = await this.database.all<PayoutRow>(
      'SELECT * FROM payouts WHERE host_id = ? AND owed_on = ? ORDER BY seq ASC',
      hostId,
      owedOn,
    );
    return this.#hydrate(rows);
  }

  async save(payout: Payout): Promise<IResult<undefined>> {
    const s = payout.toSnapshot();
    try {
      if (payout.version === 0) {
        await this.database.run(
          `INSERT INTO payouts (id, reference, host_id, provider_account_id, owed_on, amount, deducted, currency, status, attempt, provider_payout_id, requested_at, paid_at, version)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          s.id,
          s.reference,
          s.hostId,
          s.providerAccountId,
          s.owedOn,
          s.amount,
          s.deducted,
          s.currency,
          s.status,
          s.attempt,
          s.providerPayoutId,
          s.requestedAt,
          s.paidAt,
        );
        for (const booking of s.bookings) {
          await this.database.run(
            'INSERT INTO payout_bookings (payout_id, booking_id, amount, live) VALUES (?, ?, ?, 1)',
            s.id,
            booking.bookingId,
            booking.amount,
          );
        }
        return Result.ok();
      }

      const changes = await this.database.run(
        `UPDATE payouts
            SET status = ?, attempt = ?, provider_payout_id = ?, requested_at = ?, paid_at = ?, version = ?
          WHERE id = ? AND version = ?`,
        s.status,
        s.attempt,
        s.providerPayoutId,
        s.requestedAt,
        s.paidAt,
        payout.version + 1,
        s.id,
        payout.version,
      );
      if (changes === 0) {
        return Result.fail(
          new ConcurrencyConflictException('Payments', 'A payout changed under this write', { id: s.id }),
        );
      }
      if (s.status === 'failed') {
        await this.database.run('UPDATE payout_bookings SET live = 0 WHERE payout_id = ?', s.id);
      }
      return Result.ok();
    } catch (error) {
      return Result.fail(error);
    }
  }

  /** The payouts with their bookings, in the order they were given. */
  async #hydrate(rows: PayoutRow[]): Promise<Payout[]> {
    if (rows.length === 0) return [];

    const placeholders = rows.map(() => '?').join(', ');
    const bookings = await this.database.all<PayoutBookingRow>(
      `SELECT payout_id, booking_id, amount FROM payout_bookings WHERE payout_id IN (${placeholders}) ORDER BY seq ASC`,
      ...rows.map(row => row.id),
    );
    return rows.map(row =>
      Payout.fromSnapshot(
        toSnapshot(
          row,
          bookings
            .filter(booking => booking.payout_id === row.id)
            .map(booking => ({ bookingId: booking.booking_id, amount: booking.amount })),
        ),
      ),
    );
  }
}

function toSnapshot(row: PayoutRow, bookings: PayoutSnapshot['bookings']): PayoutSnapshot {
  return {
    id: row.id,
    reference: row.reference,
    hostId: row.host_id,
    providerAccountId: row.provider_account_id,
    owedOn: row.owed_on,
    bookings,
    amount: row.amount,
    deducted: row.deducted ?? 0,
    currency: row.currency,
    status: row.status,
    attempt: row.attempt,
    providerPayoutId: row.provider_payout_id,
    requestedAt: row.requested_at,
    paidAt: row.paid_at,
    version: row.version,
  };
}
