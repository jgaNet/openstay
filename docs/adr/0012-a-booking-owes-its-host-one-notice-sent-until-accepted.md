# 12. A booking owes its host one notice, sent until an outside service accepts it

## Context

Hosts want to know at once when someone books, or asks to book. The notice goes through an outside notification service,
which may refuse a notice, fall silent for more than two seconds, or be unreachable, and the machine can lose power at any
moment. Feature 10 of the pilot (`conventions/storms/notify-the-host.yaml`) asks for: a notice for each new confirmed
booking and each new request; delivery until the service accepts it with a 2xx; no loss across a crash; one notice per
booking, whatever is retried.

`conventions/domain.yaml` already declared the Notifications context and the relationship Booking → Notifications, planned
before the code that carries it (CTX-MAP-DECLARED). The relationship is an outbound integration event, which Booking
publishes in its own words, and which Notifications reads through an anti-corruption handler.

## Decision

- **The relationship is carried by integration events.** Booking's domain events `BookingConfirmedEvent` and
  `BookingRequestedEvent` are translated, by Booking's own reactions, into `BookingConfirmedIntegrationEvent` and
  `BookingRequestedIntegrationEvent`, which live in the shared kernel's `IntegrationEvents` folder as the published
  language. Notifications subscribes to them. Booking knows nothing of the notification service. The relationship is no
  longer `planned` in `conventions/domain.yaml`.
- **Accepting or declining a request owes nothing.** The storm decided it: only the two booking facts publish a notice.
- **A booking owes one notice, enforced by the rule and by storage.** `NoticeOwing` (a domain service) asks whether the
  booking already owes a notice and makes one only if it does not; the table keeps `booking_id` unique as well. A redelivered
  fact, after a crash, therefore owes nothing new.
- **A notice is an aggregate whose body is fixed when it is made.** `Notice.create()` generates its id and records
  `NoticeOwed`. Its only change is its acceptance, which records `NoticeAccepted` once. The id is the notice's, sent to the
  service as `id`, and every offer of the same notice sends the same id, so the service recognises a repeat.
- **A scheduled sender offers owed notices.** Every second the composition root runs one round of `NoticeDelivery`: each
  owed notice is offered to the service concurrently, with a two-second timeout (`HttpNoticeService`); a 2xx is recorded in a
  transaction of its own, which re-reads the notice first. A round that is still running is not doubled. A notice that was
  not accepted is offered again by the next round, so its retry comes within a second of a failure, and every later one
  within a few seconds of the previous attempt.
- **Without `NOTIFY_URL`, the context is not wired.** Nothing is owed, stored or sent. The sender and the reactions exist
  only when there is a service to send to.

The sender is not a command: the storm declares Notifications with no commands and no queries, and a retry every second
would otherwise be an operation recorded every second in the Tracker.

## Consequences

- Crash safety rests on ADR 11: the booking's fact is durable in the outbox with the booking, is relayed after the commit,
  and stays pending until the Notifications reaction has committed its notice. A notice accepted but not recorded is
  offered again under the same id.
- The outbound call happens outside any transaction, so no write waits on the network.
- A booking made while `NOTIFY_URL` is unset has no notice, even if the variable is set later: notices are owed from the
  moment the context is wired.
- A reaction that fails is not retried by the bus within the same run (ADR 11); the sender is what retries a notice, and
  the notice is only owed once the booking's fact has reached Notifications.
