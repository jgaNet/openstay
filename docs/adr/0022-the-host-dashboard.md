# 22. The host's dashboard: queries in Booking, the host's listings through ListingTerms, who is a host through a Hosts port

## Context

Feature 21 (`conventions/storms/host-dashboard.yaml`) gives a host one view of all their listings: the requested and
confirmed bookings sharing a night with a range, and each listing's occupancy over a range. The storm decided that both
are queries of Booking; the host's listings come through `ListingTerms`, the nights and bookings from Booking's own stores.

## Decision

- `ListingTerms.hostedBy(hostId)` (and Listings' `IListingTermsQueries.hostedBy`) answers the listings a host hosts,
  whatever their state, ordered by id. The order is the port's, written in its documentation; handlers never sort.
- `IBookingQueries.forHostedListings` answers the bookings, ordered by check-in, listing id, booking id; a request past
  its time reads as expired and is left out. `IListingCalendarQueries.occupancyOf` counts, per listing, the nights the
  host has not blocked (available) and the ones among them a confirmed booking takes (booked). Requests and holds take
  none: they are not a stay yet. Occupancy is `floor(100 * booked / available)`, 0 when nothing is available.
- "Not a host" is Accounts' fact. Booking asks through a port it owns, `Hosts`, answered over Accounts' read model, like
  `Travellers`. The relationship Accounts → Booking already exists; no new one is declared. The refusal is `NotAHost`
  (403); a range that makes no sense is refused as the calendar does (400).

## Unclear, decided

"The nights not blocked" is read as the nights the host blocked, so a night a confirmed booking takes is available and
booked; otherwise the booked nights could never be "of" the available ones.
