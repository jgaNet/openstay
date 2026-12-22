# 44. The state is kept in PostgreSQL, one schema per context, and a write is one at a time across every server that shares the database

## Context

OpenStay is outgrowing a database file. ADR 2 kept what the application knows in one SQLite file through `node:sqlite`, with one
connection and one write turn in the process. That is enough for one server, but the product now needs what a file cannot give: two
servers on one database, a server killed at any moment and started again, a payment, a refund or a notice sent once, and a fresh database
prepared at the first start. The storm `postgresql` (`conventions/storms/postgresql.yaml`) decided that the application keeps its state in
PostgreSQL, that one database holds it with one schema per context, and that the outbox and each inbox are included. It adds no command,
query, fact, context or relationship, so nothing a client sees changes.

Three things in the code shaped the decision:

- The ports are already asynchronous except the outbox (`append`, `pending`, `markPublished`) and the unit of work's outbox, which were
  synchronous because SQLite was. They become asynchronous, which is an architecture change: the outbox is a building block.
- The bus's inbox (ADR 24) was in memory: after a restart, or in a second process, a reaction could run again. Two servers relay the same
  pending facts, so the inbox has to be durable and shared.
- SQLite serialised the writes of the file for us; each process held one connection and one write turn. PostgreSQL does not serialise
  transactions by itself, so a transaction that reads a calendar and then writes it could interleave with another one that does the same.

## Decision

- **The database is PostgreSQL, named by `DATABASE_URL`, through the `pg` driver.** The composition root opens it once per application
  (`src/Architecture/Infrastructure/Postgres/PostgresDatabase.ts`). The entry point requires `DATABASE_URL`; `DATABASE_PATH` is no longer
  read. This is the one dependency ADR 2 declined, and it is added here. Tests get a database of their own on the test server
  (`src/Architecture/Infrastructure/Postgres/ephemeral.ts`), dropped at the end of their file (`jest.setup.ts`).
- **One connection per process, and one write at a time across processes.** The connection keeps the in-process write turn of ADR 2.
  Each write transaction also takes the database's advisory lock (`pg_advisory_xact_lock`), so the transactions of several servers sharing
  the database run one after another. Reads outside a transaction run on the same connection and may see the writes of the transaction still
  open, as before; the outbox is built so that this never publishes a fact.
- **One schema per context.** Each adapter declares its DDL with `database.declare(schema, ddl)` in its constructor, and nothing runs until
  `database.migrate()`, which creates the schemas and tables in one transaction under the advisory lock, so two servers starting on an
  empty database make them once. Adapters write unqualified table names; the connection's search path holds every declared schema, so table
  names are unique across the contexts.
- **The outbox and the inbox are the building blocks' tables, in the `architecture` schema.** The outbox is as ADR 24 describes, with
  asynchronous methods. The inbox is one table keyed by subscriber and message id: a subscription's key is its channel, its handler class and
  its position among the subscriptions of that pair, which is the same after every restart. Each context's subscribers have their own
  records in that table; the storm's "each inbox" is met by one record per subscriber, not by a table per context.
- **A reaction records that it handled a message in its own transaction.** `EventHandler` writes the subscriber's record through
  `UnitOfWork.receive()` first, in the transaction the reaction runs in. The record commits or rolls back with the reaction's writes, so a
  reaction that failed is delivered again, and one that committed is not run again, here or in another process. The bus's in-memory record
  stays, as a shortcut within a process.
- **A relay publishes the pending facts of the database,** whichever process stored them, and marks an entry published once every
  subscriber's reaction has committed (ADR 11, ADR 13), as before.

## Consequences

- A transaction is one PostgreSQL transaction on the process's connection, and the write lock is taken at its start. A server killed in the
  middle of a transaction leaves nothing behind: PostgreSQL rolls it back, and its staged facts with it.
- A fact committed by one server is pending to the others, which relay it once; a reaction's record makes its second delivery a no-op.
  Delivery is still at least once across a crash, as ADR 24 says, and the record makes the reaction itself run once.
- The types that SQLite returned loosely are typed here: COUNT and SUM are read as numbers, text is ordered byte-wise (`COLLATE "C"`) as
  SQLite ordered it, and `LIKE` and the case-insensitive comparisons are written as they were.
- The data of an existing SQLite file is not moved (out of scope): a server on an empty PostgreSQL database starts empty.
- The in-memory reference (`InMemoryDataSource`, `InMemoryOutbox`, `InMemoryUnitOfWork`) keeps the same ports, with its inbox as a store
  the unit of work snapshots like the others.

## When to revisit

When one connection per process is the limit (the write lock serialises every write of every server), the connection becomes a pool, and
the write lock is taken per transaction on its connection. The connection became a pool, a connection per transaction, in ADR 204; the
write lock stays. When the outbox grows beyond what one relay can publish, its pending entries are
partitioned by context.
