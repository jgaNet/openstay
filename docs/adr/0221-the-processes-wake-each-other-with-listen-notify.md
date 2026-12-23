# 221. The processes wake each other with LISTEN/NOTIFY

Date: 2026-12-23. **Accepted**, by the maintainer, who asked for `LISTEN/NOTIFY` to wake the other processes, after the commands
were made durable (ADR 219) and the API ran as two replicas (ADR 220).

## Context

Two replicas share one database (ADR 220), and each learns what the other left only by reading it again on its own timer:

- a command a replica stored and did not decide, because it stopped (a rolling update stops one at each deploy), stayed claimed
  for five minutes, then waited for the other's next jobs tick (ADR 219): its operation stayed `PENDING` that long;
- the lead the stopping replica let go was taken within a second, as the notices' sender asks for it every second (ADR 182), but
  the sweeps — the requests that expire, the bookings that lapse, the refunds and payouts owed — ran only at the next jobs tick,
  up to a minute later, `JOBS_INTERVAL_SECONDS` more where it is set higher.

A broker was not needed for either: the replicas already share PostgreSQL, whose `NOTIFY` tells every connection that `LISTEN`s
on a channel.

## Decision

- **Every process listens on the channel `akoste_wake`** from the end of its start (once its handlers are subscribed and its own
  recovery has run) to the beginning of its stop, on a connection of its own named `akoste-waking`
  (`src/Architecture/Infrastructure/Postgres/PostgresWakeUps.ts`, `database.wakeUps()`). A wake-up is sent as one `pg_notify` on
  the database's connection without a transaction, with its kind and the process that sends it; a process ignores its own.
- **A wake-up says only that something may be waiting.** What it wakes does what its tick does — it reads the database and takes
  its share with `SKIP LOCKED` or the leader's lock — so a wake-up lost, doubled or late changes nothing but how soon. A
  connection lost is opened again after a second, and every listener is then called once, as a wake-up may have gone unheard.
- **`commands`: a process that stops gives back the commands it holds.** After the drain of its stop (ADR 200), before its
  database is closed, `DurableCommandBus.release()` lapses the claim of every command it stored and did not decide
  (`CommandStore.release()`), and wakes the others if there was one: they run `recover()` at once. A command still running when
  the drain ended and committed afterwards is run once all the same: its operation's id is in the inbox (ADR 219).
- **`leader`: the leader that stops lets the lead go, then wakes the others**: they run their jobs tick at once, so the one that
  takes the lead runs the sweeps now.
- A process that dies sends nothing: what it held is taken as before, once its claim lapses and at the next tick.

## Consequences

- Through a rolling update, a command accepted by the replica that stops is decided by the other within a second, and the sweeps
  miss no tick.
- Each replica opens one more connection: 12 (its pool of 10, its leadership, its listener), 36 during an update, of PostgreSQL's
  100.
- A wake-up makes the others run a tick out of turn; the sweeps already allow a second run close to the first (ADR 182).
- Held by `PostgresWakeUps.spec.ts` (two processes, a connection lost, a listener closed), `PostgresCommandStore.spec.ts` (a
  process gives back its own commands and no other's), `DurableCommandBus.spec.ts` (a release wakes the others, an empty one
  nobody) and `wake-ups.e2e.spec.ts`: two whole applications whose timer ticks once an hour, where a command given back is run
  within seconds and the replica that takes the lead runs the sweeps at once; each case fails without its wake-up.
