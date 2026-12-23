# 229. A trip's legs are measured or estimated, and say which

Date: 2026-12-23. **Accepted**, by the maintainer, in the order of the MCP trip audit (PR 24, « P1 trajets »).

## Context

`plan_trip` answered each stage's route as a link to a map, and nothing of how far or how long: an assistant guessed the hours
between two stages. Booking times a search's journeys (ADR 175 to 177) in minutes only, behind a port of its own; Trips had none,
though its stages have their points and it computes distances as the crow flies for the places around them (ADR 189).

## Decision

- **A port of Trips, `ITripRoutes`,** measures the legs through points in turn: the way's kilometres and minutes. Its adapter is
  openrouteservice's matrix, with the server's key (`OPENROUTESERVICE_API_KEY`), one request through every point, each point to the
  next read on the diagonal; without the key, `NoTripRoutes` refuses `RoutesNotConfigured`.
- **A query, `GetTravelLegs`** (`GET /travel-legs?points=lat,lng;…&mode=`, tool `get_travel_legs`, anyone may ask), answers each
  leg `{ distanceKm, minutes, mode, source, estimated }`: measured when the service answers for the mode, estimated otherwise from
  the distance as the crow flies, stretched to the way travelled (×1.3 by road or rail, ×1.2 by bike or on foot) and timed at the
  mode's pace (70, 60, 15, 4.5 km/h), rounded up to five minutes, `source: crowFlies`, `estimated: true`. Public transport is always
  estimated: openrouteservice routes no timetable. A leg with a point unknown has no figure. Refused `InvalidLegs`.
- **`plan_trip` gives each stage after the first its `leg`**, for a trip planned or kept, in the mode it is asked (`mode`, driving
  unless said). A leg that cannot be read leaves the stage without one; nothing else changes.

## Consequences

- An assistant says how long a leg takes, and says when it is an estimate.
- With the key, the server makes one request more per plan_trip with two stages or more.
- Storm: [`legs-between-stages`](../../conventions/storms/legs-between-stages.yaml).
