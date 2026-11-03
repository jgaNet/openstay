# 51. A host is paid once a week in one payout that lists its bookings

## Context

A host with many bookings would rather be paid once a week than once a booking (feature 47). Until now a payout paid one booking, and
its reference was that booking's id (ADR 37, ADR 38). The storm (`conventions/storms/weekly-payouts.yaml`) decided the hot spot: the
schedule is kept on the `PayoutAccount`, which the payout sweep reads. No new context and no new relationship: the schedule, the sweep
and the payouts are all Payments' (ADR 30, ADR 31).

## Decision

- **The schedule.** `PayoutAccount` holds `schedule` (`daily`, the default, or `weekly`) and `weekday` (`monday` … `sunday`, in UTC, null
  for `daily`). `setSchedule()` refuses an unknown schedule (`UnknownPayoutSchedule`), a weekly schedule with no weekday
  (`WeekdayRequired`) and a weekday it does not know (`UnknownWeekday`); the same choice again changes nothing, and a change records
  `PayoutScheduleSet`.
- **The API.** `PUT /v1/hosts/me/payout-schedule` is a command, answered 202 with its operation: the body is `{ schedule, weekday }`,
  checked for its shape only, and a refused value is the operation's error. `GET /v1/hosts/me/payout-schedule` is a query answering
  `{ schedule, weekday }`; a host with no payout account yet is `daily`. A host with no account cannot choose a schedule and is told to
  open one: the account is where the schedule lives.
- **The payout of several bookings.** A `Payout` holds its lines, one per booking, each with the booking's share in cents; its amount is
  their sum. It is requested under a reference: a payout of one booking keeps the booking's id (ADR 37), a payout of several is referenced
  by an id of OpenStay's own, a UUID v5 of the host and the sorted booking ids, so the same bookings give the same reference.
- **The sweep.** A host paid per booking is paid each booking in its own transaction, as before. A host paid weekly is paid, on the
  weekday of its account, everything due to it in one payout, in one transaction; on other days nothing is paid to it. Each payout reads
  the account and each booking afresh in its transaction, so a schedule changed since the sweep began is the one that counts. The
  provider's idempotency key is the reference, suffixed by the attempts already made for its bookings, so a payout asked again after a
  crash is the one the provider already made (ADR 37).
- **Nothing lost, nothing twice.** A booking waiting for its host's weekday stays due, so changing the schedule pays it at the next run.
  A booking with a live payout is never in another, because `payout_bookings` holds at most one live line per booking (ADR 38).
- **The storage.** `payments.payouts` holds the payout; `payments.payout_bookings` holds its lines, with the status mirrored from the
  payout in the same transaction, and the partial unique index on a live booking. A database made before this moves each payout's booking
  to its line and drops the column, once.
- **The ledger.** A paid payout writes one payout line per booking, so the statement of each booking shows its share. The ledger's
  unique key is the event, the type and the booking, so the lines of one provider word do not replace one another.

## Why the schedule is on the account and not on the sweep

The sweep reads the account already, for the provider's id and for whether it is enabled. A schedule kept elsewhere would be a second
place the host's money is decided, and would have to be read in the same transaction as the account to be safe; on the account it is.

## Why not one payout per week with a booking table of its own

A payout is the provider's money to one account, with one provider id and one status. A weekly payout is that, for several bookings, and
keeps each booking's share as its line; nothing about it needs a weekly aggregate of its own.
