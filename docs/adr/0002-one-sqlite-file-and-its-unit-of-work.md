# 2. One SQLite file, and a unit of work that stores at commit

## Context

The product asks that what the application knows is kept in a SQLite database, in the file
`DATABASE_PATH` names, and that a server stopped abruptly and started again on the same file finds
everything. The building blocks only had in-memory stores, an in-memory outbox, and a transport that
gave every request an `InMemoryUnitOfWork`. Accounts (feature 1) is the first context to keep state.

## Decision

- **One file for the application,** opened once per path (`SqliteDataSource.open`), with Node's
  built-in `node:sqlite` (no new dependency), a write-ahead log and `synchronous = FULL`.
  `:memory:` when no `DATABASE_PATH` is given (the tests).
- **A unit of work that collects and stores at commit** (`SqliteUnitOfWork`): an adapter's write is
  added to the transaction the calling work runs in, and every write of the transaction, with the
  outbox rows of its facts (`SqliteOutbox`), is stored in one SQLite transaction at commit. A
  rollback forgets them. The SQLite calls are synchronous, so two requests never interleave inside
  one SQLite transaction; reads see what is committed.
- **How an adapter finds the transaction:** `UnitOfWork` gains an optional `run(work)`, which the
  execution context calls around a transaction's work; the SQLite unit of work keeps itself in an
  `AsyncLocalStorage` there, and `SqliteUnitOfWork.write(source, step)` joins it. Ports keep their
  signatures (`save(account)`); a handler names no transaction.
- **Optimistic concurrency** is checked twice: when `save()` is called (a stale aggregate is a failed
  Result with `ConcurrencyConflictException`, which the base handler retries), and by the write
  itself at commit (`UPDATE … WHERE version = ?`, or the primary key of an `INSERT`), which is the
  atomic check; a write that finds another version throws, and nothing of the transaction is stored.
- **The outbox is relayed at start** from the file: a fact a crash kept from being published is
  rebuilt by name and payload and published then (at-least-once, under its entry's id).
- **The transport** takes the unit of work from the composition root (`unitOfWork` option of
  `FastifyApplication`), and no longer coerces a body field of the wrong type into the right one:
  that is a `400` (API-BODY-SHAPE).
- **Operations** are also served at `/v1/operations/:id` (the product's API), with the same routes as
  `/v1/tracker/operations/:id`. Their records stay in memory: an operation is followed while the
  server that answered it runs.

## Consequences

- Each later context keeps its tables in the same file and writes through `SqliteUnitOfWork.write`.
- A rebuilt fact is a plain `DomainEvent` with the original name: a subscriber reads its payload, never
  its class.
- Operation records do not survive a restart. Revisit if a client must follow an operation across one.
- `node:sqlite` is experimental in Node 24 and prints a warning at start.
