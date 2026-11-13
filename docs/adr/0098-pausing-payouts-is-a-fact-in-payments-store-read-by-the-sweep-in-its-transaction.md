# 98. Pausing payouts is a fact in Payments' store, read by the payout sweep in its own transaction

Date: 2026-11-13. Feature 100 (pausing payouts). The storm (`conventions/storms/pausing-payouts.yaml`) decided its two hot spots before the run.

## Context

During an incident an administrator must stop every payout at once and start again later without losing or doubling any. The pause has to
hold across a killed server and on every server sharing the database, and it must be the audit log's business too.

## Decision

- **No new context.** The pause is Payments' aggregate `PayoutPause`: one row (`payout_pause`) for every server, with `paused`, `since`,
  `reason` and the version it was read at (CONC-OPTIMISTIC). `PausePayouts` / `ResumePayouts` are commands of Payments answered to an
  administrator only (`403` otherwise, asked of Accounts through `IAdministrators`, which Payments already owns); pausing while paused
  (`PayoutsAlreadyPaused`), resuming when not paused (`PayoutsNotPaused`) and a reason that is not 1 to 500 characters (`InvalidPauseReason`) are
  refused by the aggregate. `GetPayoutStatus` answers `{ paused, since, reason }` to an administrator.
- **The sweep reads the pause in its own transaction.** `RequestOwedPayouts` begins by reading the pause; while it holds, the run opens no
  payout and asks the provider for none. Every write transaction holds the database's one advisory write lock (ADR 44), so a pause answered
  is committed before any later run reads, and a run in flight finishes before the pause commits: from the moment the pause is answered, no
  server sends a payout. A server started while paused reads the same row, so it starts paused.
- **Resuming pays nothing itself.** After a resume the sweep finds again what is due: a booking's payout at the next run, a weekly host's on
  their next weekday (today, if it is). Nothing is dropped during the pause, because nothing was opened. Once-only payment is the existing
  one (a payout's idempotency key and the one live payout per booking); a resume does not change it, and two resumes at once are two
  serialised writes, the second refused as not paused.
- **Payouts already sent go on.** `payout.paid` / `payout.failed` are applied as before; a failed payout waits owed like the others.
- **The audit log.** `PayoutsPaused` and `PayoutsResumed` are domain events; a policy on each publishes `AdministratorDecided`
  (`payouts-paused` with the reason as note, `payouts-resumed` with none; subject `payouts`) through the outbox. The shared kernel's
  `AdministratorAction` gains the two actions. The relationship Payments → Backoffice is declared in the context map as an integration event.
- **Held payouts.** While paused, `heldPayouts` of the dashboard counts every booking owed a payout (paid, stay begun, something left for
  the host), including one in a payout still owed and not yet asked of the provider; a payout pending or paid no longer waits.

## Consequences

- `payout_pause` is a new table; `RequestOwedPayoutsCommandHandler` takes the pause repository.
- `AdministratorAction` of the shared kernel grows by two values.
