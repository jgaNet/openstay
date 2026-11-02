# 24. A host reads the bookings and occupancy of their listings

## Context

Request 21 (`conventions/storms/host-dashboard.yaml`) asks two reads of a host: the requested and confirmed bookings of
all their listings over a range of nights, and each listing's occupancy over the same range. The storm decided where
the screens are answered (queries in Booking), that the host's listings come through `ListingTerms`, and that the nights
and bookings come from Booking's own stores, in the order the port documents. It did not say how Booking learns that an
account is a host, which order the port keeps, nor which nights count as booked.

No context and no relationship is added. The Listings → Booking link already carries `ListingTerms`, and the
Accounts → Booking link already carries Booking's own answers from Accounts' read model (ADR 6, ADR 10).

## Decision

- **Who is a host is asked of Accounts through a port Booking owns.** `IHosts.isHost` lives in Booking's Application
  layer and is answered by `AccountsHosts` from Accounts' read model, the way `ITravellers` is. Booking does not import
  Listings' `IHosts`: it is Listings' port, for Listings' question.
- **The host's listings come through `ListingTerms`.** `IListingTerms.findByHost` answers every listing the host has, in
  any state, ordered by id, the same for every caller. Listings' own host query answers the most recently created first;
  the adapter keeps the port's order, not Listings'.
- **The bookings come from Booking's store.** `IBookingQueries.findByHostInRange` answers the bookings of the host's
  listings whose stay shares a night with the range: a stay shares a night when it starts before the range ends and
  ends after it starts (check-in before `to`, check-out after `from`). It is ordered by check-in date, then listing id,
  then booking id. The handler keeps the `requested` and `confirmed` ones; a request past its time reads as `expired`
  and is left out.
- **The occupancy comes from the calendar.** `ListingCalendar.occupancy(nights)` counts the nights of the range that
  are not blocked by the host, and those of them a confirmed booking takes, which is a night taken with no hold. A
  request's nights and a traveller's hold's nights take nights but are not booked. A listing with no calendar has every
  night free and none booked. The occupancy is the booked nights as a whole percentage of the free ones, rounded down,
  0 when there are none free.
- **Refusals.** Not signed in is a 401 at the controller, as the other reads are. A range that makes no sense is a 400
  that names the rule (`NightRange`). An account that is not a host is refused with `NotAHost` as a 403.

## Consequences

- The occupancy reads each listing's calendar, one read per listing the host has. That is fine for a host with a few
  places; a set-based read is the change to make if the lists grow.
- The Accounts → Booking relationship now carries the host question as well as the traveller and contact ones. The
  domain map says so; no new link is declared and none is drawn.
- A host with no listing has no occupancy rows, and any booking a host has is found through its listings only.
