# Architecture decision records

Short notes on the choices a newcomer is most likely to question. Each one says what was decided,
why, what it costs, and when to revisit it.

| # | Decision |
|---|---|
| [1](0001-four-contexts-for-the-pilot.md) | Four contexts for the pilot, and how they relate |
| [2](0002-one-sqlite-file-and-its-unit-of-work.md) | One SQLite file, and a unit of work that stores at commit |
| [3](0003-listings-asks-accounts-who-is-a-host.md) | Listings asks Accounts who is a host, through a port it owns |
| [4](0004-booking-asks-listings-for-terms.md) | Booking answers a search, asking Listings for terms through a port it owns |
| [5](0005-a-quote-is-its-own-aggregate.md) | A quote is Booking's own aggregate; Booking asks Accounts who is a traveller |
| [6](0006-a-booking-takes-its-nights-from-the-calendar.md) | A booking is its own aggregate; the calendar takes its nights in the same transaction |
| [7](0007-a-request-holds-its-nights-until-it-is-decided-or-expires.md) | A request holds its nights until it is decided or expires; a sweep writes the expiry down |
| [8](0008-a-bookings-history-and-its-parties-contact.md) | A booking's history is a read model written with its state; Booking asks Accounts for a party's email |
| [9](0009-notifications-owes-the-host-a-notice-until-it-is-accepted.md) | Notifications owes the host a notice until the service accepts it; the relay acknowledges a fact once its reactions have ended |

The decisions behind the building blocks themselves are recorded in the reference:
https://github.com/jgaNet/clean-ddd/tree/main/docs/adr — copy the shape of one, number it, and link
it from this table and from wherever the rule is stated.
