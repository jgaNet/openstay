# 0042. PostgreSQL: one database for the application, a schema per context

## Context

OpenStay kept its state in one SQLite file (docs/adr/0002-one-database-for-the-application.md), opened by the composition root
and shared by every context's tables, with one unit of work per request on its one connection. The product outgrows a file: it
moves to PostgreSQL (request 40 of the J4 session, `postgresql.yaml`). Every request keeps its behaviour: two servers on one
database, a server killed at any moment and started again, and a payment, a refund or a notice sent once.

Three things in the file-based design do not survive a server. A SQLite transaction takes the file's write lock, which serialises
writers across processes; PostgreSQL does not, so a rule that reads a night's availability and then writes it needs its own lock.
The relay of the outbox and the bus's inbox were per process: two servers relaying one outbox would each hand a fact to their own
subscribers. And the API is synchronous in SQLite and asynchronous in PostgreSQL, so every port that touches the database is now a
promise.

## Decision

- **One PostgreSQL database for the application, at `DATABASE_URL`.** `DATABASE_PATH` is no longer read. The database is required:
  it is named by the environment, and the application refuses to start without it. This supersedes the storage decision of
  docs/adr/0002-one-database-for-the-application.md: the unit of work is still one per request, over the one database, and a
  context that needs its own database will need its own unit of work, as that ADR says.
- **A schema per context, as the storm decided.** Each context's tables are created in a schema of its own (`accounts`,
  `listings`, `booking`, `notifications`, `payments`), by the composition root (`src/Bootstrap/Fastify/database.ts`). The building
  blocks' tables are in the `platform` schema: the outbox, the inbox and a settings table. Connections run with a search path that
  lists every context's schema and then `platform`, so a statement names a table as it always did. Table names are unique across
  the schemas, as they were across the file. The database knows no table of any context; a context's tables are its schema.
- **Every table a context orders by insertion has a sequence column** (`seq`), read where SQLite read `rowid`.
- **The writer's turn.** A write transaction takes the process's turn on the writer connection, as before, and then a transaction-
  scoped advisory lock on the database (`pg_advisory_xact_lock`). Writers of every process therefore run one at a time, in the order
  they begin, as `BEGIN IMMEDIATE` did on the file. Reads that are not part of a transaction go to a pool and see only what is
  committed.
- **Schemas are opened once, under a lock**, before any request, so that several servers starting on one empty database prepare it
  once. The database starts empty: moving the data of an existing file is not part of this decision.
- **The outbox and the inbox are the database's.** `Outbox` is asynchronous; the relay reads the committed entries and acknowledges
  each one once its reactions have committed. The new `Inbox` port records, per subscriber (the event a handler reacts to and its
  class), the messages it has handled. A reaction checks the inbox, runs, and records the message in its own transaction, so a
  message is handled once in the database, whichever process relayed it, and a reaction that fails records nothing and is handed
  the message again. The in-memory bus keeps its own inbox as before; the database's is the one that holds across processes.
- **Every port that touches the database is asynchronous.** The repositories, the queries, the ledgers, `publishDomainEvents`
  (which registers a step that appends at commit) and the relay return promises. A constraint a repository refuses is recognised by
  its SQLSTATE (23505) and, where the refusal names a field, by the constraint.
- **Tokens.** The account token key is kept in the `platform` settings table, as before. The composition root gives it to the token
  issuer once the database is open (`useKey`), so no token is signed or checked before the key is known.
- **Tests run on databases of their own.** A spec's temporary directory names its PostgreSQL database
  (`src/Architecture/Infrastructure/Postgres/testDatabase.ts`), so a restart within one test finds its data and every test starts
  empty. The databases of a run are dropped by the global teardown (`jest.global-teardown.mjs`).

## Consequences

- Two servers on one database serialise their writes at the database, and deliver each fact to each subscriber once, through the
  inbox. The outbox is at least once, as before: a crash between a commit and its acknowledgement publishes the fact again, and the
  inbox makes that a no-op for the subscriber that already handled it.
- The `platform` inbox grows with every handled message. Nothing prunes it yet; a retention rule for handled messages is a decision
  to make when the volume asks for it.
- A value a repository binds is numbered for PostgreSQL by the building block: the SQL is written with `?` placeholders, as before.
  Booleans are stored as 0 and 1, and money and counts as integers (`BIGINT`), so no value needs a decimal type.
- The Tracker's operations and the in-memory stores of the other reference modules are not in the database; this decision moves the
  contexts' state only.

## When to revisit

When a context needs a store of its own (a separate process, or a search index), revisit whether the unit of work is still one per
request. When the volume of the inbox asks for it, decide how handled messages are kept and pruned. When the writer's turn is the
bottleneck, it is a decision about which writes may run together, not a change of lock.
