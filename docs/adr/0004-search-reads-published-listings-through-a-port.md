# 4. Search asks Listings for the published listings through a port Booking owns, and keeps the order Listings answers

## Context

Feature 3 (`conventions/storms/search.yaml`) lets anyone find the published listings of a city that take the guests
and can give every night of a stay, in an order stated once. ADR 1 placed search in Booking, since only Booking knows
which nights a listing can give, and declared the relationship Listings → Booking as `planned`: an owned port
(`ListingTerms`), to be carried by the code before it is marked done. The storm asks where the order is kept and
which context answers a search; the code must also carry the calendar check, and Booking had no code yet.

## Decision

- **Booking owns the port, and Listings answers it through a read port of its own.** `IListingTerms` is a port of
  Booking's Application layer: `findPublished({ city, guests })`. Its adapter, `ListingsAsTerms`, lives in Booking's
  Infrastructure and translates Listings' rows into Booking's words. The rows come from `IPublishedListings`, a read
  port declared in Listings' Domain (as `IAccountRoles` was in ADR 3, since the dependency table lets Infrastructure read
  another context's Domain and not its Application). Listings' wiring exports it as `publishedListings`; Booking's wiring
  imports that export and nothing else.
- **The order is kept by the adapter that answers the port, and no handler sorts.** The SQLite adapter orders by the
  lowest nightly price, then the first publication (`first_published_at`), then the id. `IListingTerms` states that
  order in its documentation; `SearchListingsQueryHandler` keeps what the port answers, filtering only.
- **The city is compared without its case, and capacity is a filter.** The adapter lowers both sides of the city; a
  listing with a capacity of at least the guests is found. A search with no dates asks no calendar.
- **Calendars are a port of Booking's too, and answer every night as free until the calendar exists.** `ICalendars`
  (`canGiveNights(listingId, checkIn, checkOut)`) is what the search keeps listings by. Its only adapter, `NothingBlocked`,
  answers true: no calendar, and so no blocked night or booking, is built yet. The calendar feature replaces it.
- **A search that makes no sense is refused in the domain.** `StaySearch` checks a city, the dates given both or neither,
  real days written `YYYY-MM-DD`, at least one night, and whole guests of 1 or more (the guests default to 1). The query
  string arrives as text, so the transport checks only its shape and the controller reads the guests as a number; a refusal
  answers `400 { message }`.
- **Search is a query, answered at once, at `GET /v1/listings`.** It sits beside Listings' routes under the same prefix,
  in Booking's own route plugin; it takes no command and records no event.

## Consequences

- The relationship Listings → Booking is carried by the code and no longer `planned` in `conventions/domain.yaml`. The
  relationship Accounts → Booking stays planned, as the quote and the booking have not been built.
- `SqliteListings` implements a fourth port. Its table is unchanged.
- While `NothingBlocked` answers, a search keeps every listing of a city that takes the guests. The product's rule that
  a listing which cannot give every night is not found holds once the calendar stores blocks and bookings, and only then
  is it tested against them.

## When to revisit

When the calendar arrives (it replaces `NothingBlocked`, and the search's test of nights becomes real), when the quote
freezes a listing's terms through the same port, or when ordering or city matching must go beyond ASCII case (the adapter
then changes, the port does not).
