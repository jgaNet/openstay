# 6. A quote lives in Booking, the tourist tax is a term of the listing, and Booking asks Accounts who is a traveller through a port

## Context

Feature 5 (`conventions/storms/quote.yaml`) lets a signed-in traveller ask what a stay will cost before booking. The
quote names every euro line by line (the nights and the cleaning fee for the host, the city's tourist tax as an external
fee, the platform's share at zero), is refused under the listing's and the calendar's rules, is valid for
`QUOTE_TTL_SECONDS`, never changes once given, and is read only by the traveller who asked for it.

The storm decided four things before the code: a quote is its own aggregate in Booking, not part of a booking; the tourist
tax is declared in Listings and read by Booking through `ListingTerms`; the validity is the composition root's, given to
the handler; and Booking learns that the caller is a traveller through a port it owns. The relationship Accounts → Booking
was already declared in `conventions/domain.yaml`, as `planned`, for this feature.

No context is added. The relationship Accounts → Booking is carried now, so the `planned` mark is removed; the
relationship Listings → Booking is carried already and gains a second reason (the quote's terms).

## Decision

- **A quote is Booking's aggregate, `Quote`, created with the listing's terms and its lines, and never changed.** It is
  given by `Quote.create`, which refuses in the order the rules are stated: not a traveller, the host of the listing, a
  listing not published, guests that are not a whole number from 1, more guests than the listing takes, a check-in before
  the day of the request, a stay shorter or longer than the listing's limits, a night the calendar cannot give. Its
  identity is generated there and the event `StayQuoted` is recorded there. A quote is written once (`IQuotes`), and only
  its traveller reads it (`GetQuote`, through `IQuoteQueries`); anyone else is told it is not found.
- **The lines are the quote's own, and the total is their sum.** `Nights` (nights times the nightly price) and
  `Cleaning fee` are for the host; `Tourist tax` is guests times nights times the tax, for `external`; `Platform share` is
  for `platform` and is always 0. Each line is kept as it was given, in the quote's row, so a later change to the listing
  does not reach it.
- **The tourist tax is a term of the listing, declared by its host.** `Listing` carries `touristTax` in cents per guest and
  per night, 0 until declared; `DeclareTouristTax` is refused with `InvalidTouristTax` for a value that is not a whole number
  of cents from 0. A listing's read shows it, and `ITermsOfListings` answers it, with the prices, fees, policy and capacity a
  quote needs, through the same port Booking already owns (`ListingTerms`, ADR 4 and ADR 5).
- **Validity is the composition root's.** `createApplication` reads `QUOTE_TTL_SECONDS` (1800 when unset), refuses a value
  that is not a whole number of seconds from 1 at start, and builds the Booking module with it (`createBookingModule`). The
  quote stores when it stops being valid; the time at which it is given is a parameter with a default.
- **Booking asks Accounts whether the caller is a traveller through `ITravellers`,** a port Booking owns, answered by
  `AccountsTravellers` over Accounts' read port `IAccountRoles`, as Listings asks for hosts (ADR 3). The relationship is
  declared with the reason in `conventions/domain.yaml`.

## Consequences

- `POST /v1/quotes` answers `202 { operationId }`, and the quote's id is the operation's result, as every command's
  created id is (ADR 3). `GET /v1/quotes/:id` answers 200 with the shape the API table gives, 401 for a caller who is not
  signed in and 404 for a quote that is not the caller's.
- `GET /v1/listings/:id` and the listing list gain `touristTax`. A database made before the tax gets 0 for every listing by a
  guarded migration (`tourist_tax`).
- `createBookingModule` replaces the module constant `localBookingModule`: the Booking module is now built by the
  composition root, the one place that reads deployment settings. Nothing else imported the constant.
- The quote's rules are the aggregate's, and the handler only gathers facts: the listing's terms, whether the calendar can
  give the nights, and whether the caller is a traveller. Those are plain values the aggregate validates and may refuse
  (DOMAIN-NON-DETERMINISM).
- A booking, and the request that holds nights for one, do not exist yet. A quote does not hold nights: it answers whether
  they can be given at the time it is asked, and a booking will decide afresh.

## When to revisit

When bookings arrive: a quote is taken into a booking that keeps its lines and policy (the quote is the booking's source,
not its copy), and a night a booking holds refuses a quote for it. When the terms of a listing must be read for many
listings at once, which changes the port, not the aggregate. When a second currency or a second tax arrives: the lines
then name what each one is, and the total is still their sum.
