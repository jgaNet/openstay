# 58. A message is reported in Messaging, hidden from its reporter there, and Moderation keeps the report for the administrators

## Context

Request 56 (`conventions/storms/reporting-a-message.yaml`): whoever receives a message can report it, and stop seeing it at once.
A message of the traveller is reported by the listing's host or a manager of its organisation; a message of the host's side by the
traveller; a viewer reports nothing and nobody reports their own message. An account reports a message once, with a reason of 1 to 500
characters. The report waits, open, for the administrators (ADMIN_EMAILS, request 37).

## Decision

- **Messaging decides who may report and what the reporter reads.** `Conversation.report` enforces the rules above, refuses a second
  report by the same account (`MessageAlreadyReported`), and records `MessageReported`. The conversation keeps a per-reader exclusion:
  `GET /v1/conversations/{id}` leaves out, for the caller, the messages they reported, and `unread` (`/mine`, `/unread`) does not count
  them. Everyone else, the sender included, reads the message as before; the message itself is unchanged.
- **The report has its own id, born in Messaging** with the report, and the integration event `MessageReported` (shared kernel,
  `MessagingIntegrationEvents.ts`) carries it with the message, the conversation, the sender, the reporter, the reason and when.
  `POST /v1/messages/{id}/report` is accepted (202) and the operation's result is that id.
- **A new context, Moderation, keeps the report** for the administrators, open until one closes it. It builds its report on the id the
  event announces. The relationship Messaging → Moderation is declared in the domain map: integration event, published language and
  anti-corruption layer. Messaging knows nothing of administrators; Moderation knows nothing of conversations beyond the event.

## Consequences

- A message not in a conversation the caller reads, or that does not exist, is reported as not found, as a conversation is.
- Changing who administers or how a report is closed is a change in Moderation alone.
