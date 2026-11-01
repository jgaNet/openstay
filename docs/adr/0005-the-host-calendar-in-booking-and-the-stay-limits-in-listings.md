# 5. The host's calendar lives in Booking, one per listing; the stay limits are a term of the listing, read through ListingTerms

## Context

Feature 4 (`conventions/storms/host-calendar.yaml`) lets a host block and free the nights of a listing, and set the
shortest and the longest stay it takes; anyone who can see a listing reads its calendar; a search keeps to both. The
storm decided where each part lives before the code: the blocked nights in Booking, in one `ListingCalendar` per listing,
beside the nights that requests and bookings will take; the stay limits in Listings, as a term of the listing its page
shows. Booking learns the host and the limits through `ListingTerms`, the port ADR 4 declared as `planned` and then
carried for search. ADR 4 left `NothingBlocked` in place of the calendar and said the calendar would replace it.

The architecture needed no new context and no new relationship: Booking and Listings already exist, and the link
Listings → Booking already carries `ListingTerms`. What changes is what that port answers.

## Decision

- **The calendar is Booking's aggregate, `ListingCalendar`, one per listing.** It holds the nights its host blocked, as
  days written `YYYY-MM-DD`. `block` and `unblock` take the range (at least one night, at most 365, each a real day) and
  the host, and refuse anyone but the host. A night already blocked, or one freed that is not blocked, changes nothing and
  records nothing: the event is recorded only when a night changed. Its identity is generated when it is first made, at a
  listing's first change; the calendar of a listing that has none is free, every night.
- **Listings answers Booking's terms for any listing, whatever its state.** `ITermsOfListings` (in Listings' Domain) gives
  the host, the status and the stay limits of a listing, drafts included, so that a host can keep a calendar before
  publishing. `IListingTerms` in Booking gains `findListing` and keeps `findPublished` for the search; the adapter
  translates both.
- **The stay limits are a term of the listing, set by its host.** `Listing` carries them (1 and 365 until set); `SetStayLimits`
  is refused with `InvalidMinNights`, `InvalidMaxNights` or `MinNightsAboveMax` for a value the domain does not allow, and
  a listing's read shows them. A database made before the limits gets the defaults by a guarded migration.
- **Anyone who can see a listing reads its calendar.** `GetCalendar` answers one entry per night, in date order, and
  uses the same visibility as Listings: a published listing for all, any other for its host, and not found for the rest.
  It refuses a range the domain does not allow with a 400.
- **A search keeps to the calendar and the limits.** `SearchListingsQueryHandler` drops a listing whose stay is shorter or
  longer than its limits, and asks `ICalendars` (now `SqliteCalendars`, which replaces `NothingBlocked`) whether every night of
  the stay is free. A search without dates asks neither the calendar nor the limits, which need a stay to measure.
- **The host's rule is the host's, from the terms.** Booking does not know accounts: it learns the host of a listing through
  `ListingTerms`, and the calendar's aggregate takes the host as an input and decides, as Listings does for its own listings.

## Consequences

- The relationship Listings → Booking is still carried by `ListingTerms`; its `why` now names the calendar as well as the
  search (`conventions/domain.yaml`). No relationship is added and none is `planned`.
- `SqliteCalendars` implements three of Booking's ports (its calendar, its nights, and the search's test of nights); its
  two tables are `listing_calendars` and `blocked_nights`.
- `FoundListing` carries the stay limits for the search to keep listings by; the search's answer declares only the
  fields it always showed, so its shape does not change.
- A listing's read gains `minNights` and `maxNights` (the API says so); other reads of listings are unchanged in their
  other fields.
- Requests and bookings do not exist yet. Blocking a night a booking holds is refused when they do; until then nothing
  holds a night but the host's block.

## When to revisit

When requests and bookings arrive: a night a booking or a request holds refuses a block, and the calendar answers
`available` from both, not the block alone (the aggregate is the place for that rule). When a quote freezes the terms
through `ListingTerms` (ADR 4). When a listing's calendar must be read for many listings at once, which will change the
query, not the port.
