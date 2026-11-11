# 71. A suspicious account is flagged by Moderation from the facts it receives, once of a kind a day, and the flag decides nothing

## Context

Feature 68 (`conventions/storms/suspicious-accounts.yaml`): a traveller who cancels more than 3 bookings in 24 hours, or who sends the
same first message to more than 5 different hosts in an hour, is flagged for the administrators, who read every flag at
`GET /v1/admin/flags`, the newest first. The cancellations are Booking's, the conversations Messaging's; the flags are for the
administrators, whose context is Moderation. There is at most one flag of each kind per account and day (UTC), with two servers on one
database and with facts that happen at the same moment. A flag decides nothing: the account is never told and nothing it does changes.

## Decision

- **Moderation keeps its own counts from the facts it receives** (the storm's hot spot). Booking says `BookingCancelled`, which now
  carries `cancelledAt`, the instant of OpenStay's clock it was cancelled at; Messaging says `ConversationStarted` with the conversation's
  id, the traveller, the listing's host, the first message's text and `startedAt`. Neither upstream knows of flags, and Moderation asks
  neither of them anything: the relationships Booking → Moderation and Messaging → Moderation are published languages read through
  anti-corruption handlers.
- **One watch per account, an aggregate.** `AccountWatch` keeps the account's cancellations as a traveller (by booking) and the first
  messages it wrote (by conversation, with the host and the text), as long as they can still count, and the flags they raised. A
  cancellation by the host or the platform is not the traveller's behaviour and is not kept. The watch raises `many-cancellations` at
  the cancellation that makes 4 or more different bookings in the 24 hours up to it, and `same-message` at the first message that makes
  6 or more different hosts written the same text, exactly, in the hour up to it; a flag's `at` is the time of that cancellation or
  message, and the watch records `AccountFlagged`. A flag of a kind on that UTC day already is enough: none is raised again that day.
- **Once, whatever the timing.** The watch is saved at the version it was read at (ADR 53): of two facts about one account handled at
  once, here or on another server, one wins and the other is re-counted on what the first wrote. The flags table is also unique on the
  account, the kind and the day.
- **Only administrators read the flags** (the accounts whose email is in `ADMIN_EMAILS`, through the port `IAdministrators` Moderation
  owns); anyone else is answered `403`. The account flagged is not one of the readers unless it is an administrator.
- **Booking cancels at OpenStay's time.** Request 57 says now is the machine's time plus `CLOCK_OFFSET_DAYS`; the cancel command read the
  machine's time, and now takes the context's clock, so a cancellation's time, its refund and its flag agree.

## Consequences

- A flag raised from a fact told twice is raised once: the bus's inbox hands a fact to a reaction once, and the watch counts a booking
  or a conversation once.
- The counts are Moderation's copy of the facts: a fact that arrives much later than its time may find the entries it would have
  counted pruned and count for less. Facts are relayed after their commit, in seconds, so this is accepted.
- A new warning sign is a new kind and a new behaviour of the watch, fed by a fact the context that holds it already publishes.
