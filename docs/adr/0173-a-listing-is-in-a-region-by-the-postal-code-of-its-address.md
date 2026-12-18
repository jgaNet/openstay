# 173. A listing is in a region by the postal code of its address

Date: 2026-12-18. **Accepted**, by the maintainer: a traveller searches "Bretagne", and the answer should be the homes whose address
is in Brittany, not those inside a box drawn around it.

## Context

A region was searched as an area of the map, a rectangle around it (ADR 171, and the site's home page). A rectangle around Brittany
takes in part of the Loire-Atlantique and of the Manche, and only the handful of regions someone drew one for could be searched at
all. A listing knew its town, its country and its point, nothing of its region. The address its host gives to place it says more:
in France, its postal code starts with its département (two digits, three overseas, 20 for both of Corsica's), and a region is the
départements it groups.

## Decision

- **A listing keeps the postal code of its address** with its point (`Location`). With an address, the geocoder's is kept (the Base
  Adresse Nationale names it); with coordinates, the one its host gives (`postalCode`, on `PUT /listings/{id}/location` and on
  `locate_listing`), the site's map filling it from the address it found and the host correcting it. It is 2 to 10 letters, digits,
  spaces or hyphens with a digit, read in capitals; anything else is refused `InvalidPostalCode`. A new point without one leaves the
  listing without one: it may be elsewhere. Its host reads it; nobody else is answered it.
- **A search names a region by its ISO 3166-2 code** (`GET /listings?region=FR-BRE`; `search_accommodations`, `search_places`). The
  list is Booking's: the regions of France since 2016 and the five overseas ones, each with its départements. A code not on it is
  refused `UnknownRegion` (400). The region finds the listings of its country whose postal code starts with one of its prefixes;
  with a city or an area too, each narrows the search.
- **A listing without a postal code is in no region** — placed before this change, placed by a click on the map, or by an assistant
  with coordinates alone. It is found by its town and on the map; its host gives the postal code to be found by its region. No
  rectangle stands in for it: the maintainer chose the address over the box.
- **The site** searches a region of France by its code and says it by its name ("2 résultats en Bretagne"); a place that is no
  region of France (the Alps, the Basque Country, a country) is still searched as its area.
- **A département is a region of its own**, by its ISO 3166-2 code (`FR-29`, `FR-74`; `FR-75C` for Paris, and `FR-75` still heard),
  its postal codes starting with its number. Corsica's two share the prefix 20: Corse-du-Sud is `FR-2A` (200, 201), Haute-Corse
  `FR-2B` (202, 206). The overseas départements are the overseas regions. A refused search names its rule (`error`) beside its
  message, so that the site says it in the reader's words.
- **The site** knows the départements by their name, their number or both ("Finistère", "29", "Finistère (29)"), suggests them
  with the regions as one types the destination, and reads one in a sentence after a word of place ("dans le Finistère", "en
  Haute-Savoie"). A name that is also a common word or a town (Cher, Somme, Nord, Paris…) is read only typed alone or by its number.

## Consequences

- A hotel's establishment has an address but no postal code yet: its rooms are not in a region's search until it has one.
- A region outside France is a new entry in Booking's list, with the prefixes of its country's postal codes; a country whose postal
  codes do not follow its regions needs another rule, decided then.
