# 191. A trip has one route through all its stages, and one map

Date: 2026-12-19. **Accepted**, by the maintainer: « Pourrais-tu ajouter l'itinéraire total du voyage ? », on the trip's view in
ChatGPT.

## Context

A trip's view and its page open a route to each stage from the stage before, and draw each day with visits on a map with its route
(ADR 187). Nothing showed the trip as a whole: where it goes, in which order, and the road from its first stage to its last.

## Decision

- **`plan_trip` answers the trip's `journey`** when it has two stages or more (null otherwise): `route`, a route on a map through
  every stage in its order — the first the origin, the last the destination, at most nine in between, each by its point when it is
  known and by its name otherwise — and `points`, each stage whose point is known, numbered in turn (`n`, `label`, `kind: "leg"`).
  A trip planned and not kept answers it too, with the map's tiles.
- **The trip's view shows it under the calendar**, « L'itinéraire du voyage »: the stages on one map, each numbered in the colour the
  calendar gives it, joined in their order, and a button « Itinéraire complet » that the host opens on a map.
- **The trip's page on the site** opens the same route from the head of its stages, read from the stages it already has.

## Consequences

- A route through more than eleven stages stops at the eleventh: the map's address takes no more. The map of the view still shows
  every stage whose point is known.
- A stage whose point is not known is in the route by its name, and not on the map: give its place a point and it is.
