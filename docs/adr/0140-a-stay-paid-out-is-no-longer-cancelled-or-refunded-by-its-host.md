# 140. A stay whose arrival is settled is no longer cancelled, and a booking paid out is no longer refunded by its host

Date: 2026-12-10. **Accepted**, by the maintainer, who chose to refuse rather than to hold the refund against the host's next payout.
Amends ADR 35 (a cancellation refunds what its policy says), ADR 36 (a host refunds part of a paid booking) and ADR 118 (a card payment
is paid out once the arrival is settled).

## Context

A review found that money could leave the platform for a stay already paid out:

- **A cancellation after the arrival.** `Booking.cancel()` checked only that the booking was `confirmed`, and a booking stays
  `confirmed` once its arrival is settled. The host could cancel after the check-out; `refundableOf` then refunded the whole total, and
  the refund sweep asked the provider for it from the platform's balance, while the host kept the payout ADR 118 released at the
  arrival. The traveller's own late cancellation was refunded its tourist tax (ADR 42) the same way.
- **A host's refund after the payout.** `Payment.refundByHost()` never looked at the payout. `hostPayoutOn` deducts the refunds owed
  when the payout is opened; a refund made after it is deducted from nothing, and the host is never charged it back.

Holding such a refund against the host's next payout (a debt of the host) would keep every refund possible, at the cost of a ledger of
debts that has no other use today. The maintainer chose to refuse.

## Decision

- **A booking whose arrival is settled is no longer cancelled**, by its traveller, its host or the platform:
  `BookingNoLongerCancellable`. The arrival is settled when the traveller confirms it or the sweep presumes it (ADR 118), which is the
  moment the payout is released. What went wrong with the stay from then on is a claim, which holds the payout (ADR 118).
- **A booking that has a live payout is no longer refunded by its host**: `RefundAfterPayout`. A payout is live while it is owed,
  asked of the provider or paid; a failed payout is not. Payments asks its payouts (`IPayoutRepository.hasLivePayout`) and hands the
  answer to `Payment.refundByHost()`, which decides.
- A claim's refund (ADR 75) is unchanged: a claim holds the payout, so it is decided before any payout is opened.

## Consequences

- Two refusals are added, answered as every refusal of a command is: the operation's `ERROR`, named.
- A refund decided at the same moment a payout is opened can still pass the check; the window is the sweep's own transaction, and is
  accepted.
- A host who wants to give money back after the payout does it outside OpenStay, or the traveller opens a claim before the arrival is
  settled.

## When to revisit

When a host must be able to refund after being paid: the refund is then held against the host's next payout, and this decision is
superseded.
