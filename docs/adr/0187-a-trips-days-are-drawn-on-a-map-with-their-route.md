# 187. A trip's days are drawn on a map, with their route

Date: 2026-12-19. **Accepted**, by the maintainer: « Chaque jour du voyage pourrait être affiché avec une carte des lieux et un
lien pour chaque itinéraire », the map in the assistant's view as well. Amends the policy of the views' frames of
[ADR 135](0135-a-listing-is-previewed-in-an-mcp-apps-view.md), for the trip's view only.

## Context

A trip (ADR 179) lists its stages and its visits by day, and each stage and each visit with a place already opens its route on a
map (Google Maps, the address a search's journey has, ADR 175). A day of visits is a round: the person wants to see where its
places are and to follow them in turn. The site draws maps with Leaflet and OpenStreetMap's tiles (`map.js`); a view of the
assistant loads nothing by address and its frame loads images from the photos' origins only (ADR 135), so it could draw none.

## Decision

- **Each day of the trip with visits in places has a route and a map.** The route starts at the stage the day starts at (the one
  left that day, else the one slept at), goes through its visits in the day's order (by their time, those with none after) and
  ends at the stage slept at that night, else at its last visit; at most nine places between the two ends, as Google Maps takes
  them. The map shows the points whose coordinates are known: the stage a house, each visit its number in its kind's colour,
  joined in the day's order. A day whose visits have no place has neither.
- **`plan_trip` answers them for a kept trip** (`days`: each day's `route` and `points`, and `map`: the tiles' address and their
  credit), as it answers each stage's and each visit's `route`: a view holds no address of its own, and opens a route through the
  host (`ui/open-link`, ChatGPT's `openExternal`), never by navigating its frame.
- **The trip's view may load images from OpenStreetMap's tiles** (`https://tile.openstreetmap.org`), beside the photos' origins:
  the view's resource declares it (`maps: true`), no other view does, and nothing else is added to its policy (no connection, no
  script, no frame). The view places the tiles as images and draws the points and the line over them itself, with no library;
  the credit « © OpenStreetMap » is shown on each map. The view's address changes (`trip-v2`), so that a host does not keep the
  older policy.
- **The site's trip page draws the same day** with `map.js` (Leaflet, as on a listing and a search), computed from the trip it
  reads; adding a visit or a stage there looks its place up by name with Nominatim, as the hosts' picker does, and keeps the point
  it finds (none when none is found).
- The assistant is asked to give a stage's and a visit's place its point when it knows it (the guide).

## Consequences

- A route or a map is only as good as the places given: a name alone is found by Google Maps, not drawn on a map.
- OpenStreetMap's tiles are a public service with a usage policy (a credit, a reasonable use): a trip's day map is a few tiles,
  loaded lazily; a heavier use would move to a tile provider of our own, by changing the address the answer gives.
