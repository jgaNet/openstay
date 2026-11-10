# 57. A message is announced by Messaging, and Notifications keeps the window that says how often a conversation's party is told

## Context

Request 55 (`conventions/storms/message-notices.yaml`) tells the other side of a conversation that a message is waiting: the traveller
when the host or a manager writes, the listing's host when the traveller writes. The sender is never told, and managers and viewers
never are. A conversation does not send a notice for each message: once an account has been sent one for a conversation, the new
messages of that conversation send nothing for `MESSAGE_NOTICE_WINDOW_SECONDS` (900 when unset), counted from that notice. Delivery is
the one request 10 already has (ADR 12): a notice the outside service has not accepted with a `2xx` is offered again, with the same
id, until it is accepted.

The storm's hot spot is who keeps the window. It is decided: Notifications keeps it, as a rule on Messaging's `MessageSent`. Messaging
knows nothing of notices.

## Decision

- **Messaging says that a message was sent, and nothing more.** The conversation records `MessageSentEvent` with the message's id, the
  conversation's id, the sender, and the two parties: the traveller and the listing's host. A domain-event handler translates it into the
  integration event `MessageSentIntegrationEvent` in the shared kernel (`MessagingIntegrationEvents.ts`), published in Messaging's own
  words once the message is durable (ADR 11). The event carries the id of the message it announces.
- **Notifications keeps the window, per account and per conversation.** Its `MessageNoticeOwing` decides, for each message, who is told
  (the other party, never the sender) and whether a notice is owed: one is owed only when the account has no notice for the
  conversation within the window. The window is one row per (account, conversation), unique on that pair and written under an optimistic
  version, so two servers on one database that see the same message send one notice.
- **Messaging keeps no window and no notice.** It is not wired to know whether a notice service exists: its events are published whether
  or not `NOTIFY_URL` is set. Without `NOTIFY_URL` the Notifications context is not wired, and nothing is owed, stored or sent.
- **The relationship is declared in the domain map** as `Messaging → Notifications`, mechanism `integration-event`, with the
  published-language and anti-corruption-layer patterns, as Booking's relationship to Notifications is (ADR 12).

## Consequences

- A message's notice is owed from the moment its event reaches Notifications; a crash before the event is relayed means no notice yet,
  and a crash after means the notice is owed and kept by Notifications, offered again under the same id until accepted (ADR 12).
- Messaging's event is the one contract between the two contexts. Changing who is told, or the window, is a change in Notifications alone.
- The window is set by the composition root from `MESSAGE_NOTICE_WINDOW_SECONDS`, a whole number of seconds, 1 or more; a value outside that
  stops the server at start, as `JOBS_INTERVAL_SECONDS` does.
