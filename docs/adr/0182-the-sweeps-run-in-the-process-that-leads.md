# 182. The sweeps run in the one process that leads, chosen by a PostgreSQL lock

Date: 2026-12-18. **Accepted**, by the maintainer, who asked for the first step towards serving the application from more
than one process.

## Context

Every process that serves the application runs the sweeps on a timer (`createApplication`, every `JOBS_INTERVAL_SECONDS`):
it expires the requests, lapses the unpaid bookings, reminds the payments, sends the arrival instructions, asks for the owed
refunds and payouts, syncs the outside calendars, holds and releases the deposits; a second timer offers the owed notices.
Two processes would run each of them twice. Each command re-decides on what it reads under the write lock (ADRs 44
and 123), so a second run mostly finds nothing to do, but a notice offered by two processes at once is sent
twice, and the work is done twice for nothing. That is why the deployment kept one replica.

## Decision

- **One process leads, and only it runs the sweeps and offers the owed notices.** `PostgresDatabase.leadership()` answers a
  `PostgresLeadership`, on a connection of its own, that holds the session advisory lock `7102` (`LEADER_LOCK`, beside the
  write lock `7101`). Each tick asks it `leads()`: a process that does not hold the lock tries to take it
  (`pg_try_advisory_lock`, never waiting); one that holds it checks in `pg_locks` that it still does.
- **The lead passes on by itself.** When the leader stops, closes or loses its connection, PostgreSQL releases the lock and
  the next process to tick takes it; a process whose connection failed answers false and opens a new one at the next tick.
  No other machinery (a lease table, a heartbeat, a coordinator) is added: the database every process already shares decides.
- **Everything else stays where it is.** The routes, MCP over HTTP, the operations, the outbox and the rate-limit counts are
  already in PostgreSQL and served by any process; the relay of the outbox at start stays in every process, the bus's inbox
  dropping a message it already delivered (EVENT-AFTER-COMMIT).

## Consequences

- A second process no longer runs a sweep twice; during a handover, a tick may run in the old and the new leader at once,
  and the commands re-decide under the write lock as they do today.
- A process that leads holds one more connection to PostgreSQL.
- **The tellings to a channel manager that failed are kept in PostgreSQL** (`PostgresTellingFailures`, in Distribution's
  schema), no longer in the memory of the process that failed: the activity of a connection, asked of any process, shows
  them, and a restart forgets none. Each is written on the database's connection of its own (`autonomous()`, as ADR 159's
  counters are), so the reaction's rolled-back transaction does not undo it. No state that a second process needs is kept
  in one process any more.
- The deployment keeps `replicas: 1` until more is asked; the next steps — an outbox relay that several processes share
  (`SKIP LOCKED`), a managed PostgreSQL — are decisions of their own.
