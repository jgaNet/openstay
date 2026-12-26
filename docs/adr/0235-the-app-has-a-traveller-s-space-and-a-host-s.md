# 235. The app has a traveller's space and a host's

Date: 2026-12-26. **Accepted**, by the maintainer, who asked that the app clearly tell the host's part from the traveller's.

## Context

The UX review found one header for two jobs. An account that lets homes saw, side by side, "Rechercher", "Mes réservations",
"Messages" and "Mes annonces", and an account menu of twelve entries in no order: its own stays mixed with the bookings it
received, "Mes réservations" marked current on the host's bookings received, "Mon calendrier" (a traveller's agenda) read
as the host's. The mockup of the home and of the host's space (the Design canvas of the review) drew a switch
"Voyageur | Hôte" in the bar.

## Decision

- **Two spaces.** A traveller's (finding a place, its bookings, its trips, its calendar, its passport, its donations) and a
  host's (the bookings received, the listings, the establishments, the payouts). Every page belongs to one of them, by its
  route in `nav/nav.mjs`, or to both: the account, the messages, the notices, the approvals and the administration.
- **The header shows one space.** The bar's links, the four shortcuts at the bottom of a phone and the badge "Hôte" beside
  the logo are those of the space the page is in; a page of both shows the space the person was last in (`akoste.space`,
  kept by `nav.js`). `nav/nav.mjs` writes both sets with `data-space`, the page's space on the `nav.js` tag, and `nav.js`
  sets `space-host` on `<html>` before the header is drawn, as it does `is-host`.
- **A switch, for an account that lets homes.** "Voyageur | Hôte" in the bar, and at the top of the mobile menu: the
  traveller's side opens the search, the host's the bookings received. An account that lets no home has one space and sees
  no switch and no headings.
- **The account menu in groups.** The account, the messages and the notices first; then under "Voyageur" the traveller's
  entries, under "Hôte" the host's, among them "Réservations reçues", which had no entry of its own; then the administration.
  The account page's shortcuts are the same list.

## Consequences

- Nothing changes for a visitor, or for an account that lets no home, but the order of its menu.
- The host's space has no page of its own yet: its first page is the bookings received. The host's "Aujourd'hui" of the
  mockup (what to do today, the arrivals, the occupancy) is a read model to decide in a storm, then a page.
- A new page is put in a space in `nav/nav.mjs` (`HOST_PAGES`, `SHARED_PAGES`; any other is the traveller's).

## When to revisit

When the host's "Aujourd'hui" exists (the host's side of the switch then opens it), or if a space needs pages the other
cannot reach.
