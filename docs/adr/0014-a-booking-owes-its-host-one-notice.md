# 14. A booking owes its host one notice, however often the fact arrives

## Context

Since ADR 12, the relay acknowledges an outbox entry only once its reactions have committed, so a fact a crash interrupted is handed out again. The bus's inbox, which skips a fact a subscriber already handled, lives in memory and does not outlive the process. After a restart, a fact whose reaction had committed but was not yet acknowledged reached the notice's reaction a second time, and the host was owed two notices of one booking. J3's chaos test, which kills the server as soon as a booking is answered, found it before J3's runs started.

This change was made to the tree between two series of features, by the maintainer's decision, and not by a feature.

## Decision

- **A booking owes its host one notice.** The reaction asks the deliveries whether a notice is already owed for the booking, and owes nothing more if it is: the fact was handled.
- **The table says it too:** `booking_id` is unique among the deliveries, so a second notice for a booking is refused by storage as well.

`src/Contexts/Notifications/Application/Events/OweNoticeHandler.spec.ts` pins it.

## Consequences

The rule is the domain's ("one notice per booking"), so it holds whatever delivers the fact. A durable inbox, a table of the facts each subscription handled written in the reaction's transaction, would be the general answer for every reaction; it is not needed by this one.

## When to revisit

When a second reaction must run once per fact and has no such rule of its own: then the inbox becomes durable.
