/**
 * The payments' table, created with the application's database (Bootstrap/Fastify/database.ts). A booking owes one payment,
 * and the provider's payment id is one payment's alone: both are unique, so a second payment for a booking is a conflict.
 * `fee` is the provider's, in cents, once it says the payment succeeded (docs/adr/0029). `action_url` is where the traveller acts
 * while the provider waits for that action (docs/adr/0030). `refund` says whether the whole payment is owed back, for a payment
 * taken after its booking lapsed, or the provider was asked for it (docs/adr/0032-unpaid-bookings-lapse.md).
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
    version INTEGER NOT NULL
  );
`;
