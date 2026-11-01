# 11. The outbox relay acknowledges an entry once its reactions have committed

## Context

The building blocks came from clean-ddd's reference, whose relay marked an outbox entry published as soon as the bus had it. The reactions ran afterwards, each in a transaction of its own. A process that died in between had acknowledged a fact no reaction had committed, and no later relay handed it out again. OpenStay's pilot found it: a tree built on the same blocks, with a durable outbox, lost a host's notice when its server was killed ([the record](https://github.com/jgaNet/clean-ddd/blob/main/docs/evaluations/2026-11-01-openstay-pilot.md)). The reference fixed it in every language ([its ADR 24, revised](https://github.com/jgaNet/clean-ddd/blob/main/docs/adr/0024-events-are-durable-before-they-are-published.md#revision-an-entry-is-acknowledged-once-its-reactions-have-committed)).

## Decision

The reference's fix, as it is:

- **An operation says when its delivery is done.** It carries `delivered`, which settles once every reaction the message reached has finished, and says whether all succeeded.
- **The relay acknowledges an entry on `delivered`, and on nothing sooner.**
  - An entry whose reaction failed stays pending, and the next relay hands it only to the subscriber that failed.
  - An entry on its way is not handed out twice. The relay knows it by its id, process-wide, not by the outbox object: this tree builds an outbox adapter for each unit of work, over the same table.
- **The bus decides each subscriber's inbox entry by that subscriber's own outcome,** not by the status every subscriber shares.

`src/Architecture/Application/Outbox.spec.ts` pins it.

## Consequences

This change was made to the tree between two series of features, as the reference changed, and not by a feature: it is recorded as the reference's.


A store's outbox, when Booking or Notifications gets one, still needs an inbox of its own, written in each reaction's transaction, so that a fact relayed again after a crash reaches each subscriber once.

## When to revisit

When the reference changes its relay again, the change is ported here the same way.
