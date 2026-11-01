# 11. A host is told of each new booking through an outside service, sent until it accepts, once

## Context

Feature 10 (`conventions/storms/notify-the-host.yaml`). Hosts want to know at once when someone books, or asks to book. The notice
goes through an outside notification service that is not reliable: it may refuse a notice, or not answer, and the machine OpenStay
runs on may lose power at any moment. A booking that was recorded must have its notice accepted in the end; a booking that was not
recorded must have none; and the same notice sent twice after a crash must do no harm, because the service recognises a notice by
its id.

The context map already declared `Notifications` (ADR 1 and the strategic session), and the relationship from Booking to
Notifications as planned. The storm decided three hot spots before the code: who notifies the host (Notifications, from integration
events Booking publishes; Booking knows nothing of the outside service); what is owed and when it is done (a delivery per notice,
its body fixed when it is owed, done when the service answers 2xx, retried by a scheduled sender); and whether accepting a request
notifies again (no: the host already knows of it).

## Decision

- **Booking publishes two facts in the shared kernel's words, and nothing else.** `BookingConfirmed` and `BookingRequested`, each with
  the booking and its host. A domain event handler in Booking publishes each one as an integration event, from the reaction's own
  transaction, through the outbox (ADR 3, ADR 24). Accepting, declining or expiring a request publishes nothing new.
- **Notifications owes one notice per fact, in the reaction's transaction.** An integration event handler owes a `Delivery`: an
  aggregate whose id is the notice's own, generated when it is owed, and whose body (`kind`, `hostId`, `bookingId`) is fixed then.
  The owing records `NoticeOwed` in the same transaction, so the notice is durable if and only if the fact it answers is.
- **The sender sends what is owed, and records each answer in its own transaction.** A sweep runs every quarter second while
  `NOTIFY_URL` is set. Each due notice is sent once per run, outside any transaction, with `POST {NOTIFY_URL}` and the body
  `{ id, kind, hostId, bookingId }`, and a two-second answer limit. A 2xx is accepted and records `NoticeAccepted`; anything else is
  recorded as an attempt that failed, and the next attempt is due after 500 ms for the first retry and 4 s after each later one, so
  a retry comes within a second of the first failure and within five seconds of each later attempt.
- **A crash between the send and its recording sends the notice again, with the same id.** That is at least once, which the service
  makes harmless by recognising the id. The reaction is not made idempotent by hand: the bus's inbox and the outbox already hand a
  fact over once, and a fact that never committed owes nothing.
- **Without `NOTIFY_URL` nothing is owed and nothing is sent.** The Notifications module has no reaction and the sender does not run.
  A booking made without a service leaves no notice to send later, so configuring a service later does not notify the bookings made
  before it. That is a decision of this feature, recorded here so it can be reversed.
- **`NOTIFY_URL` is refused at start when it is not an absolute http or https URL**, as the TTLs are refused when they are not whole
  seconds: a deployment error must not reach each notice.

## Architecture

The context map changes in one place: the Booking → Notifications relationship is no longer `planned`, because the code carries it,
and its reason names the two facts it carries. No context is added, since `Notifications` was declared before the first feature, and
no other relationship is added. The shared kernel gains the two integration events, which both contexts read.

## Consequences

- A booking's notice is owed in a second transaction after its own. Between the two, the booking exists and its host has no notice
  yet. That window is the outbox's delay, and it is closed by the next relay, never lost.
- The sender is sequential: one service that takes two seconds to answer delays the notices behind it by that long. A pilot's volume
  does not need more; a second, parallel sender would need its own storm and its own decision about order.
- Notices owed while no service is configured are never sent. An operator who configures a service later does not notify bookings
  made earlier. The notices table is the place such a backlog would be counted and sent from, if the product wants that instead.
- The outside service's id contract is relied on: a notice sent twice is one notice only if the service keeps the id it received.

## When to revisit

When a host must be told of more than a new booking or request, such as a cancellation or a change of dates: each is a new fact
Booking publishes, and a new subscription here, decided in a storm first. When the sender cannot keep up with the bookings: a
parallel sender, with the same ids, decided before it is written. When the product wants notices owed without a configured service
sent once one is set: the sender's start moves, and the decision above is changed in this record, not silently.
