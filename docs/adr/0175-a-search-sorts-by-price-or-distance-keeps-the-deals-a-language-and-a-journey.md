# 175. A search sorts by price or distance, and keeps the deals, a language and a journey

Date: 2026-12-18. **Accepted**, by the maintainer: the rest of the searches proposed after ADR 174, saved searches aside (declined
twice). For the travel time, openrouteservice was chosen over a straight-line estimate.

## Context

A traveller compares what a stay costs, not a night; looks for a deal; wants a host they can talk to; and thinks of a place as
"an hour's drive from Lyon" rather than as a box of the map. A search answered the nightly price, the listing's language and its
point, and ordered by none but the rating.

## Decision

- **Two orders of `GET /listings`** (ADR 64: an order never changes what is found):
  - `sort=price`: the lowest first. With dates, the whole stay's price as a quote would state it at this moment (Pricing's lines
    through `IStayPrices`, the discounts among them, the cleaning fee, the tourist tax; a listing hosted for free is 0); without, the
    nightly price. Prices in several currencies are compared in euros at Pricing's rates; a listing with no comparable price is last.
  - `sort=distance`: the nearest first, from the centre of the area searched; with a journey, the quickest to reach. A search by
    city alone has no point to measure from and is refused (`DistanceNeedsAnArea`).
- **`deals=true`**: only the listings whose stay has a discount (a line below zero: weekly, monthly or last-minute). A deal is on a
  stay, so it needs dates (`DealsNeedDates`).
- **`writtenIn`**: a language's ISO 639-1 code; only the listings written in it, their own text or a translation their host gave.
  Listings is asked in that language (ADR 85) and the listings it does not answer in it are left out (`InvalidWrittenIn` otherwise).
- **A journey**: `travelFrom` (`latitude,longitude`), `travelMinutes` (1 to 240) and `travelMode` (`driving`, the default,
  `cycling` or `walking`). Without an area, the area searched is the box the journey cannot leave at the mode's top straight-line
  speed (110, 25, 6 km/h). The minutes are an outside system's answer, behind Booking's port `ITravelTimes`, named for what it
  decides (DOMAIN-NON-DETERMINISM): the placed listings of the box are timed, those reached within the minutes are kept, each with
  its `travelMinutes`; the others, and the listings with no point, are left out. Partial or out-of-range journeys are refused by
  their own rules (`TravelPartial`, `InvalidTravelFrom`, `InvalidTravelMinutes`, `UnknownTravelMode`).
- **openrouteservice answers the port** (`OpenRouteServiceTravelTimes`, its matrix, fifty points to a request), with the key
  `OPENROUTESERVICE_API_KEY` names; the key is a secret, read from the environment and never stored or answered. Without it, a
  search by journey is refused (`TravelTimesNotConfigured`), and an answer it cannot read, or none in 10 seconds, too
  (`TravelTimesUnavailable`): a refusal, 400, never a 5xx; every other search runs.
- **There is no train here**: openrouteservice times roads, paths and tracks. A journey by public transport is another adapter of
  the same port and a mode of its own, `transit`, timed by Navitia ([ADR 176](0176-a-journey-by-public-transport-is-timed-by-the-timetables.md)).
- **The assistant** passes them through `search_accommodations` and `search_places` (and the deals and the language through
  `search_flexible_dates` and `plan_road_trip`); its guide says how. **The site** offers the nearest first (sent when a radius or the
  map gives a centre), a "deals" chip, a select of the listing's language, and the journeys beside the radii around a town (30 min
  or 1 h by car, 30 min by bike, 15 min on foot), each card saying how many minutes away it is; a hotel's rooms are left out of all
  of these, as of the other filters only homes answer.

## Consequences

- A search priced for its stay asks Pricing once for each listing found: it is slower than one without dates, and only made when
  the deals or the price order need it.
- A journey's answer is as good as openrouteservice's roads; the minutes are a journey's, not the traffic of the day.
- A server deployed without the key answers every search but a journey, and the site says why.
