# 57. A sent message is announced as an integration event, and Notifications alone decides who is told and how often

## Context

Request 55 (`conventions/storms/message-notices.yaml`) tells the other side of a conversation that a message is waiting: the traveller
when the host or a manager writes, the listing's host when the traveller writes. The sender is never told, and managers and viewers
never are. Repeated messages do not each send a notice: once an account has been sent one for a conversation, the next
`MESSAGE_NOTICE_WINDOW_SECONDS` (900 by default) send nothing more. Delivery is the one request 10 already has (ADR 12): a notice the
outside service has not accepted with a `2xx` is offered again, with the same id, until it is accepted.

The storm's hot spot is who keeps the window. It is decided: Notifications keeps it, as a rule on Messaging's `MessageSent`. Messaging
knows nothing of notices.

## Decision

- **Messaging says that a message was sent, and nothing more.** The conversation records `MessageSentEvent` with the message's id, the
  conversation's id, the sender, and the two parties (the traveller and the listing's host). A domain-event handler translates it into the
  integration event `MessageSentIntegrationEvent` in the shared kernel (`MessagingIntegrationEvents.ts`), published as Messaging's own
  words, once the message is durable (ADR 11). The event carries the id of the message it announces.
- **Messaging keeps no window and no notice.** Who is told, how often, and whether a notice was sent are Notifications' facts. Messaging
  is not wired to know whether a notice service exists: its events are published whether or not `NOTIFY_URL` is set.
- **The relationship is declared in the domain map** as `Messaging → Notifications`, mechanism `integration-event`, with the
  published-language and anti-corruption-layer patterns, as Booking's relationship to Notifications is (ADR 12).

## Consequences

- A message's notice is owed by Notifications from the moment its event reaches it; a crash before the event is relayed means no notice
  yet, and a crash after means the notice is owed and kept in Notifications' own store, as for a booking (ADR 12).
- Messaging's event is the one contract between the two contexts. Changing who is told, or the window, is a change in Notifications alone.
- A message sent while `NOTIFY_URL` is unset has no notice, as with bookings (ADR 12): nothing is owed, stored or sent.
