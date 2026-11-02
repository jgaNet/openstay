/**
 * The payments' table, created with the application's database (Bootstrap/Fastify/database.ts). A booking owes one payment,
 * and the provider's payment id is one payment's alone: both are unique, so a second payment for a booking is a conflict.
 * `fee` is the provider's, in cents, once it says the payment succeeded (docs/adr/0029). `action_url` is where the traveller acts
 * while the provider waits for that action (docs/adr/0030). `refund` says whether the whole payment is owed back, for a payment
 * taken after its booking lapsed, or the provider was asked for it (docs/adr/0032-unpaid-bookings-lapse.md). `refund` is owed,
 * pending or refunded; `refund_amount` is what the refund in hand is for, `refunded` what the provider refunded so far, and
 * `refund_attempts` the refunds it failed (docs/adr/0033-refunds-through-the-provider.md).
 */
export const paymentSchema = `
  CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    booking_id TEXT NOT NULL UNIQUE,
    traveller_id TEXT NOT NULL,
    amount INTEGER NOT NULL,
    status TEXT NOT NULL,
    provider_payment_id TEXT UNIQUE,
    pay_url TEXT,
    action_url TEXT,
    fee INTEGER NOT NULL DEFAULT 0,
    refund TEXT,
    refund_amount INTEGER NOT NULL DEFAULT 0,
    refunded INTEGER NOT NULL DEFAULT 0,
    provider_refund_id TEXT,
    refund_attempts INTEGER NOT NULL DEFAULT 0,
    version INTEGER NOT NULL
  );
`;
