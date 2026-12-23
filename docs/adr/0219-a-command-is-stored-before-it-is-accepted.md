# 219. A command is stored before it is accepted, and run again when its process stopped

Date: 2026-12-23. **Accepted**, by the maintainer, who asked for the commands to be durable after discussing a broker on PostgreSQL
in place of the in-memory bus.

## Context

The facts are durable: a domain event is written to the outbox with the state it describes and relayed after the commit (ADR 24),
each process relaying the entries it claims (ADR 184). The commands were not. A route that answers `202 { operationId }` published
the command on the in-memory bus, and the handler ran in the same process. A process that stopped between the `202` and the
handler's commit (a deploy, a crash, a node drained) lost the command: nothing was decided, nothing ran it again, and the operation
the client follows stayed `PENDING` for good. The same held for a command a tool, a job or a route answered at once published.

A broker in place of the bus was weighed: a queue on PostgreSQL with `LISTEN/NOTIFY`, or an outside one. The facts need none of it,
and the commands need only to be kept until decided; the database every process already shares does that.

## Decision

- **A command is stored before it runs.** The application's bus is decorated by a `DurableCommandBus`
  (`src/Architecture/Infrastructure/EventBus/DurableCommandBus.ts`): a command published fresh — from a route, a tool, a job — is
  written to the `commands` table (`PostgresCommandStore`, in the building blocks' schema) with its payload, the caller it runs for
  (`auth`) and its trace, under the id its operation carries, claimed by the process for five minutes. Its handler waits for the
  write; the operation's `stored` says when it is through, and `acceptCommand` answers `202` only then. A command that cannot be
  stored is failed, and runs nowhere.
- **It is forgotten once decided.** When the handler has decided it — success or refusal, a refusal is an outcome — the row is
  deleted. Only a command whose handler never finished stays.
- **A command whose process stopped is run again, once, under the same id.** `recover()` takes the commands whose claim has lapsed,
  with `FOR UPDATE SKIP LOCKED` so two processes never take the same one, and publishes each again under its id, in a context built
  for its caller and its trace. It runs at every start, once the handlers are subscribed, and at each tick of the jobs' timer. A
  command whose operation already reached its outcome (the Tracker's record) is only forgotten. A stored command runs under its
  operation's id in the inbox, inside its transaction (`CommandHandler`, beside ADR 203's `runKey`): run again after a commit its
  process did not live to acknowledge, it finds its record and changes nothing.
- **A command that carries a secret is never stored.** A payload with a field named `password`, `secret`, `token`, `code` or
  `recoveryCode`, at its first level, is published as before, from memory: those are the sign-in and verification steps, answered at
  once to a caller who is still there, and a secret is not written to the database, even for a moment.
- **The payload is kept as V8 serializes it**, so that bytes (a photo, a proof of transfer) and dates come back as they went in.
- Facts, and the messages the outbox relays (they carry their entry's id), are published as before. The in-memory bus stays the
  bus every process dispatches on; nothing outside the building blocks and the bootstrap changes.

## Consequences

- A `202` promises an outcome that a stop of the process no longer takes away: the command is decided by the next process to start,
  or by another one within five minutes and one tick.
- Every command not carrying a secret costs an insert and a delete on its own connection, before and after it runs, and an inbox row.
- A handler that runs longer than its claim may be run a second time by another process; the inbox keeps its writes done once, and
  what it asked another system before its transaction (ADR 205) is asked again, under the idempotency key that system was given
  (ADR 199).
- A new command whose payload holds a secret under another name would be stored: name such a field as the list does, or add it to
  the list, here and in the code.
