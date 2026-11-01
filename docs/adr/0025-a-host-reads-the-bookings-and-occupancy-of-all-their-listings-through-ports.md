# 25. A host reads the bookings and the occupancy of all their listings, through ports Booking owns

## Context

Feature 21 (`conventions/storms/host-dashboard.yaml`) lets a host with several places see one view of them: the bookings of all their
listings over a range of nights, and each listing's occupancy over the same range. The storm decided the hot spot that matters here:
the queries live in Booking, the host's listings come through `ListingTerms`, and the nights and bookings come from Booking's own
stores. Its order is the port's, written in the port's documentation.

No new context and no new relationship are needed. Listings already carries `ListingTerms` to Booking (ADR 4), and Accounts already
carries the traveller and contact ports to Booking (ADR 6, ADR 10). A host check is one more fact Booking asks of Accounts, through
the same mechanism and the same adapter over the roles.

## Decision

- **The host's listings come through `ListingTerms`.** `IListingTerms` gains `findOfHost(hostId)`: the terms of every listing the host
  has, whatever its state, in id order, with no night prices. The adapter, `ListingsAsTerms`, answers it from Listings' terms port
  (`ITermsOfListings.findOfHost`), which Listings answers from its own table. Booking never reads Listings' tables.
- **A host check is Booking's own port.** `IHosts` (`isHost(accountId)`) is owned by Booking and answered by `AccountsHosts` from
  Accounts' roles, as `ITravellers` is. An account that is not a host is refused with `NotAHost`, once, before any listing is read.
- **Bookings across listings.** `IBookingQueries.findByListingsBetween(listingIds, from, to)` returns the bookings of those listings
  whose stay shares a night with the range (the stay's check-in is before the range's end and its check-out after the range's start),
  stored as requested or confirmed. The port states the order: check-in date, then listing id, then booking id. The handler answers each
  as it shows now (`bookingShownAt`) and keeps only those still requested or confirmed, so a request whose time is up reads as expired
  and is left out, whether or not the sweep has run.
- **Occupancy from the calendar's own counts.** `ICalendarQueries.nightCountsBetween(listingId, from, to)` counts, over the range, the
  nights the host blocked and the nights confirmed bookings take. A confirmed booking is a taken night with no hold end (ADR 7, ADR 8);
  a request's hold and a traveller's hold are not confirmed and are not counted. The nights a listing could be booked are the nights of
  the range less the blocked ones (a blocked night is never taken, so the two counts do not overlap); the occupancy is the booked nights
  as a whole percentage of those, rounded down, and 0 when there are none. Listings are answered in id order, whatever their state.
- **The refusal is a failed result, never a throw.** A non-host is refused with `NotAHost`; a range the calendar cannot take is refused
  with the range's own exceptions (ADR 5), as the calendar's own query refuses it.

## Consequences

- The Booking context answers two more queries and asks Accounts one more question through an existing link. The context map's
  description of the Accounts link names the new port, and the storm's link contract (`ListingTerms`) is unchanged.
- Listings gains one read on its terms port, `findOfHost`, which no other code uses yet; a host's listings are read in one query.
- The occupancy counts are read from the calendar's rows, so a night's answer is the calendar's answer and no second rule for it exists.
- The number of listings a host has is not bounded here: each listing costs one count query on the calendar. A host with very many
  listings should see the count move to one grouped query, as the search does for many listings (ADR 4).

## When to revisit

When a host's occupancy must count holds as well as bookings, the count of held nights becomes a second column, decided with the
product's owner first. When a host's listings grow large enough that one count query per listing is slow, the occupancy becomes one
grouped query over the calendars, with the same counts.
