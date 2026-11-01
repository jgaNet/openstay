# 14. Favourites: one list per traveller, a domain rule between two aggregates, and the routes at the root

## Context

Request 13 lets a signed-in account save a published listing to its favourites, remove it, and read the list back,
the most recently saved first. The storm (`conventions/storms/favourites.yaml`) decided the two hot spots: the list is
one aggregate per traveller, in Listings, and the list shows each listing as it is now, joined to the listings.

Three facts had to be placed:

- **The published-only rule spans two aggregates.** Saving needs the listing's state (published, and seen by the
  caller) and the traveller's list. Neither aggregate may read the other, and the handler must not hold the rule.
- **A listing's state is read on save, never on remove.** A listing saved and later suspended or archived must stay
  removable: the traveller who wants it off the list must not be stuck with it.
- **The inventory tool reads one HTTP mount per context.** Listings' routes were mounted at `/listings`. A query
  mounted at `/favourites` in the same context made the tool read every Listings route under `/favourites`, so the
  storm's `POST /listings/{param}/favourite` could not be carried.

## Decision

- **One `Favourites` aggregate per traveller, in Listings.** Its Id is generated in `create()`; it holds listing ids
  with the moment each was saved. Saving a listing already saved, or removing one not saved, changes nothing and
  records nothing. The events `ListingFavourited` and `ListingUnfavourited` are recorded in its behaviours.
- **The published rule is a domain service, `requireSavable`, in Favourites' Domain.** A listing the caller does not
  see (a draft of another host, a suspended or an archived one of another host, or one that does not exist) is not
  found, as everywhere else in Listings. A listing the caller sees but that is not published (a draft, a suspended
  or an archived one of its host) is refused with `ListingNotSaveable`, a 409. Only the handler asks the rule, before
  the list is read.
- **Removing reads no listing.** `UnfavouriteListing` finds the traveller's list and removes the entry; a listing
  saved and since suspended or archived is removed like any other.
- **The list is a read model joined to the listings in the adapter.** `SqliteFavouriteQueries` joins the saved entries
  to the listings table and filters no status, so a listing suspended or archived since it was saved stays in the
  list, with its state.
- **The Listings routes carry their full paths and mount at the root**, as Booking's do: `/listings/...` and
  `/favourites` are literal in their route files, mounted with `'/'`. The HTTP API is unchanged; only the mount
  prefix of the context is no longer one of two.

## Consequences

- The aggregate stores its list in two tables, `favourites` (one row per traveller, versioned) and
  `favourite_entries` (one row per saved listing). A save writes the version first, so a stale list is a
  ConcurrencyConflict, and rewrites its entries inside the same unit of work.
- A traveller's first save creates its list; two first saves at once meet the unique traveller row, and the second
  is refused by the database rather than by the rule. The pilot's single writer keeps this from happening.
- The Listings routes now name `/listings` in every file. A new Listings route states its full path, as Booking's do.

## When to revisit

When the list must be ordered by something other than the save (a manual order, several lists per traveller), the
entries gain their own position. When the list is large, the read model pages it. When a second context needs to
know whether a listing is saved, it asks through a port, not through this table.
