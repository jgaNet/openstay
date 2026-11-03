# 38. A failed payout reads `failed` and gives way to a new one; a booking has one live payout at a time
> Amended by ADR 49: a booking has one live row of a payout, not one payout; a failed payout frees its rows, and a weekly payout is one of several bookings.

## Context

Feature 34 (the storm `failed-payouts`) asks what happens when a payout fails: a closed bank account, a mistyped number. The product
asks that a payout the provider says failed reads `failed` in the host's list, that what it carried is owed again and paid by a new
payout at the next run, that nothing is paid to a host while their account is disabled, and that a failed payout and the one that
replaces it never both read `paid`.

ADR 37 decided the payout of a booking as one row, opened once per booking (a unique column on the booking), with a key per booking and
asking. A payout the provider failed went back to `owed` on the same row, under its next key, and recorded nothing: the storm of feature
33 named no event for it. Feature 34's storm decides the hot spot differently: "a failed Payout gives way to a new one at the next sweep;
never both paid", and it names the event `PayoutFailed` in Payments. So a failure is a fact, the payout reads it as its own status, and
the next payout is a different payout.

The decisions of ADR 37 that this changes are the one-row-per-booking storage, the same-row retry after a failure, and the rule that a
failure records nothing. The rest stands: the payment holds the host and the first night, what is owed is the payment's to say, the
account must be enabled, and the provider's word alone moves a payout to `paid`.

No context and no relationship is new: the storm declares Payments alone, with no link, so the context map is unchanged.

## Decision

- **A failed payout is final and reads `failed`.** `Payout.receiveFailed()` moves a pending payout to `failed` and records
  `PayoutFailed`. A failed payout is never asked again and never becomes `paid`: `receivePaid` moves only a pending payout, so the
  provider's later word about it changes nothing. A payout that is not pending is not failed: nothing has been accepted to fail.
- **A failed payout gives way to a new one, under the next key.** The sweep counts the booking's failed payouts (`countFailedByBooking`,
  a fact the port answers about the collection) and opens the new payout numbered one more: `attempt` is the count plus one, and the
  provider's key is `payout:{bookingId}:{attempt}`, so the key is still per booking and per asking. A transaction that a crash rolls back
  opens nothing, so the same count yields the same key and the provider answers with the payout it already made (ADR 37).
- **At most one live payout per booking.** A live payout is one that is `owed`, `pending` or `paid`. Storage enforces it with a partial
  unique index on the booking where the status is not `failed` (replacing the plain unique column of ADR 37), and the sweep's query
  (`findPayableToHosts`) skips a booking that has a live payout. A booking whose payout failed is payable again, once its host's account
  is enabled.
- **Disabled holds what is due.** Nothing changes here: the sweep opens a payout only for an enabled account and asks the provider only
  for owed payouts whose host's account is enabled. A host whose account is disabled is owed the new payout, and it waits in `owed`
  until the provider enables the account again.
- **Who lists.** `GET /hosts/me/payouts` lists the payouts the provider accepted, `pending`, `paid` or `failed`, the most recent first,
  each with its `at` (the moment the provider accepted it, kept on a failed payout too). A failed payout and the one that gives way to it
  are both listed.

## Consequences

- The storage of ADR 37 changes: the `booking_id` column is no longer unique on its own. A database created before this decision keeps
  the old column constraint, because the schema is created with `CREATE TABLE IF NOT EXISTS` and there is no migration; it must be
  rebuilt before a failed payout can be opened on it. No such database holds a failed payout, since the old code never recorded one.
- A payout's amount is fixed when it is owed. A replacement is owed the amount the payment owes on the day it is opened, which is what
  the payment says then: a refund made between the failure and the replacement is taken off it, and nothing else is.
- A failed payout whose `payout.paid` arrives later is not paid: the webhook is applied once and only a pending payout moves. The
  provider's contradiction is noted here, not decided: OpenStay does not poll (ADR 31).
- The `PayoutFailed` event has no subscriber in the storm: no policy reacts to it. A host is not told by e-mail yet; that would be a
  storm of its own.
- ADR 37's "when to revisit" still holds for refunds made after a payout is owed.

## When to revisit

When a host must be told that a payout failed, when a failed payout is retried in place rather than replaced, or when a payout is to
be taken back once it is paid (a refund made after the payout, ADR 37).
