# 5. Quotes and the tourist tax: where they live, and how a traveller's quote is frozen

## Context

Feature 5 of the pilot (a quote, decided in `conventions/storms/quote.yaml`) adds three things: a host declares the
city's tourist tax on a listing; a signed-in traveller asks what a stay would cost and reads every euro, line by line;
and a quote stays as it was given, for a while. The storm decided four hot spots before any code: a quote is its own
aggregate in Booking, not a part of a booking; the tax is a term of the listing in Listings; the validity comes from
`QUOTE_TTL_SECONDS`; and Booking asks Accounts whether the caller is a traveller through a port it owns.

ADR 1 already placed quotes in Booking and the terms in Listings, and ADR 3 and ADR 4 already carry the Listings → Booking
link through `ListingTerms`. The one relationship the storm needed that the map did not carry is Accounts → Booking,
declared `planned` in `conventions/domain.yaml` since ADR 1. No context is added.

## Decision

- **Quote is Booking's aggregate, not a booking.** `Quote.create()` gives a quote if the terms allow it, generates its Id,
  and records `StayQuoted`. It is never changed afterwards: the repository only adds one, and a quote read back is the
  quote as it was given. A quote that is never booked is not a booking that never happened, so nothing in a booking is
  reached from a quote, and a booking will copy the lines it keeps.
- **The lines are fixed in shape.** Always four: the nights at the nightly price (`host`), the cleaning fee (`host`), the
  tourist tax, guests × nights × the tax (`external`), and the platform's share, which is always one line of zero
  (`platform`). The total is their sum. A tourist tax of zero still shows its line, at zero, so the shape never changes
  with the listing.
- **The tourist tax is a term of the listing, in Listings.** `TouristTax` is a value object: a whole number of cents per
  guest and per night, zero or more, and zero until declared. `DeclareTouristTax` (`PUT /listings/{id}/tourist-tax`) is a
  host's command, refused for an archived listing as the other terms are, and it records `TouristTaxDeclared`. The listing
  gains `touristTax` in its response.
- **Booking reads the tax through `ListingTerms`**, which gains one field (`touristTax`). The port's contract is the same
  port, with one more field; the adapter translates it as it translates the rest.
- **Who may ask, and what is refused.** The caller must be a traveller (`NotATraveller`, 403). The listing must be one the
  caller sees: a traveller does not see an unpublished listing, so it is not found (404), as ADR 4 decided for the
  calendar. The host of a listing does not quote it (`QuoteOwnListing`, 403). The rest is the aggregate's, with the rule's
  name, answered 422: a listing not published, guests that are not a whole number of one or more, more guests than the
  listing takes, a check-in before today, a stay shorter or longer than the listing's limits, and a night of the stay
  that is blocked or taken (the calendar's nights, read in one query).
- **Who knows the time.** `Quote.create()` takes the moment it is given as a parameter with a default (`new Date()`), and
  the stay's "today" is that moment's day. The validity runs from that moment for `QUOTE_TTL_SECONDS` seconds.
- **`QUOTE_TTL_SECONDS` is read at the composition root.** `quoteTtlSeconds()` in `Bootstrap/Fastify/quoteTtl.ts` reads it;
  the Booking wiring gives the value to `QuoteStayCommandHandler`. It defaults to 1800. A value that is not a whole number
  of seconds, at least 1, stops the application at start: a misconfigured validity is a programming error, not a refusal.
- **Travellers are Accounts' fact, asked through a port Booking owns.** `ITravellers` (Booking's Application) is answered by
  `AccountsTravellers` (Booking's Infrastructure), over Accounts' read model `IAccountRoles`, translating the traveller role.
  The file that imports Accounts is the only one, so the link Accounts → Booking is carried by one adapter. The relationship
  is no longer `planned` in the context map, since the code carries it.
- **Only the traveller reads a quote.** `GET /quotes/{id}` answers the quote to the traveller it was given to, and 404 to
  anyone else, and 401 without a signed-in caller. The traveller is kept in the read model to decide this and is not
  shown in the answer.

## Consequences

- **No context is added.** The context map changes in one place: the Accounts → Booking relationship is declared as carried.
- **The public API** gains `PUT /listings/{id}/tourist-tax`, `POST /quotes` (201 with `{ id }`), `GET /quotes/{id}`, and
  `touristTax` on a listing.
- **Persistence.** The listings table gains a `tourist_tax` column with a default of 0; a `quotes` table is created. The
  schema is `CREATE TABLE IF NOT EXISTS`, so a database made before this feature must be recreated: there is no migration
  step in the pilot yet, as ADR 4 said. A quote's lines are kept as JSON in one column, read back whole, since a quote is
  never looked into line by line.
- **Error statuses**: a refused quote's rule answers 422 with its name in the message, a host quoting its own listing or a
  non-traveller answers 403, a listing a traveller does not see answers 404.
- **A quote's validity is not enforced on reading.** A quote read after `validUntil` is still answered as it was given,
  with its `validUntil` shown. Only booking a quote will refuse one that has stopped being valid, when bookings arrive.

## When to revisit

When bookings arrive: a booking takes a quote's lines and refuses one that has stopped being valid, and then the quote and
the booking are linked by an id and not by copies of terms. When prices change with the seasons or discounts arrive,
Pricing may become a context of its own (ADR 1). When the tourist tax varies by city, it moves into a table of the city's
rules, not a term of each listing, and a storm decides it.
