# 38. A failed payout is owed again at the next sweep, and never paid twice

## Context

A payout can fail: a closed bank account, a mistyped number. The provider says `payout.failed` for it (ADR 37). Until now a payout
was made once and never asked again, so a host whose payout failed waited for a person to act, which ADR 37 recorded as the question
to revisit first. The product's owner decided the answer before the code (`conventions/storms/failed-payouts.yaml`): a failed payout gives
way to a new one at the next sweep, and a failed payout and the one that replaces it never both read paid. A disabled account holds
what is due (ADR 31, ADR 37).

## Decision

- **A failed payout is `failed`, and is never paid.** `Payout` gains the status `failed`. `failed({ providerPayoutId })` moves a
  pending payout to it and records `PayoutFailed`; a word about another payout, or about a payout already paid or failed, is no change.
  A later `payout.paid` for a failed payout changes nothing, so a failed payout never reads `paid`.
- **A booking has one live payout at a time.** The live payouts are the pending and the paid ones. The table keeps every payout the
  provider was asked for, failed ones included, as history; a partial unique index on `booking_id` where the status is not `failed` lets
  a booking hold one live payout, so a second is refused as a lost race even if the sweep were run twice at once.
- **The sweep requests a new payout for a booking whose payouts all failed.** The candidates are the paid, not lapsed bookings whose stay
  has begun and that have no live payout (`findPayable` no longer counts a failed payout as one). The host's account must still be enabled,
  so a disabled account holds what is due until the provider enables it again.
- **Each attempt has its own idempotency key.** The first payout is asked under `payout:<booking>` as before; the attempt after a failure
  under `payout:<booking>:<attempt>`, where the attempt is the number of payouts already kept for the booking, plus one. The provider
  therefore makes a new payout instead of answering with the failed one, and a crash between its answer and OpenStay's save is repaired by
  asking the same key again.
- **The host sees `failed`.** `GET /v1/hosts/me/payouts` lists failed payouts with the others, most recent first, each with its booking.
- **The ADR 37 table is migrated in place.** A database created by ADR 37 has `booking_id UNIQUE`, which a second payout for a booking
  cannot share. Opening it renames the table, creates the new one, copies its rows and drops the old one; no payout is lost.

## Consequences

- Payments gains a status, an event (`PayoutFailed`, recorded and not yet subscribed to), a store query (`attemptsForBooking`,
  `loadLiveForBooking`) and a migration. No context and no relationship is new.
- ADR 37's sentence "`payout.failed` is logged and leaves the payout as it is ... is not asked again" is superseded by this decision.
- A payout that fails again is failed again and asked again on the next sweep: the sweep keeps asking as long as the provider refuses
  the payout, once per run. A host whose account is wrong and keeps failing is paid nothing until the account is right; the list shows
  each failure.

## When to revisit

When a failure needs a reason shown to the host or a limit on the attempts: the failed payouts then carry the provider's reason, and the
sweep stops after a number of attempts with a person told. When a host's refund is made after a payout, the difference is a debt to the
host, as ADR 37 says.
