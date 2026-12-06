# 123. A write transaction takes its lock in the statement that opens it

## Context

Every write transaction takes the database's advisory lock, so that the transactions of several processes sharing the
database run one at a time (ADR 44). It opened the transaction with `BEGIN`, then took the lock with a second statement.
Each process has one connection, and the relay of the outbox reads and deletes its entries on it outside any write turn
(ADR 24): a statement of the relay could therefore run between `BEGIN` and the lock, inside a transaction still waiting for
the lock. On 6 December 2026 the e2e test that starts eight conversations on two servers at once failed in CI: the relay's
`DELETE FROM outbox` held an entry in such a transaction while it waited for the lock, and the other server, which held the
lock, waited for that entry. PostgreSQL detected the deadlock and killed the waiting reaction, so the moderation flag it
would have raised was not raised before the next relay.

## Decision

- **A write transaction is opened and takes its lock in one statement** (`BEGIN; SELECT pg_advisory_xact_lock(…)`, one round
  trip), in `begin()` and in `migrate()`: no other statement on the connection can run between the two.
- A statement that runs on the connection once the lock is held joins a transaction that already has it, as before (the
  honest limit of one connection, ADR 44); it waits for no other process's write, so it cannot close a cycle.

## Consequences

- `PostgresDatabase.spec.ts` holds it: a statement sent while a transaction waits for the lock no longer runs before the
  lock, and the other process's write goes through instead of deadlocking.
