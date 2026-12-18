# 176. A journey by public transport is timed by the timetables

Date: 2026-12-18. **Accepted**, by the maintainer, who asked for the train once ADR 175 had timed the roads alone. Its provider,
Navitia, is **superseded** by [ADR 177](0177-akoste-times-a-journey-by-train-from-the-sncf-timetable.md): Akoste works the journeys out
from the SNCF's timetable itself.

## Context

ADR 175 kept the listings a journey reaches in time, timed by openrouteservice: the roads, paths and tracks. A traveller without a
car thinks "an hour by train from Paris", and openrouteservice has no timetable. A journey by train depends on the hour it leaves,
and on the stops at both ends, which a road time knows nothing of.

## Decision

- **A fourth mode, `transit`**: the trains and coaches of the timetables. The area searched without one given is the box it cannot
  leave at 250 km/h in a straight line.
- **The port carries the journey**: `ITravelTimes.minutesFrom(from, to, { mode, within, departAt })`. A timetable needs the time a
  journey leaves; Booking gives it from the application's one clock: nine in the morning (UTC) of the arrival day when the search has dates, now
  otherwise, and never before now.
- **Navitia answers it** (`NavitiaTravelTimes`, the SNCF's coverage by default: `NAVITIA_URL`, its key `NAVITIA_API_KEY`, a secret
  read from the environment). One request of its isochrones from the point, in bands up to the journey's minutes (ten at most, five
  minutes wide at least), walking to the first stop and from the last; a listing is in the first band whose polygon holds its shown
  point, and is answered that band's upper bound: `travelMinutes` is "at most so many minutes" by public transport, exact on the
  roads. A point Navitia cannot place answers no listing; an error, an unreadable answer or none in 20 seconds is
  `TravelTimesUnavailable`.
- **Each mode is timed by its own service** (`TravelTimesByMode`), wired from the keys the server has: a mode whose service has no key
  is refused (`TravelTimesNotConfigured`, with the mode), the others run.
- **The assistant** passes `travelMode=transit`; **the site** offers "1 h by train" and "2 h by train" among the journeys around a town.

## Consequences

- The SNCF's coverage is France's trains and coaches; a journey that starts abroad, or within a city's own network, is another
  coverage (`NAVITIA_URL`).
- Navitia reads the departure in its coverage's time: a journey leaves at nine UTC, ten or eleven in Paris.
- A band's upper bound may say "45 minutes" of a listing reached in 32: the search never keeps a listing out of time, and may say it
  is a little farther than it is.
