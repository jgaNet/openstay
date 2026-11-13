# 49. A host is paid per booking or once a week, and a weekly payout pays several bookings under a reference of its own
> Amended by ADR 88: a weekly payout is one per currency, and the guard against a second one the same day is per currency.


## Context

Feature 47 (the storm `weekly-payouts`) lets a host choose to be paid per booking, as ADR 37 does, or once a week on a weekday of their
choice. The storm decided one hot spot before the code: the schedule is kept on the PayoutAccount, and the payout sweep reads it.

The storm does not say what a weekly payout is. The product asks that it be one payout to the provider, that lists the bookings it pays,
and whose reference is an id of OpenStay's own; that a payout of one booking keeps the booking's id as its reference (request 33); that
nothing is paid on other days; and that a change of schedule never pays a booking twice nor skips one. ADR 37 and ADR 38 made one payout
per booking, with the booking as its key and reference, so a weekly payout changes what a payout is.

Everything stays in Payments: the schedule is the host's fact on the account Payments already keeps (ADR 31), and the sweep already reads
the account. No context and no relationship is new, so the map is unchanged.

## Decision

- **A schedule is the host's, kept on the payout account.** `PayoutAccount` keeps `schedule` (`daily`, the default, or `weekly`) and
  `weekday` (monday to sunday for a weekly schedule, null for a daily one). `setSchedule()` refuses an unknown schedule, and a weekly one
  with no weekday; a daily one keeps no weekday, whatever was sent with it. A host with no payout account has no schedule to set (the
  account is opened first, ADR 31), and reads the daily default.
- **A payout pays one booking or several.** `Payout` holds its bookings, each with what of it is paid. Its amount is their sum, and the
  provider is asked for the sum. A payout of one booking is the daily payout of ADR 37, unchanged in its reference and its key.
- **The reference.** A payout of one booking is referenced by the booking's id (request 33). A weekly payout of several is referenced by an
  id of OpenStay's own, derived from the host and the day it is owed (`Payout.referenceFor`), so the same host and day always give the same
  reference, and a crash that rolls back an owing asks the provider under the same key.
- **The key.** A payout is asked under `payout:{reference}:{attempt}`. For one booking that is the key of ADR 37 and ADR 38. The attempt is
  one more than the payouts already asked under the reference: a failed one gives way to the next, as before.
- **The sweep.** Each run reads the paid payments that are due on the day, of enabled hosts whose schedule pays on that weekday (every day for
  a daily host, the host's weekday for a weekly one). A daily host's payment is one payout; a weekly host's payments are one payout, opened
  only while none of that host's payouts is live that day. What becomes payable later that day waits for the next weekday rather than
  making a second payout the same day. The run opens at most `PAYOUT_BATCH` payouts and then asks the provider as before.
- **Storage.** A payout is a row, and each booking it pays is a row of its own with its amount and a `live` flag. A partial unique index keeps
  one live row per booking, as the unique column did (ADR 38). A failed payout clears its rows' `live`, which frees the bookings for the
  payout that gives way to it. A payment with a live row is not payable.
- **The ledger.** A payout's ledger lines are one per booking, so the host's statement reads each booking. Each line also carries the
  provider's reference for the payout, which is what reconciliation matches a movement by (ADR 41): a weekly payout reconciles as one
  movement, and a booking's line keeps its own id.
- **Who.** A host, for themselves. A caller who is not a host is refused, as the payout account is (ADR 31). The schedule's values are the
  aggregate's to refuse, so a body with a schedule but a wrong value is answered by the operation's error, and a body without a schedule
  is refused with 400.

## Consequences

- ADR 37 is amended: a payout pays one booking or several, and the one-row-per-booking storage is replaced by a row per payout and a row per
  booking it pays. ADR 38 is amended in the same way: "a booking has one live payout" is now "a booking has one live row", and a failed
  payout's rows are freed.
- A weekly payout that the provider accepted and that fails gives way to a new payout on the same weekday's day only: a replacement is
  owed at the next run, and while the weekly host's day has a live payout, nothing else is paid to that host that day.
- A weekly payout whose bookings change between a crash and its retry (a booking becomes payable in between) is asked under the same key with
  a different amount. The provider answers with the payout it already made, the amount differs, and the payout stays owed. Nothing is paid
  twice; but the payout is then stuck until someone decides. This is the case ADR 37's key was chosen to avoid for one booking, and it is
  noted here rather than settled: a weekly payout's content is fixed when it is owed, and a crash that rolls that back is rare.
- The migration of a database created before this decision is not done, as ADR 38 did not do one: `CREATE TABLE IF NOT EXISTS` keeps the
  old tables. Such a database must be rebuilt before a weekly schedule or a payout is written to it.
- The sweep reads every payable payment due on the day, not the first 20, so that no weekly host's bookings are cut across two payouts. The
  cost grows with the payments that are payable on the day, which is the pilot's scale, not a limit of the design.

## When to revisit

When a weekly payout must be split across runs, or a stuck weekly payout needs an operator's decision, or the payable payments of a day grow
to the point that the sweep must page them: a storm of its own, and this decision taken again.
