# 9. Notifications owes the host a notice until the service accepts it; the relay acknowledges a fact once its reactions have ended

## Context

Feature 10 (notify the host) sends each host a notice when a booking is confirmed at once or a request is
made, through an outside service that may refuse or not answer, on a machine that may lose power at any
moment. The storm (`conventions/storms/notify-the-host.yaml`) decided three hot spots: Notifications, a
context of its own, hears it from integration events Booking publishes, and Booking knows nothing of the
service; a Delivery per notice, its body fixed when it is made (NoticeOwed), done when the service answers
2xx (NoticeAccepted), retried by a scheduled sender; an accepted request notifies nobody. ADR 1 declared the
relationship Booking → Notifications `planned`; this decision is the code that carries it.

Writing it showed a gap in the building blocks: the outbox relay marked an entry published as soon as the
bus had it, before the reactions it set off had committed. A crash in that window — the reaction's
transaction not yet committed, the entry already gone — lost the fact, and with it a host's notice.

## Decision

- **Booking publishes, in its public words** (`SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents.ts`):
  `BookingConfirmed` and `BookingRequested`, each from a domain event handler in Booking
  (`Application/Events`) through `publishIntegrationEvent()`, so through the outbox. `BookingRequestAccepted`
  is not published: the host already knows of the request.
- **A Delivery is Notifications' aggregate.** `Delivery.owe()` fixes the notice — its id is the Delivery's id,
  its kind `booking-confirmed` or `booking-requested`, its host, its booking — and makes it due at once.
  `accept()` records NoticeAccepted and it is never due again; `refused()` makes it due again 0.5 s after a
  first failed attempt ended, then 1, 2 and 4 s (`RETRY_AFTER_MS`), inside the storm's one and five seconds.
- **One notice per booking.** The anti-corruption handlers owe a notice only when the repository has none for
  the booking (`findByBooking`); `notice_deliveries.booking_id` is UNIQUE, so two reactions racing on the same
  fact cannot both commit. A fact heard twice after a crash makes no second notice under another id.
- **The scheduled sender is an application service** (`NoticeSender`), run every 0.25 s by the composition root
  when `NOTIFY_URL` is set (`sendDueNotices`, a named export of the wiring, as Booking's sweep is). It sends
  each due delivery through a port the context owns (`INoticeService`, answered by `HttpNoticeService`: `POST`
  with a 2 s timeout, accepted on 2xx), outside any transaction, then writes the outcome on a fresh read in a
  transaction of its own. A delivery being sent is not sent beside itself. Without `NOTIFY_URL` the deliveries
  are still owed and stored, and nothing is sent.
- **The relay acknowledges an entry once its reactions have ended** (`relayOutbox`, `IOperation.handled`, set
  by `InMemoryEventBus`): an entry stays pending until every subscriber it was handed to has committed or
  rolled back, and is not handed to the bus a second time meanwhile. A crash before a reaction commits leaves
  the fact in the outbox, and the start's relay publishes it again. An entry nobody subscribes to, or published
  through a bus that says nothing of its reactions, is acknowledged at once, as before.

## Consequences

- Every booking recorded is owed its notice, across any crash: Booking's fact, Booking's integration event and
  Notifications' delivery each stay durable until what follows them is.
- A crash after the service's 2xx and before the outcome is written sends the same notice again, with the same
  id and body, which the service recognises; a notice is sent at least once, never under two ids.
- A reaction that fails is still not retried by the relay (unchanged): its entry is acknowledged once it ended.
- The sender polls SQLite four times a second; at the pilot's scale that costs nothing worth a wake-up signal.
