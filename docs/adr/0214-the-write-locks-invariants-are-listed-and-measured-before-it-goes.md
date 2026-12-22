# 214. The write lock's invariants are listed and measured before it goes

Date: 2026-12-22. **Accepted**, by the maintainer, who validated the production hardening plan: its phase E replaces the one write
lock by locks on the resources a transaction changes, and its first step (PR 13) is an inventory and a measure, before any code.

## Context

Every write transaction takes the advisory lock 7101 (ADR 44): the writes of the whole application run one at a time, across
processes. It is simple and it is correct, and it is the plan's finding F02: two copies of the API (PR 16) share it, so they add no
write throughput, and the calendar's `save()`, which deletes and writes again all of a listing's nights (F03), holds it the longer.

The lock also holds rules nobody wrote down as its: a check made on one row and a write made to another, which an aggregate's
version (CONC-OPTIMISTIC) does not cover because the row checked is not the row written. Some comments and ADRs rely on it (ADR 98,
ADR 182), one calls a race it closes "accepted" (ADR 23). Removing the lock before knowing them would turn each into a race that
no test shows.

## Decision

- **The inventory** is [`docs/concurrency/write-lock-invariants.md`](../concurrency/write-lock-invariants.md), read from the tree:
  - twelve rules held only by the lock (I1 to I12): the hold limit, the refund once a payout is opened, the payout's amount and its
    one-a-day, the payouts' pause, the credit notes' total and the notes owed, the invoices awaiting a host, the numbers' order,
    the dates during a payment, a listing's currency, and the checks that read one aggregate to write another;
  - what goes wrong in a new way without it: deadlocks between batches saving in the request's order, duplicates answered as a
    crash where a constraint holds the rule but the adapter lets 23505 escape, the double booking held by the calendar's version
    alone, the outbox's order;
  - what holds without it: the constraints, the numbering in the database, the inbox and the ledgers, the aggregates' versions.
  A new check-then-write across aggregates adds a line there, or a constraint that makes it unnecessary.
- **The lock stays** until every line of section A is held another way, each by a lock on its resource, a constraint or a version
  it bumps, with a test that runs the two writers at once. Its removal comes last, behind a setting that puts it back (PR 15).
- **The measure** is `yarn bench:writes`: Akoste on a database of its own, its metrics on (ADR 211), 16 clients booking their own
  listings (apart) and the same nights (together). It reports the operations per second, the clients' p50, p95 and p99, the lock's
  wait and hold and the share of the time it is held, the write transactions and rows per operation, and the outcomes by name.
  It is run again, the same way, after each step.
- **The baseline**, three runs on 22 December 2026, is in the inventory: about 9 bookings a second with the lock held 77 to 83 %
  of the time and waited for 1 ms on average; under contention, one booking per round and every other request refused with
  `NightsNotAvailable`. The target follows from it: listings that share nothing are written side by side, the lock's share stays
  well under 1 with two processes, and the outcomes under contention stay exactly these.

## Consequences

- Phase E starts from a list, not a guess: each later PR closes lines of section A and says so, and the benchmark says what it
  bought.
- The comments that name the lock (`RequestOwedPayoutsCommandHandler.ts`, `PostgresReceiptNumbers.ts`, `HoldingLimit.ts`, ADR 98,
  ADR 182, ADR 23) are corrected by the change that stops relying on it, not before: today they are true, or too modest.
- The benchmark runs on one machine and one process; it measures what the lock costs here, not production's capacity. Its numbers
  are compared with themselves.
