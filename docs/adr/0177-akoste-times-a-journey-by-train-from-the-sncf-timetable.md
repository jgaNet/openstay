# 177. Akoste times a journey by train from the SNCF's timetable

Date: 2026-12-18. **Accepted**, by the maintainer: Navitia has no free offer any more, Transitous forbids commercial use, and a
routing server of our own (MOTIS) would need a machine of its own; Akoste works the journeys out itself. Supersedes the provider of
[ADR 176](0176-a-journey-by-public-transport-is-timed-by-the-timetables.md); the mode, the port and the departure time stay.

## Context

ADR 176 timed a journey by public transport with Navitia. Its free offer is gone (about 5,000 € a year to start). The public
instance of MOTIS, Transitous, is for open-source projects that are not commercial. Hosting MOTIS ourselves means 8 to 16 GB of
memory for France. The SNCF publishes the timetable of its TGV, Intercités and TER trains and coaches as a GTFS feed, every day,
under the ODbL: a few MB zipped, 400,000 calls at 3,400 stations — small enough to hold in the API's memory.

## Decision

- **`TimetableTravelTimes`, Booking's adapter of `ITravelTimes` for `transit`**, reads the feed at `TRANSIT_TIMETABLE_URL` (the
  SNCF's in production, in `config.env`; not a secret) at the first such journey, and again once a week by the application's one
  clock; a load that fails keeps the last timetable, and with none the journey is `TravelTimesUnavailable`. Without the address,
  a journey by public transport is refused (`TravelTimesNotConfigured`). Navitia's adapter is removed.
- **The journey is worked out by a connection scan**: the day's connections (a train from one station to the next) in order of
  departure, from the journey's departure on and within its minutes; the trains of the day before that run past midnight are read in
  the same order. A train is taken when it is already boarded, or its station was reached in time to change: five minutes in the
  same station, or the time to cross to a station within 8 km (on foot up to 1.5 km, fifteen minutes and three a kilometre beyond:
  the city's own transport, which the feed does not hold).
- **The way to and from the stations is estimated** from the straight line, to the stations within 25 km: on foot up to 1.5 km, at
  4.5 km/h on a path 30 % longer; farther, by car or taxi, ten minutes and 45 km/h on such a road. A listing within 1.5 km of the
  start is walked to. The minutes include the wait for the first train: "leaving at nine, there at…".
- **The source is said**: the site writes under a journey by train that it is worked out from the SNCF's timetable, under the ODbL,
  and that the way to the stations is estimated.

## Consequences

- No outside service is asked at search time: a journey by train costs a few milliseconds once the timetable is loaded (about a
  second and some 150 MB, once a week).
- A city's buses, trams and metros are not in the feed: a journey across a city is an estimate, and a listing far from any station
  is reached by car from one.
- The SNCF's feed covers France; a journey abroad, or the network of another operator, is another feed at the same address.
