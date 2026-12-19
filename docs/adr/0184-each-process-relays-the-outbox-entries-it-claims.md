# 184. Each process relays the outbox entries it claims, taken with SKIP LOCKED

Date: 2026-12-19. **Accepted**, by the maintainer, who asked for the second step towards serving the application from more than
one process.

## Context

The outbox (ADR 24) is relayed after every commit and at start, by whichever process committed. With several processes on one
database, each relay read every pending entry and handed it to its subscribers: two processes delivered the same fact at once.
Nothing was done twice — a reaction records its inbox row first, in its transaction under the write lock (ADRs 44 and 123), so the
second finds it and does nothing — but every reaction ran its first steps twice and waited for the write lock behind its twin, and
a failing reaction failed, and logged, once per process.

## Decision

- **A relay claims what it delivers.** `PostgresOutbox.pending()` marks the entries it answers with the process's id
  (`PostgresDatabase.instance`) and a time until which it answers for them (`claimed_by`, `claimed_until`, five minutes), in one
  statement that takes the rows with `FOR UPDATE SKIP LOCKED`: two processes claiming at once never claim the same entry and never
  wait for each other. It answers the pending entries no process claims, those whose claim has lapsed, and those its own process
  claims, at most a hundred, oldest first; the rest wait for the next relay, of this process or another.
- **An entry whose delivery failed is given back** (`Outbox.release`), for any process to deliver at its next relay; one whose
  process stopped is taken by another once its claim lapses. The relay is otherwise unchanged: an entry is acknowledged once every
  subscriber's reaction has committed, and the inbox still drops a message a subscriber already handled.
- **The claim, its release and the acknowledgement run on the database's connection of its own** (`autonomous()`, ADR 159),
  committed at once: on the shared connection they could join a transaction of this process and be rolled back with it. That
  connection sees committed rows only, so an entry still staged is never claimed.
- The in-memory outbox, read by one process, claims nothing.

## Consequences

- Several processes share the relay: each fact is delivered by one of them, and taken over by another within five minutes when
  that one stops.
- A delivery that lasts longer than its claim may be taken by a second process; the inbox keeps it done once, as before.
- The deployment keeps one replica until more is asked; with ADR 182, nothing a second replica would run twice remains.
