# 17. Favourites are one list per traveller in Listings, read through a join with the listings

## Context

Feature 13 (`conventions/storms/favourites.yaml`) lets a signed-in traveller save a published listing to a list and
remove it again, and read the list back, the most recently saved first. A listing suspended or archived after it was
saved stays in the list, with its state, so the traveller sees why it cannot be booked. The storm decided where the
list lives before the code: in Listings, as one `Favourites` aggregate per traveller, and as a read model joined to the
listings in the adapter.

The architecture needed no new context and no new relationship: the list is about listings and nothing outside Listings
has to know it. ADR 13 already says the second series of features needs no new context, and nothing here changes that.

## Decision

- **One aggregate per traveller, in Listings.** `Favourites` holds the listing ids a traveller saved, each with the
  moment it was saved, in the order they were saved. The handler loads it by the caller's identity, so no one reads or
  changes another's list.
- **Only a published listing can be saved, and the aggregate says so.** The handler reads the listing through the
  write port, refuses a listing its caller may not see as not found (as every other handler does), and passes the
  listing's state to the aggregate, which refuses any state other than published as `ListingNotSaveable`. A host asking
  for their own draft is told it is not saveable; anyone else is told it does not exist.
- **Saving one already saved changes nothing, and so does removing one not saved.** A list that already holds the
  listing answers at once, without reading the listing again, so re-saving a listing suspended since it was saved is
  still an answer of saved. Removing never reads the listing, so a traveller can always take one off the list, whatever
  its state.
- **The list is a read model joined to the listings, in the adapter.** `SqliteFavourites` joins each saved listing to
  the listings table of the same database, so the list shows what the listing says now: its title, city, nightly price
  and state. Nothing is copied into the list, so nothing can go stale.
- **The routes keep the API's shape.** Saving and removing are commands under `/v1/listings/{id}/favourite` and
  `/unfavourite`, answered 202 with an operation id. The list is a query at `GET /v1/favourites`, answered 200, and
  401 to a caller who is not signed in. The Listings context's routes now use whole paths, mounted at the root, as
  Booking's do: a context has one mount in the storm's reading, and the list lives outside `/listings`.

## Consequences

- No context, and no relationship, is added or changed. `conventions/domain.yaml` is unchanged.
- A list is saved as a whole at the version it was read at (ADR 8): two saves of the same list race, and the second
  is re-decided on what the first wrote, which for a list is the same answer.
- The list follows the listing: a title or a price changed later shows in the list as it is now, which is what the
  storm asked for. A quote and a booking keep the terms they were made under (ADR 15), as before.
- A listing deleted from the database would drop out of the list through the join; nothing deletes a listing today.

## When to revisit

When a list needs to be read across contexts (a booking's page showing its listing's favourite count, say), the list's
read becomes a port the asking context owns, and the decision is written first. When a list must keep what a listing was
when it was saved, the list copies the terms it needs, as a quote does.
