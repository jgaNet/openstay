# 24. Organisations live in Accounts; the listings an organisation holds reach Accounts as an integration event

## Context

Feature 23 (`conventions/storms/organisations.yaml`) lets a host create an organisation and move the listings they host
into it. Its hot spots were decided before the run: an organisation is a set of accounts and what each may do, so it
lives in Accounts (ADR 0012), and Listings decides the move, after asking Accounts through a port that the caller owns
the organisation.

The storm also asks for `GET /v1/organisations/{id}` to answer the listings the organisation holds. Those listings are
Listings' fact: Listings knows which organisation each one belongs to. Accounts cannot read them without importing
Listings, and Listings already imports Accounts, so a direct read in either direction would close a cycle.

## Decision

- **Ownership is asked through `Collaborators`.** Listings owns the port `ICollaborators.ownsOrganisation(accountId,
  organisationId)`; its adapter, `AccountsCollaborators`, sits in Listings' Infrastructure and answers over Accounts'
  organisation read model (`IOrganisationOwners`). This is the Accounts → Listings link the storm names; it carries
  `Hosts` and now `Collaborators`.
- **The listings an organisation holds are a read model kept by Accounts.** Moving a listing records
  `ListingMovedToOrganisation` in Listings (a domain event, after the commit like every fact). Its domain-event handler
  publishes the integration event `ListingMovedToOrganisationIntegrationEvent` from `SharedKernel/Application/IntegrationEvents/ListingsIntegrationEvents.ts`.
  Accounts consumes it through an anti-corruption handler that attaches the listing to the organisation it names, in
  its own transaction. Accounts never imports Listings; it imports only the published contract.
- **A new relationship is declared:** Listings → Accounts, `published-language` and `anti-corruption-layer`, carried by
  the integration event. It is recorded in `conventions/domain.yaml`. No new context is needed: every term belongs to a
  context that already speaks it (organisations to Accounts, listings to Listings).
- **Only the owner reads an organisation.** A caller who is not its owner is told it does not exist, as a listing a caller
  does not see is. Only a host creates an organisation (`NotAHost`, checked against Accounts' own roles).
- **A listing belongs to one organisation at most.** Moving a listing that is already in one is refused
  (`ListingAlreadyInOrganisation`); it stays its host's listing.

## Consequences

- `GET /v1/organisations/{id}` shows the listings once the integration event has been relayed. The relay runs after the
  move commits, so a reader that follows the move's operation sees the listing; a reader that races it may not yet.
  The owner accepted that window for a read model.
- The listing ids are kept in the order they were attached (the table's insertion order), and so is the answer.
- A reaction that fails to find its organisation is recorded on the operation and is not retried by hand; a move is
  never refused because the reaction failed, since the fact has already been published.

## When to revisit

When an organisation has members who may act on its listings (the `Member` and `Permission` terms), the ownership port
answers more than the owner, and the decision in this file is the place to say so. When organisations grow billing or
invitations, they become a context of their own.
