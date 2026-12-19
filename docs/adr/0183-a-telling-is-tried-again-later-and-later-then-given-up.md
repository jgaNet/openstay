# 183. A booking not told to the channel manager is told again later and later, then given up and its hosts told

Date: 2026-12-18. **Accepted**, by the maintainer, who asked for a growing delay between the attempts and a point where they stop.

## Context

A booking of a connected establishment, its change of dates and its cancellation are told to the channel manager by a reaction to
Booking's fact (ADR 151). When the channel manager does not take it, the reaction fails, the failure is noted (in PostgreSQL since
ADR 182), and the fact stays in the outbox, handed again to that reaction at every relay — after every commit of the application,
and at start. Nothing limited it: a channel manager down for a day was asked again every minute or more often, and a booking it
never took was tried for ever, shown as not told yet, and nobody was told that a room might be sold twice.

## Decision

- **A booking is told again later and later.** The failures of each booking and subject (the reservation, a change, a
  cancellation) are counted, with the first and the last (`channel_telling_failures`, `attempts`, `first_at`). After the first
  failure it is told again one minute later, after the second five minutes later, after the third thirty, then every hour
  (`TellingRetries`). Before its delay is past, the reaction fails without asking the channel manager (`TellingPostponed`) and the
  fact keeps waiting in the outbox; the outbox and the relay are unchanged.
- **Three days after its first failure, it is given up.** The reaction then succeeds without asking: the connection notes the
  booking, or its change or cancellation, as not told, with why (`gaveUp`), its failures are forgotten once that is committed, and
  the outbox entry is done. The host's page of the connection shows it with the other reasons.
- **The organisation's owner and managers are told.** The connection records `TellingGivenUp`; Distribution says it to
  Notifications as the integration event `TellingGivenUp` (the connection, its establishment and organisation, the booking, the
  subject). Notifications asks Accounts, through the port it owns (`IOrganisationManagers`), for the organisation's owner and
  managers, and owes each one notice (`telling-given-up`), once per booking and subject, in their language, by email and in the
  inbox, not switched off by a preference: it asks them to tell the channel manager by hand.
- Times come from Akoste's one clock, given to the reaction.

## Consequences

- A channel manager that is down is asked at most a few dozen times a booking, and an outage of less than three days loses
  nothing: each booking is told within the hour of its return.
- A booking given up is not told again by Akoste, even if the channel manager comes back; telling it is the hosts' to do.
- While a booking waits, its reaction fails at each relay and logs it, as a failure did before.
- A new relationship between two contexts, Distribution to Notifications, declared in the domain map.
