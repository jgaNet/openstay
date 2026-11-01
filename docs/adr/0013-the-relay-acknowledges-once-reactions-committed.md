# 13. The outbox relay acknowledges an entry once its reactions have committed

## Context

The building blocks came from clean-ddd's reference, whose relay marked an outbox entry published as soon as the bus had it. This tree had already changed that (ADR 11): its relay waits until the reactions have finished before it marks an entry published. Two defects were left, which the reference has since fixed in every language ([its ADR 24, revised](https://github.com/jgaNet/clean-ddd/blob/main/docs/adr/0024-events-are-durable-before-they-are-published.md#revision-an-entry-is-acknowledged-once-its-reactions-have-committed)):

- a reaction that failed was acknowledged with the others, so its fact was never handed to it again;
- the bus decided each subscriber's inbox from the operation's status, which every subscriber shares, so it said how the last of them ended, not how this one did.

## Decision

The reference's fix, in the shape this tree already gave its relay:

- **`settled` says whether every reaction succeeded.** The relay marks an entry published only then. An entry whose reaction failed stays pending, and the next relay hands it only to the subscriber that failed.
- **Each subscriber's inbox is decided by that subscriber's own outcome,** through a delivery that notes its own failure.
- **The entries in flight stay known by id,** process-wide, as ADR 11 already had them: this tree builds an outbox adapter for each unit of work, over the same table.

`src/Architecture/Infrastructure/EventBus/Relay.spec.ts` pins it.

## Consequences

This change was made to the tree between two series of features, as the reference changed, and not by a feature: it is recorded as the reference's.


A store's outbox, when Booking or Notifications gets one, still needs an inbox of its own, written in each reaction's transaction, so that a fact relayed again after a crash reaches each subscriber once.

## When to revisit

When the reference changes its relay again, the change is ported here the same way.
