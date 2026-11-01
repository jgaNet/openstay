# 11. A relay marks a fact published once its reactions have finished

## Context

A domain event is stored in the outbox with the writes it describes, and relayed after the commit (ADR 24 in the code's
own references; the rule EVENT-AFTER-COMMIT in `conventions/architecture.yaml`). The relay publishes each pending entry
through the bus, with the entry's id as the message's id, and then marks it published.

The bus hands a message to its subscribers synchronously, but a reaction runs in a transaction of its own (ADR 30 in
the code's references), and that transaction begins only after the bus has returned. `relayOutbox` therefore marked the
entry published before its reaction had started its transaction, let alone committed it. A process killed in that
window kept the fact out of the outbox and the reaction's writes out of the database: the fact was lost.

Notifications (ADR 12) is the first feature whose promise depends on this: every booking recorded must be announced in
the end, whatever crash happens in between. The rule as written in `conventions/architecture.yaml` already promises it
("every durable fact must reach them"); the implementation did not keep it.

## Decision

- **The bus reports when a message is finished with.** Every published operation carries `settled`, a promise that
  resolves once each subscriber has finished the message: its reaction committed, or failed and was rolled back. It is
  optional on `IOperation`, so a bus that does not track completion keeps working.
- **The relay waits for it before it marks the entry published.** `relayOutbox` is asynchronous: it publishes an entry,
  awaits `settled`, and only then deletes it from the outbox. A crash while a reaction runs leaves the entry pending, and
  the next relay, or the start of the application, delivers it again.
- **An entry being delivered is not delivered twice.** A reaction's own commit relays what is pending, and that includes
  the entry still being handled by the relay that started it. A process-level set of ids in delivery makes the nested relay
  skip them.
- **`ExecutionContext.withTransaction()` awaits the relay** before it runs its after-commit callbacks, and the application
  awaits the relay at start.

Delivery stays at least once: a reaction interrupted by a crash runs again after the restart. The reactions are written
for that: a second run of a reaction publishes or saves what the first would have, and a fact that is already recorded
is not recorded twice (ADR 12 keeps one notice per booking for this reason).

## Consequences

- A fact is durable until every subscriber has finished with it; a subscriber that fails is not retried in the same run
  (its failure is on the operation), as before. Only a crash keeps an entry pending.
- A relay returns later than before: the commit that relays an event returns once its reactions have finished. No
  request waits for it, since commands are sent on the bus; a synchronous caller of a command waits for the command's
  reactions as well.
- The architecture's rules do not change: EVENT-AFTER-COMMIT and the outbox description already said this. What changes is
  the implementation, and the spec `Outbox.spec.ts` now names the window.
