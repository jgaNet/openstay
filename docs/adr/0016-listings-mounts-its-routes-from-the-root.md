# 16. Listings mounts its routes from the root, with full paths, as Booking does

## Context

Favourites (request 13, `conventions/storms/favourites.yaml`) are Listings' own: one list per traveller, saved and
removed under `/listings/{id}/…` like the listing's other actions, and read at `GET /favourites`, which is not under
`/listings`. Until now every route of a context was mounted under one prefix: Listings' under `/listings`, and each
context's routes in `createApplication` gave it one `registerRoutes` call. A list read at `/favourites` cannot be
served under `/listings` without a path that means something else, and a second prefix for Listings is not something
the inventory of routes can read: it takes one mount per context.

Booking already serves routes that are not under its own prefix. Its routes are registered at `/` and carry their
full paths (`/bookings/:id`, `/listings/:id/calendar`, `/quotes`), so one context answers under several first segments.

## Decision

- **Listings' routes are registered at the root, with their full paths**: `/listings`, `/listings/:id/…`,
  `/listings/mine`, and the favourites' saving and removing, `/listings/:id/favourite` and `…/unfavourite`. Their
  paths and their answers are unchanged for every route that already existed.
- **`GET /favourites` is served by Listings too**, registered at the root as well: the favourites are the signed-in
  account's own, and the list is Listings' read model (see the storm).
- **No new context and no new relationship.** Listings is still the one context that owns the list, and it reads no
  other context to answer it.

## Consequences

- A route's prefix is written in its own file, not in `createApplication`. Reading `listings.routes.ts` now shows the
  path a client calls.
- The route inventory reads one mount per context, which is the root for Listings. Routes of one context may share
  the root, as Booking's do.

## When to revisit

When a context's routes are many enough that full paths in every file drift from one another, the routes of a
context move to a shared prefix again, and the inventory learns to read several mounts for one context.
