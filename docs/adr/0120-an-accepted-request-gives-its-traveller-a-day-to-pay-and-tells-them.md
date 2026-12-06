# 120. An accepted request gives its traveller a day to pay, and tells them

## Context

ADR 34 gave a confirmed booking `PAYMENT_TTL_SECONDS` (one hour by default) to be paid before it lapses, counted from the moment
it is confirmed. An instant booking is confirmed while its traveller is on the site, paying; a request is confirmed when its host
accepts it, hours later, while its traveller is elsewhere, and nothing told them: no notice was owed to a traveller on an
acceptance. On 6 December 2026 a demo request accepted by its host lapsed an hour later, unpaid, its traveller never having
learned it was accepted. The owner decided the same day: a day to pay after an acceptance, and an email to the traveller; then
that a request declined or expired is told to its traveller too.

## Decision

- **An accepted request owes its payment within `ACCEPTED_PAYMENT_TTL_SECONDS`**, 86400 (24 hours) by default, counted from its
  acceptance; an instant booking keeps `PAYMENT_TTL_SECONDS`. The wiring passes each to the handler that confirms a booking:
  `BookStay` the first, `AcceptBookingRequest` the second. The aggregate is unchanged: `accept()` already takes the time to pay as
  a parameter, and the lapse sweep of ADR 34 lapses the booking at its `dueBy` as before.
- **Its traveller is owed a notice, `booking-accepted`**, from Booking's `BookingAccepted` integration event, read by an
  anti-corruption handler of Notifications: one per booking, in the traveller's language, under the rule of ADR 12. It cannot be
  turned off, as a platform cancellation cannot: the booking lapses if it is not read. The email says the request was accepted
  and that the stay must be paid before the time its booking shows, and links that booking (`bookings/#<id>`), where it is paid;
  it carries no amount and no time of its own.
- **A request declined by its host, or expired undecided, owes its traveller a notice too**: `booking-declined` and
  `booking-expired`, one per booking, not switchable either. Booking publishes the two facts it recorded in its published
  language, `BookingDeclined` and `BookingRequestExpired` (the booking, its listing, its traveller); its domain events carry the
  traveller for that. The email says nothing was paid, the nights are no longer held, and links the search.

## Consequences

- A request leaves its traveller a day, whatever hour the host answers at; a host who accepts late on the eve of the check-in
  still has a stay the traveller may pay until the next day, as ADR 34's sweep allows.
- The relationship Booking → Notifications carries `BookingAccepted`, `BookingDeclined` and `BookingRequestExpired` beside the facts it already carried; the map is unchanged.
