# 27. An organisation is held in Accounts; a listing moves into one by Listings, asking Accounts who owns it

## Context

Feature 23 (`conventions/storms/organisations.yaml`) lets a host create an organisation, and lets the owner move the listings they host
into it. The storm decided the two hot spots: an organisation lives in Accounts, as a set of accounts and what each may do; the move
is Listings' decision, taken after Accounts says through a contract named `Collaborators` that the caller owns the organisation.

The storm declares one link, Accounts → Listings, carrying `Collaborators`. It does not answer where the organisation's listings come
from. `GET /v1/organisations/{id}` answers `listingIds`, and those are Listings' facts: a listing is moved by Listings and only
Listings knows which organisation it is in. Accounts cannot read Listings' table, and a query from Accounts to Listings would add a
second link the other way round, with Listings' module wired into Accounts' module, which is a cycle in the composition.

## Decision

- **An organisation is an Accounts aggregate.** `Organisation` generates its own id and is made by `register()` (the rule allows
  `register()` for a creation that is a registration; Account's factory is `create()`, and the inventory reads two `create()`s in one
  context as one behaviour of each, so the names differ). It has a name of 1 to 100 characters that is not only
  spaces (`OrganisationName`), an owner (`ownerId`), and records `OrganisationCreated`. `CreateOrganisation` is signed-in only; the
  caller is the owner. `GetOrganisation` answers only its owner (anyone else is not found). `GetMyOrganisations` answers the caller's
  organisations, the most recently created first.
- **Accounts answers the ownership fact through `IOrganisationOwners`.** An owner port Accounts exports (`ownerOf(organisationId)`),
  implemented by the Accounts store. It is the read port the storm's `Collaborators` contract carries.
- **Listings asks through `ICollaborators`, which it owns.** `MoveListingToOrganisation` checks that the caller hosts the listing
  (as every listing command does, not found for a listing the caller cannot see), then asks `ICollaborators.ownsOrganisation(caller,
  organisationId)`. The adapter `AccountsCollaborators` answers it from `IOrganisationOwners`. A caller who does not own the
  organisation is refused with `NotTheOrganisationOwner`.
- **The move is Listings' fact.** The `Listing` aggregate holds an `organisationId`, or none. `moveToOrganisation` is refused with
  `ListingAlreadyInOrganisation` when the listing is in one already (moving it to another or to the same is refused alike), and records
  `ListingMovedToOrganisation`. The listing stays its host's listing.
- **Accounts learns of each move through an integration event.** Listings publishes `ListingMovedToOrganisation` (shared kernel,
  `ListingIntegrationEvents`) from the domain event, as Booking does for its confirmed bookings (ADR 11). Accounts' reaction records the
  listing in its organisation's list (`organisation_listings`, keyed by the listing, so a redelivered fact changes nothing). That is the
  new relationship Listings → Accounts in the context map, `published-language` and `anti-corruption-layer`, carried by the integration
  event. `GET /v1/organisations/{id}` answers `listingIds` from that list.
- **A listing answers its organisation.** `GET /v1/listings/{id}` gains `organisationId`, or `null`; any viewer who sees the listing sees it.

## Consequences

- Accounts and Listings now talk in both directions, each in its own way: Listings asks Accounts a question through a port it owns,
  and Accounts reads Listings' facts from an event. Neither reads the other's storage, and neither module imports the other's
  module, so the composition has no cycle.
- `listingIds` is eventually consistent: a listing moved a moment ago appears once its fact is relayed and reacted to. A client that
  moves a listing and then reads the organisation follows the move's operation first, as it does for every command.
- The projection can hold a listing that a later change of the store removed; no feature removes a listing from an organisation, and
  a move is refused when the listing is in one, so the list only grows. Removal is a decision for a later storm.
- Members and permissions (`Member`, `Permission` in Accounts' language) are not built here: the storm does not ask for them, and no
  route reads them.

## When to revisit

When an organisation's listings must be read in the same request as the move, or when a second context needs the list, a read of
Listings from Accounts would be decided with the product's owner first. When a listing must leave an organisation, the projection needs
a removal fact of its own. When members and permissions are built, the owner check becomes a permission check behind the same port.
