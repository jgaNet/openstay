# 204. A transaction holds a connection of its own

Date: 2026-12-22. **Accepted**, by the maintainer, who validated the production hardening plan (finding F01 of the audit of 21
December 2026, step B) and asked for it: « Enchaîne sur la PR 8 ».

## Context

Each process had one PostgreSQL connection (ADR 44). Write transactions took turns on it, and every other statement — a query, a read
of a route, a sweep's read, the relay's — ran on it too, in the middle of whatever transaction was open there. ADR 198's
characterization showed what followed (F01): a read beside a transaction saw what that transaction had not committed, and could answer
a client with a write that was then rolled back; a statement beside it that failed aborted it, so one request's mistake made another's
commit fail, and its writes were lost. ADR 44 had named the limit, "the honest limit of one connection", and when to revisit it.

## Decision

- **A pool.** `PostgresDatabase` holds a pool of connections, ten by default (`open(url, { poolSize })`), with the declared schemas on
  each connection's search path, given to a connection at its first use after `migrate()` or `attach()`.
- **A transaction holds a connection of its own** (`transaction()`), from its `BEGIN` with the write lock (in one round trip, ADR 123)
  to its commit or rollback, and gives it back then; a connection that failed or was cut is destroyed rather than given back.
- **The statements of a transaction find it through the asynchronous context**, not through a parameter: `PostgresUnitOfWork.within()`
  runs work in the transaction (Node's `AsyncLocalStorage`), and the adapters keep writing `database.get / run` as before.
  `ExecutionContext` runs the use case and the steps before the commit within its unit of work (`UnitOfWork.within`, optional:
  the in-memory one has no connection); the two adapters that open a transaction of their own (the approvals' and the promotion codes'
  uses) run their statements within it. Every other statement takes a connection of the pool, in autocommit, and gives it back.
- **A task that outlives its transaction never uses the connection given back:** the transaction's scope is closed at its end, and a
  statement made in it afterwards takes a connection of its own.
- **`autonomous()` takes a connection of the pool**, outside the write turn and outside the transaction even when called within one
  (ADR 159): the second connection it opened is gone.
- **Unchanged:** the write turn of the process and the advisory lock 7101 — write transactions still run one at a time across every
  process, until the plan's step E measures and lifts it; the leadership's connection of its own (ADR 182); the relay's claims (ADR 184).

## Consequences

- A read beside a transaction sees what is committed, and a statement beside it fails alone: the three tests of F01 are ordinary
  tests, written as the invariant with the transaction's statements made within it.
- The reads no longer wait behind a transaction on the one connection: the routes and queries answer while a command writes.
- A process opens up to ten connections instead of two; the leadership's is an eleventh. PostgreSQL's hundred connections allow several
  processes.
- A statement of a transaction made outside `within()` runs beside it, in autocommit: a new adapter that opens a transaction itself
  runs its work within it, as the two existing ones do.
- The tests: the three of F01, a failed statement within a transaction, a connection the server cut during one, a task that outlives
  its transaction, twenty-five reads at once beside one — each giving every connection back (`isolation.spec`) — and the unit of
  work's own, its statements now within it (`PostgresDatabase.spec`).
