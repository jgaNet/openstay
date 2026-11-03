# 44. The application keeps its state in PostgreSQL: one schema per context, an outbox and an inbox in the database, and every write transaction serialised across servers

## Context

OpenStay outgrows a database file. Every request so far behaves as it did on SQLite (ADR 2 and the ones after it): two servers
on one database, a server killed at any moment and started again, a payment, a refund or a notice sent once. The product's
owner decided the question before any code (feature 40, `conventions/storms/postgresql.yaml`): one database, one schema per
context (U7), the outbox and each inbox included, and nothing a client sees changes.

The storm declares no new context and no new relationship (`contexts` and `links` are unchanged), so the decision is about
storage alone. Three things SQLite gave for free must now be decided, because PostgreSQL does not give them:

- **Write exclusion across processes.** SQLite's `BEGIN IMMEDIATE` made every write transaction wait for the one before it,
  in every process that opened the file. PostgreSQL's transactions do not wait for each other by themselves.
- **A relay that two servers share.** Each server relays the outbox after its commits. A crash between a reaction's commit and
  the acknowledgement leaves the fact pending, so it is handed out again, and on two servers it may be handed out twice at once.
- **A reaction once only.** The bus's inbox (ADR 24) is in memory: it does not outlive the process, nor is it shared by two servers.

## Decision

- **PostgreSQL, at `DATABASE_URL`, through `pg`** (the one new runtime dependency, with its types). `DATABASE_PATH` is no longer
  read. The application starts on an empty database and prepares it: the schema is declared by the adapters and made at start, before
  the application serves.
- **One schema per context, and one for the architecture.** Each context's tables live in its schema (`accounts`, `listings`,
  `booking`, `payments`, `notifications`, `tracker`). The outbox, the inbox and the application's secrets live in `architecture`,
  which is the shared kernel of the storage the way the outbox is the shared kernel of the events: one outbox for every context, since
  the relay publishes whatever is pending, whoever stored it. Every statement that makes a schema is idempotent, and runs once, under
  the same lock as the transactions, before the first query.
- **Every write transaction holds one advisory lock for its whole length.** `PostgresDatabase.begin()` queues the transaction behind
  the one before it in the process, then takes `pg_advisory_xact_lock` on the database, which every other server takes too. Two servers
  therefore run their write transactions one after another, as `BEGIN IMMEDIATE` ran them on SQLite, and a read-check-write in a
  transaction is as safe as it was. The lock is released by PostgreSQL with the transaction, so a server killed mid-transaction holds
  nothing afterwards.
- **The outbox is flushed at the commit.** `publishDomainEvents()` still appends synchronously: the entries wait in the unit of
  work until just before its `COMMIT`, which stores them in the same transaction as the state they describe. A rollback discards them.
  The relay reads what is committed, in `seq` order, and marks an entry published by deleting it once every reaction has committed.
- **A durable inbox, claimed in the reaction's transaction.** A reaction (`EventHandler.handle`) claims its message, the pair of
  subscriber and message id, inside the transaction it runs in. The claim commits with what the reaction saves; a reaction that fails
  undoes it with the rest, so the message is handed to it once more. A message already claimed is not run again, on this server or on
  another, after a crash or not. Exactly-once effects for each reaction, paid for at-least-once delivery, as ADR 24 promised.
- **Two servers relay the same outbox safely.** Both may hand out the same entry: the reaction's claim makes the second handing a
  no-op, and both delete the entry, which is idempotent. The relay needs no lock of its own.
- **Secrets are stored once.** The key that signs a session token is made by whichever server asks first and read back from
  `architecture.secrets`, so every server and every restart signs and verifies with the same key.
- **Types.** A `BIGINT` is a JavaScript number (the driver's parser for `int8` is set once, in the adapter module; every stored
  integer fits a safe integer). `REAL` becomes `DOUBLE PRECISION`. Booleans stay `INTEGER` 0/1, JSON stays `TEXT`, timestamps stay
  the ISO text they were.
- **Tests.** Each e2e suite runs against a database of its own, created on the server OPENSTAY_TEST_SERVER names (by default the
  PostgreSQL of this environment) by `freshDatabaseUrl()`, so suites run in parallel and share no state.

## Consequences

- `src/Architecture/Infrastructure/SQLite` is replaced by `src/Architecture/Infrastructure/PostgreSQL`: `PostgresDatabase`,
  `PostgresOutbox`, `PostgresInbox`, `PostgresUnitOfWork`, and the test helper `freshDatabaseUrl`. The adapters of every context are
  `Postgres*` in each context's Infrastructure, with the same ports and the same public behaviour.
- The application's ports that touch the database are async throughout. The outbox's `pending()` and `markPublished()` return promises;
  `relayOutbox` is async; the `UnitOfWork` gains an `inbox`; `ExecutionContext` exposes it. The in-memory unit of work keeps the bus's
  own inbox (an in-process claim that always succeeds), so the in-memory building blocks behave as they did.
- Throughput is bounded by one write transaction at a time across the database. That is the price of a serial history and it is the
  price SQLite already paid; a finer lock (per aggregate, per calendar) is a later decision, recorded as its own ADR when it is made.
- Nothing is migrated: OpenStay starts on PostgreSQL empty. A SQLite file is not read, and no data moves from it.
- The Tracker's operation records, the Accounts' tokens and the notices' deliveries are in their schemas, and survive a restart and a second server.
- No context and no relationship is added or changed: the context map and the storm are as they were.
