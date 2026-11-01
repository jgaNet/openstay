# 4. The calendar and the stay limits: where they live, and how search keeps to them

## Context

Feature 4 of the pilot (the host's calendar, decided in `conventions/storms/host-calendar.yaml`) adds three things:
a host blocks and frees nights, a host sets the shortest and the longest stay, and anyone who sees a listing reads
its calendar. Search must then keep to both: a listing is not found for a stay with a blocked night, nor for a stay
shorter or longer than the listing takes.

ADR 1 already placed the calendar in Booking, in one aggregate per listing, beside the nights that requests and
bookings will take, so that the rule against a night booked twice is one rule. ADR 3 already said that search's
nights check would go in `SearchListingsQueryHandler`, through a port Booking owns, when the calendar landed. The
Listings → Booking link already carries `ListingTerms` (ADR 3), so the context map did not change.

## Decision

- **Blocked nights are Booking's, in `ListingCalendar`, one aggregate per listing.** It holds the set of nights its
  host blocked. `blockNights(range)` and `unblockNights(range)` record `NightsBlocked` and `NightsUnblocked` with
  only the nights that actually changed. A block of a blocked night, or a free of a free one, changes nothing and
  records nothing, and the handler saves nothing. Requests and bookings will add their nights to this aggregate, so
  the refusal "a booked night cannot be blocked" lands there, not yet: no booking exists in this feature.
- **A calendar's creation records nothing.** `ListingCalendar.create()` generates the Id and starts with no night
  blocked. The rule that `create()` records a creation event is kept for the aggregates whose creation is a business
  fact (a listing is drafted; its host is named in the event). A calendar's creation is not one: the nights it blocks
  are the facts. This is a deliberate exception, noted here so a reviewer can refuse it if they disagree.
- **The stay limits are Listings', a term of the listing.** `StayLimits` is a value object on `Listing`: each limit
  is a whole number of nights from 1 to 365, the shortest is not above the longest, and a listing has 1 and 365 until
  its host sets its own. `SetStayLimits` is the command, `PUT /listings/{id}/stay-limits`, and it records
  `StayLimitsSet`. An archived listing changes no more, as with its description.
- **Booking reads a listing's terms through `ListingTerms`, which now carries the host and the stay limits.** Two
  methods on the port: `publishedIn` (search, unchanged) and `visibleTo(listingId, callerId)`. The second answers the
  listing when the caller sees it, and the rule of seeing is asked of Listings' read side (`IListingTermsQueries`,
  adapter `SqliteListingQueries.visibleTerms`, which calls the one `seenBy`), so Booking never copies it. Booking
  decides the host from the terms: `requireHostOf` answers 404 for a listing the caller does not see, and 403 for
  one the caller sees but does not host.
- **Search checks the nights through a port Booking owns.** `IListingCalendarQueries` answers, from the calendar's
  read side, which of a set of listings have a night blocked in a range. `SearchListingsQueryHandler` keeps the
  listings whose stay length is within their limits, then drops those with a blocked night in the stay (the nights
  from check-in up to the night before check-out, as the stay defines them). Without a stay, neither check applies.
  The order the port states is kept: a filter never sorts.
- **Dates are YYYY-MM-DD, handled once.** `Booking/Domain/Day.ts` holds the day arithmetic that search and the calendar
  share. A range (`NightRange`) is refused with its rule's name when it has no night, more than 365, or a day that is
  not real.

## Consequences

- **No context is added and the context map does not change.** Booking, Listings and their one link were declared
  before this feature; the link's contract is the same port, `ListingTerms`, now with the host and the limits.
- **The response of a listing gains `minNights` and `maxNights`**, and the search answer is unchanged.
- **Persistence.** The listings table gains two columns with defaults (1 and 365), and two calendar tables are created
  (`listing_calendars`, `blocked_nights`). The schema is `CREATE TABLE IF NOT EXISTS`, so a database made before this
  feature must be recreated: there is no migration step in the pilot yet.
- **Error statuses.** A calendar command refused by its rule answers 422 with the rule's name, as the listing's
  commands do; a query refused for its range answers 400, as search does; a non-host answers 403; an invisible listing
  answers 404.
- **The nights check costs one query per search**, over the listings that take the guests and the stay's length.
  That is fine at the pilot's size.

## When to revisit

When requests and bookings arrive: the calendar takes their nights, a booked night refuses a block, and the
"changes nothing" rule meets the nights a request holds. When a second context needs the calendar (then a published
integration event or a read model, decided in a storm), or when search grows past what one query over the calendar's
blocked nights serves (then keep a per-listing table of free ranges).
