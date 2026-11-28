# 6. Booking gives a quote from the listing's terms as they are then, and asks Accounts whether the caller is a traveller; the tourist tax is a term of the listing

## Context

Feature 5 (a quote) is stormed in `conventions/storms/quote.yaml`. Before booking, a traveller asks what a stay will cost,
and gets every euro named, line by line, with the platform's share at zero. A quote is valid for `QUOTE_TTL_SECONDS`
(1800 when not set), and a quote already given does not change when the host changes the price, the fee, the tax or the
policy afterwards. Only the traveller who asked reads it.

The storm decided four things: a quote is Booking's own aggregate and not part of a booking; the city's tourist tax is
declared in Listings, as a term of the listing; the time is a parameter, and the composition root gives the validity to
the handler; and Booking asks Accounts whether the caller is a traveller, through a port it owns (Travellers). The map
already declared Accounts → Booking as `planned` (decided before its code), and the Listings → Booking link already
carries `ListingTerms` (ADR 4). This ADR records how the planned link is carried, and why the rest is shaped as it is.

## Decision

- **A quote is `Quote`, an aggregate of Booking** (`Domain/Quote`). `Quote.create` takes the listing's terms as plain
  values (`QuotedListing`, which Booking reads through `ListingTerms`), the stay (`QuoteStay`), the traveller, and whether
  every night of the stay is free. It refuses, as one class per rule: a listing that is not published, a host quoting
  their own listing, more guests than the listing takes, a check-in before today, a stay shorter or longer than the
  listing's limits, and a night that cannot be booked. It records `StayQuoted`.
- **The lines are frozen, not referenced.** A quote holds its lines as they were given: the nights and the cleaning fee
  for the host; the tourist tax for the city (`external`), guests times nights times the tax; and the platform's share
  (`platform`), zero. Its total is the sum of the lines, and it holds its cancellation policy and `validUntil`. It is
  saved once, when it is given: a second save is a conflict, not an update, so a quote never changes.
- **A quote is not a booking.** It is a record of what a stay would cost; a quote never booked is a quote, and nothing
  is held. Night holds stay the calendar's, and a quote checks the nights against the calendar as it stands.
- **Time is a parameter with a default.** `Quote.create` takes `at` (default: now), and `validUntil` is `at` plus the
  validity. The composition root reads `QUOTE_TTL_SECONDS` (default 1800), and `bookingWiring` refuses a value that is not
  a whole number of seconds, 1 or more, at start-up. The handler is given the validity; it does not read the environment.
- **Booking asks Accounts whether the caller is a traveller through `ITravellers`,** a port Booking owns, answered by
  `AccountsTravellers` over Accounts' read model (`IAccountQueries`), as ADR 3 does for hosts. The adapter's file is what
  makes the link: the map's `Accounts → Booking` relationship is no longer `planned`, and its `why` names what it carries
  now. Showing each party the other's email is Accounts' fact too, and stays planned as the booking's own port (ContactDetails).
- **The tourist tax is a term of the listing.** `Listing` holds a `TouristTax` (whole cents per guest and per night, 0 or
  more; 0 until declared). `DeclareTouristTax` (`PUT /listings/{id}/tourist-tax`) is the host's command, and it records
  `TouristTaxDeclared`. The `listings` table gains `tourist_tax`, migrated once with `ALTER TABLE` guarded by
  `PRAGMA table_info`, as the stay limits were. `ListingTerms` and `ListingView` gain `touristTax`, which
  `GET /listings/{id}` shows; the quote reads it when it is given and keeps it.
- **Reading a quote is a query.** `GetQuote` asks `IQuoteQueries` for a read model, and answers only the traveller who
  asked; any other caller gets the same 404 as an id that is not there. The HTTP answer leaves out the traveller.
- **HTTP follows the convention of commands.** `POST /quotes` answers `202 { operationId }`, and the quote's id is the
  operation's result, read at `GET /v1/operations/{operationId}`. `GET /quotes/{id}` answers `200` with the lines.

## Consequences

- Booking now keeps quotes in one table, `quotes`, with the lines as JSON. A quote is written once and read by its id.
- A later booking takes a quote's lines and policy from the stored quote, not from the listing, so a booking is priced as
  the traveller was quoted. The booking must also refuse an expired quote (`validUntil` is stored for it); reading a
  quote does not refuse it, so a viewer can see when it stopped being valid.
- The check that the nights are free is the calendar's, as it stands at the quote. The race between a quote and a later
  booking is the booking's to close, when holds arrive, on the same calendar aggregate (ADR 5).
- `ListingTerms` gained `touristTax`, and `ListingView` too: a change to either is a change to what Booking reads, and is
  stated in the port's file.
- The map's `Accounts → Booking` entry is carried now, and the `planned` flag is gone; the entry's `why` is narrower, and
  ContactDetails is named as the part that is still to come.

## When to revisit

When bookings arrive: a booking takes a quote by id, refuses one that has expired, and holds its nights on the calendar.
When quotes accumulate and need expiring, a clean-up that removes expired quotes moves to the write side, not the read.
When the validity should differ by listing, the TTL moves from the composition root into the listing's terms.
