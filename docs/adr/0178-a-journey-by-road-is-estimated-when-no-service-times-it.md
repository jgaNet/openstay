# 178. A journey by road is estimated when no service times it

Date: 2026-12-18. **Accepted**, by the maintainer: Akoste should not depend on a paid service to search by car, by bike or on
foot; an estimate with advice on the surroundings is enough to choose, and Google Maps gives the minute.

## Context

[ADR 175](0175-a-search-sorts-by-price-or-distance-keeps-the-deals-a-language-and-a-journey.md) times a journey by road with openrouteservice, and refuses it
(`TravelTimesNotConfigured`) on a server with no key. Its free plan's commercial terms are unclear, and a routing server of our
own (Valhalla, OSRM) needs a machine of its own. A search within an hour's drive does not need the minute: it needs the right
listings, and an honest word on what may make the way longer.

## Decision

- **With no road service, Booking estimates the road** (`estimateJourney`, in its domain): the straight line made 30 % longer, at
  65 km/h by car (plus five minutes to set off and park), 15 km/h by bike, 4.5 km/h on foot. The settings the host declared
  lengthen it: mountains (a ski resort, a chalet, a mountain view: 60 % longer and a third slower), a coast, a lake or a river
  (45 % longer, a bay to go around), a town by car (40 % slower). The longest detour and the slowest pace apply.
- **A journey by train is never estimated**: without a timetable ([ADR 177](0177-akoste-times-a-journey-by-train-from-the-sncf-timetable.md))
  it is still refused.
- **Each listing found by journey answers `travelEstimated`, `travelAdvice` and `travelDirections`.** The advice is what to check
  on the way, from the surroundings, whoever timed it: `Mountains` (winding roads, snow in winter), `Island` (a bridge or a
  ferry), `Water` (a bay, a lake or a river), `City` (traffic and parking, by car only). The directions are a Google Maps link by
  the same mode, for the exact time; nothing is asked of Google until the traveller opens it.
- **The link never leads to the door of a home whose host keeps its exact place** to the travellers who booked (a point moved by
  up to `withinMetres`, ADR 115): its destination is rounded to a hundredth of a degree, about a kilometre. An exact point (a
  hotel's unit) is linked as it is.
- The site says "about N min" for an estimate, shows the advice and the link under the card, and links nothing but Google Maps;
  the assistant says "about" and offers the link.

## Consequences

- A search by road works on every server; openrouteservice, when its key is given, still times it to the minute.
- An estimate may keep a listing a little too far, or leave out one just in reach: the minutes say "about", and the link checks.
