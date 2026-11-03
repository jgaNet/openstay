# 37. A host is paid what the stay earned, once, through the provider

## Context

A paid booking's total is held by the provider until the stay has begun, and the host is owed it, less the provider's fee and what was
refunded of it (J4 session, feature 33). OpenStay pays the host through a payout to the host's enabled account (ADR 31), and the
provider says when it was paid (ADR 32). The storm (`conventions/storms/payouts.yaml`) decided two questions before any code: a payout is
kept per booking, opened once by the sweep; and it waits until the host's account is enabled.

Payments needs two facts it does not hold yet: the host of a booking, and the day its stay begins. A traveller may move a confirmed
booking to other dates until its payment is under way (ADR 23, ADR 32), so the day can change after the booking is confirmed. The storm
declares no new context and no new relationship, so both facts travel on the relationship Booking already has to Payments (ADR 32, ADR 34).

## Decision

- **The contract carries the host and the first night.** `BookingConfirmed` (the shared kernel's published words, ADR 11) now carries
  `checkIn` as a YYYY-MM-DD day, and Booking's own `BookingConfirmed` and `BookingRequestAccepted` facts carry it too. Payments keeps the
  host and the day on the payment it opens. Bookings confirmed before this decision have neither, and are never paid out by it.
- **A move of dates is told.** Booking publishes `BookingDatesChanged` (a new integration event, `{ bookingId, checkIn }`) when a
  traveller moves a booking. Payments keeps the new day while its payment is still due; the dates are locked once a payment is under way
  or paid (ADR 32), so a paid booking's day is the one it was paid with.
- **A payout is one aggregate per booking.** `Payout` is Payments' aggregate, keyed by its booking: the table holds one row per booking,
  and the sweep opens a payout only for a booking with none. Its status is `pending` until the provider says `payout.paid`, then `paid`.
- **The sweep pays what the stay earned, once, when the account is enabled.** Every `JOBS_INTERVAL_SECONDS`, the sweep takes each paid,
  not lapsed booking whose day has begun by the day of the run (UTC), with no payout yet. The host's account must be enabled (ADR 31). The
  amount is what was paid, less the provider's fee, less what was refunded; OpenStay keeps nothing. A booking is not paid while a refund on
  it is still owed or pending at the provider, so the amount is never more than the host is owed. A lapsed booking is paid nothing.
- **The provider is asked before the payout is kept.** `POST /payouts` is asked under the key `payout:<booking>`, with the booking's id as
  the reference. The payout is kept only once the provider accepts it, in the sweep's transaction. A crash between the two is repaired by the
  next ask, under the same key, which the provider answers with the payout it already made. A refusal waits for the next run.
- **Payout words are a command of their own.** The webhook's `payout.*` words are applied by `ApplyPayoutEvent`, which owns the payout;
  `payout.paid` marks it paid and records `PayoutPaid`. `payout.failed` is logged and leaves the payout as it is: a payout is made once and
  is not asked again. `ApplyProviderEvent` keeps the accounts, as ADR 31 decided.
- **A host lists their payouts.** `GET /v1/hosts/me/payouts` answers the signed-in host's payouts, the most recent first, each with its
  booking ids (one, per booking), amount, status, and the time it was requested.

## Consequences

- Payments gains a `payouts` table, a `Payout` aggregate, a sweep, a provider call (`POST /payouts`), a command for the payout webhooks and a
  query. Its `payments` table gets two columns (`host_id`, `check_in`).
- Booking's two `BookingConfirmed` facts and its `BookingDatesChanged` contract change in the shared kernel. No context and no relationship
  is new: the domain map's Booking to Payments relationship carries the new contracts, as its `why` now says.
- A payment stored before this decision has no host or day, so its booking is never paid out. A database that already holds confirmed
  bookings needs a backfill from Booking to pay them out; the storm did not ask for one, so none is made here.
- A payout the provider fails is not asked again, so a host whose payout failed waits for a person to act. The product did not say what
  should happen; this is the decision to revisit first.

## When to revisit

When a payout failure needs a reason to the host or a retry, the `failed` status enters the API (the list shows `pending` or `paid` for
now). When a host's refund is made after a payout, the difference is a debt to the host and not a refund of the payout: that is the
ledger of feature 28 or later. When the sweep's scan of paid bookings grows, the candidates move to an index on the day.
