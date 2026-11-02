# 35. Payouts: once per booking, after the check-in, through the provider

## Context

Feature 33 pays each host what the stay earned them: the booking's total, less the provider's fee for its payment, less what was
refunded of it, once the check-in has begun in UTC, through a payout to the host's enabled account (feature 26). A payout must never
be made twice, even across a crash, and a host with no enabled account is paid once they have one. The storm
(`conventions/storms/payouts.yaml`) decided both hot spots: a Payout aggregate per booking, opened once by the sweep, and a payout
that waits until the account is enabled. No context or relationship is new: the host and the check-in arrive on the confirmation
Booking already publishes, and the account is Payments' own.

## Decision

- **A `Payout` aggregate per booking, owed, pending, paid.** The booking id is unique in the table, so opening a second payout for a
  booking is a conflict. The sweep opens it once; the provider is asked with the booking as the `reference` and `payout:<booking>:<attempt>`
  as the idempotency key, so a crash between the two leaves an owed payout that the next sweep asks again, and the provider answers the
  same payout.
- **The amount is decided when the payout is opened, and only once every refund is settled.** A payment owes its host
  `amount − fee − refunded` at a moment `at` when it is paid, its check-in day (UTC) has begun, no refund of it is owed or pending, and
  the result is positive. Waiting for the refunds to settle keeps a payout from being made for money a refund is about to return.
- **The account decides when it waits.** A payout is opened only for a host whose `PayoutAccount` is enabled; a host without one, or
  with one not yet enabled, is paid at a later sweep, once they have one.
- **The provider's word moves the payout, by the webhooks `payout.paid` and `payout.failed`.** Each is applied once, by its event id,
  in the transaction that applies it (ADR 31), and matched to its payout by the `reference`, the booking. `paid` is final and only for the
  amount the payout carries. `failed` makes the payout owed again, as a new attempt: a payout the provider did not pay is not a payment,
  so asking again cannot pay twice.
- **Reads.** `GET /hosts/me/payouts` lists the signed-in account's payouts, the most recent first, with the bookings each pays for, the
  amount, `pending` (owed or pending alike) or `paid`, and the moment it was opened. A traveller reads none.
- **Work nobody asks for** runs in the jobs' sweep, every `JOBS_INTERVAL_SECONDS`, as the refunds' does; the sweep takes the moment it
  decides at as a parameter, so a test may run it on a later day.

## Consequences

- The payments table gains the host and the check-in date, from the confirmation; the pilot's database has no migrations, so a database
  made before this feature is made again.
- A refund made after a payout was opened is not taken from it: the payout was decided when it was opened, and the refund is a host's or
  the cancellation's as before. Whether that refund should reduce a later payout, or be refused once a payout is made, is the product's
  to decide; this feature does not change the refunds.
- A payout the provider says failed is asked again without a limit, as a refund is; the host sees it pending meanwhile.

## When to revisit

When the product decides what a refund made after a payout does, or when one payout is to pay a host for several bookings at once
(the read model already lists bookings, so the aggregate is the part that would change).
