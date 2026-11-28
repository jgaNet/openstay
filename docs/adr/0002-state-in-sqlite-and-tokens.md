# 2. What the application knows is kept in SQLite, and a person proves who they are with a token

> Superseded by [ADR 44](0044-the-state-is-kept-in-postgresql.md): the state is kept in PostgreSQL. The tokens and the password hashing below still hold.

## Context

The reference keeps everything in memory: its stores are maps, and its unit of work snapshots them to undo a
rollback. OpenStay's first feature needs what it knows to outlive the process: a server stopped, even
abruptly, and started again on the same file finds every account and every operation a request brought.
Accounts (feature 1) is the first to need it, and it needs people to sign in.

## Decision

- **One SQLite file, named by `DATABASE_PATH`, through Node's built-in `node:sqlite`.** No dependency is added.
  The composition root opens it once per application (`Architecture/Infrastructure/Sqlite/SqliteDatabase.ts`);
  tests open a database in memory, each of its own.
- **One connection, one write transaction at a time.** The connection hands out a write turn in the order it is
  asked for, and a unit of work holds it from its `BEGIN IMMEDIATE` to its `COMMIT`. Two requests awaiting in the
  middle of their transactions therefore never share a transaction, and a rollback undoes only its own writes.
  The Tracker's own writes take a turn of their own, so they never join another request's transaction.
- **The outbox is in the same file (ADR 24).** An entry is staged while its transaction is open and becomes
  pending in that transaction's commit. The relay publishes only pending entries, so a fact of a transaction still
  open, or one that rolls back, is never published. A pending entry is published after a restart, under its id.
- **Who is signed in is a token, `<account id>.<HMAC-SHA256 of the id>`,** signed with a key the application makes
  on its first start and keeps in the `settings` table. A token needs no session table, and a token issued before a
  restart still holds after it.
- **Passwords are hashed with scrypt and a random salt,** and the salt travels with the hash. The random source is
  a port (`IPasswordHasher`), so the aggregate receives the hash as a plain value.
- **A sign-in is a query.** It changes nothing and records nothing; a refused sign-in answers the same whether the
  email is unknown or the password is wrong, and both are checked against a hash, so that the answer takes as long.
- **The routes answer as the API does:** `/v1/operations/:id` is where a command's outcome is followed; a body is
  checked for its shape only (`coerceTypes` is off, so a number for a string is a 400); an anonymous refusal is a 401.

## Consequences

- Reads outside a transaction run on the same connection, so they can see the writes of a transaction still open.
  The outbox is built so that this never publishes a fact, and the accounts' uniqueness check is made inside the
  write turn, so two sign-ups of one email cannot both win.
- A token never expires and is not revoked when its account changes. Both are for a later feature.
- The inbox that makes a delivery idempotent is still in memory: after a restart a pending fact may reach a
  subscriber twice, which at-least-once delivery already allows.
- Events that come back from the outbox after a restart are generic events with the same name and payload.

## When to revisit

When more than one process must write the same state, the single connection becomes the limit: a server database
replaces the file, and the write turn becomes the database's own transaction. When tokens must be revoked or expire,
they move to a table, decided in a storm.
