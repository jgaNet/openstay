# 26. An organisation lives in Accounts, and it and its listings are asked of each other through ports

## Context

Request 23 (organisations, `conventions/storms/organisations.yaml`) lets a host create an organisation, which is a company
that lets places, and move the listings they host into it. The storm decided on 2026-11-01 where the organisation lives
(Accounts, as a set of accounts and what each may do; ADR 14) and who moves a listing (Listings decides, after Accounts
says through a port that the caller owns the organisation). It declared one new link, Accounts → Listings, carrying
`Collaborators`, and it declared no subscriber and no policy.

The API has one answer the storm did not account for: `GET /v1/organisations/{id}` answers the listings the organisation
holds (`listingIds`). The organisation is Accounts' fact; the listings it holds are Listings' fact, kept on the listing.
Accounts may not read Listings' tables or its Application, and no link declared by the storm carries that fact from
Listings to Accounts. The other ways to carry it were a subscriber to `ListingMovedToOrganisation` that copies the
listing's id into an Accounts table, which makes the organisation's answer lag the move it was just told of, and a
second copy of the organisation's listings kept by Listings. Neither is what the product asked for.

## Decision

- **Organisations live in Accounts.** `Organisation` is an aggregate of Accounts' Domain: a name (`OrganisationName`, 1 to
  100 characters, not only spaces) and an owner, the host who created it. Only a host creates one; the owner is the
  signed-in account. Members and permissions are in Accounts' language (`conventions/domain.yaml`) and are not built by
  this request, since the product gives no one a permission in it.
- **The listing keeps its organisation.** Listings' `Listing` aggregate holds the organisation it belongs to, or none,
  and `moveToOrganisation` refuses a listing already in one (`ListingAlreadyInOrganisation`), an archived listing, and a
  caller who is not the listing's host (`NotYourListing`, as for every change). It stays its host's listing.
- **Listings asks Accounts whether the caller owns the organisation, through `Collaborators`.** The port `ICollaborators`
  is in Listings' Application, the question is Listings' own, and the adapter `AccountsCollaborators` in Listings'
  Infrastructure answers it over Accounts' read model (`IOrganisationQueries`), as `AccountsHosts` answers `Hosts` (ADR 3).
  The link is Accounts → Listings, the one the storm declares, now carrying `Collaborators` alongside `Hosts`.
- **Accounts asks Listings which listings an organisation holds, through `OrganisationListings`.** The port
  `IOrganisationListings` is in Accounts' Application, and the adapter `ListingsOfOrganisations` in Accounts'
  Infrastructure answers it over Listings' read model (`IListingQueries.findIdsByOrganisation`), which the table lets an
  Infrastructure read in another context's Domain. This is a new relationship, Listings → Accounts, declared in
  `conventions/domain.yaml` as an owned port (the asking side, Accounts, owns the port). It is read at query time, so an
  organisation read after its move's operation has ended lists the moved listing; no subscriber is needed, and the storm's
  `policies: []` holds.
- **Accounts' routes move to the root with their full paths.** The organisation's routes are served by Accounts too, at
  `/organisations`, and the inventory takes one mount per context, so Accounts' own routes, which were mounted at `/accounts`,
  are registered at the root as `/accounts`, `/accounts/login` and `/accounts/me`, as ADR 16 decided for Listings. Every
  path and every answer a client sees is unchanged.
- **Composition.** Accounts is wired with the adapter over Listings' read model, which the root builds from
  `SqliteListingQueries` over the same database (the read model holds no state of its own). Listings is wired with the
  adapter over Accounts' read model, as before. Neither context's wiring file imports the other.

## Consequences

- Accounts' read model of organisations is a public read of Accounts' Domain, as `IAccountQueries` is (ADR 3). The contract
  to keep stable is `OrganisationView`, and `Collaborators` is a question of `ownerId` alone.
- A listing's organisation is read by Listings' queries (`organisationId` on the listing's view), and an organisation's
  listings are read by Accounts' queries; neither context writes the other's data.
- The two relationships between Accounts and Listings point both ways. A change to one of them is a change to what the other
  reads, and each is checked in the code by the context map.
- A move is refused for an organisation the caller does not own, whether it exists or not: the answer is the same, as a
  listing another host holds is not visible to them either.

## When to revisit

When an organisation grows beyond who may act (billing, invitations, members who manage listings), the members are a
context of their own or stay in Accounts, and the decision is recorded here. When a listing may leave an organisation, or
move to another, the refusal `ListingAlreadyInOrganisation` is reconsidered in the storm first. When the organisation's
listings must be read in very large numbers, `OrganisationListings` is answered by a page rather than by every id.
