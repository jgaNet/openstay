import { PostgresDatabase } from '@Architecture/Infrastructure/Postgres/PostgresDatabase';

import { IDirectPaymentLedger } from '@Contexts/Payments/Application/Ports/IDirectPaymentLedger';

/**
 * The bookings the host declared paid directly, one line per booking, with the amount and the moment of the declaration at Port Ouvert's
 * clock (feature 83, ADR 84). A booking is written once: a second declaration keeps the first moment.
 */
export const DIRECT_PAYMENTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS direct_payments (
    booking_id TEXT PRIMARY KEY,
    amount INTEGER NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS direct_payments_by_at ON direct_payments (at);
`;

export class PostgresDirectPayments implements IDirectPaymentLedger {
  constructor(private readonly database: PostgresDatabase) {
    database.declare('payments', DIRECT_PAYMENTS_SCHEMA);
  }

  async record(bookingId: string, amount: number, at: string): Promise<void> {
    await this.database.run(
      'INSERT INTO direct_payments (booking_id, amount, at) VALUES (?, ?, ?) ON CONFLICT (booking_id) DO NOTHING',
      bookingId,
      amount,
      at,
    );
  }
}
