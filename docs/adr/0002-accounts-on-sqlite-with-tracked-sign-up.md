# 2. Accounts on SQLite: sign-up tracked, sign-in a token, operations at /v1/operations

## Context

Accounts is the first feature with state to keep. The product asks that a server stopped abruptly and started
again on the same file finds every account and every token it issued, and that a sign-up is answered `202` and
read at `GET /v1/operations/{operationId}`. ADR 1 declared Accounts with no command yet, and the Tracker in
memory. Nothing in the building blocks kept anything across a restart.

## Decision

- **SQLite, in the file `DATABASE_PATH` names**, through Node's built-in `node:sqlite` (no new dependency). The
  mechanics are in `src/Architecture/Infrastructure/SQLite`: `SqliteDatabase` (the connection, the secrets),
  `SqliteUnitOfWork` (a request's transaction is a SQLite transaction) and `SqliteOutbox` (domain events are a
  row written in that transaction, relayed after its commit, ADR 24). The Tracker's records and the accounts are
  tables of the same file.
- **One connection, one transaction at a time.** `SqliteDatabase.begin()` queues a transaction that starts while
  another is open, so a `BEGIN` never meets another request's on the same connection. The outbox answers nothing
  while a transaction is open, so no fact is relayed before it is committed.
- **Sign-up is a command answered `202 { operationId }`**, the default for a command anyone may send (ADR 27). Its
  handler checks the email is free, makes the account and records `AccountRegistered`; the outcome's result is
  the account's id. The account is written before the reply, because the handler runs against SQLite inside the
  publish call.
- **Sign-in is a query, and records nothing.** It answers `{ token }` or `401`, the same answer for an unknown
  email and a wrong password. The token is the account id with an HMAC over it, under a key the database keeps
  (`secrets`), so tokens outlive a restart. Passwords are hashed with scrypt behind a port.
- **Operations are read at `/v1/operations/:id`.** The Tracker was mounted at `/v1/tracker/operations/:id`; the
  product's API names the shorter path, and nothing else used the old one. The convention text in
  `conventions/typescript.yaml` and the Tracker's comments follow it.
- **Shapes at the transport, values in the domain.** A body is checked for its type only (`coerceTypes` is off, so
  a number sent for a password is a 400, not a string). A value (an email, a password length, a role) is refused
  by the domain, as an operation's `ERROR`.
- **Authentication is the transport's, once.** `bearerAuthentication` reads `Authorization: Bearer <token>`: no
  header is anonymous; a header that proves nothing is a `401` on every route. The roles `traveller` and `host`
  are Accounts' own (`AccountRole`); the shared kernel's `Role` remains the caller's authority (`USER`, `ADMIN`).

## Consequences

- A write is durable when its answer is sent; a crash mid-request loses that request, as a rolled-back one.
- Writers are serialised: one transaction at a time on the file. That is the cost of one connection; it is fine
  for one application process on local disk, and not for several processes sharing the file.
- Tokens have no expiry and no revocation in this feature. A person signed out is not signed out until the key is
  changed.
- The Tracker's public path moved; `GET /v1/tracker/operations/:id` no longer answers.

## When to revisit

When more than one process serves the database, or when a person must be able to end a session (then tokens
become stored sessions, and sign-in records one: the storm decides that first). Changing the key signs everyone
out.
