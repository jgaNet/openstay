/**
 * The payments' tables, created with the application's database (Bootstrap/Fastify/database.ts). A booking owes one payment,
 * and the provider's payment id is one payment's alone: both are unique, so a second payment for a booking is a conflict.
 * `listing_id` is the listing the booking is for, whose host and organisation act on the payment (docs/adr/0034-host-refunds.md).
 * `host_id` is the booking's host, paid for it, and `check_in` the booking's check-in date (YYYY-MM-DD), from which the payout is due
 * (docs/adr/0035-payouts-once-per-booking.md).
 * `city` is the city the listing is in when the booking was confirmed, and `tourist_tax` the tourist tax its booking carried, collected once
 * the provider says the payment succeeded (docs/adr/0040-tourist-tax-collected.md).
 * `fee` is the provider's, in cents, once it says the payment succeeded (docs/adr/0029). `action_url` is where the traveller acts
 * while the provider waits for that action (docs/adr/0030).
 *
 * A payment's dispute, if the traveller's bank opened one, is the three `dispute_` columns: the provider's id for it, the disputed amount in
 * cents, and how it closed (`won` or `lost`), null while it is open (docs/adr/0041-disputes.md).
 *
 * Every refund of a payment is a row of `payment_refunds`, oldest first by rowid: owed, pending or refunded, with `by_account`
 * the account that refunded (null for the cancellation's or a lapse's). `attempts` counts the refunds the provider failed, and `tax` is the
 * part of the refund that is the tourist tax (docs/adr/0040-tourist-tax-collected.md). See docs/adr/0033-refunds-through-the-provider.md
 * and docs/adr/0034-host-refunds.md.
 */
export const paymentSchema = `
  CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL UNIQUE,
    listing_id TEXT NOT NULL,
    host_id TEXT NOT NULL,
    check_in TEXT NOT NULL,
    city TEXT NOT NULL,
    traveller_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    tourist_tax INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    provider_payment_id TEXT UNIQUE,
    pay_url TEXT,
    action_url TEXT,
    fee INTEGER NOT NULL DEFAULT 0,
    dispute_id TEXT,
    dispute_amount INTEGER,
    dispute_outcome TEXT,
    version INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS payment_refunds (
    id TEXT PRIMARY KEY,
    payment_id TEXT NOT NULL REFERENCES payments (id),
    amount INTEGER NOT NULL,
    reason TEXT NOT NULL,
    by_account TEXT,
    state TEXT NOT NULL,
    provider_refund_id TEXT UNIQUE,
    attempts INTEGER NOT NULL DEFAULT 0,
    tax INTEGER NOT NULL DEFAULT 0,
    at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS payment_refunds_by_payment ON payment_refunds (payment_id);
`;
