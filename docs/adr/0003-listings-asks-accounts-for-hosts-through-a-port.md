# 3. Listings asks Accounts who is a host through a port; a listing is published again, and keeps its first publication

## Context

Feature 2 (`conventions/storms/publish-a-listing.yaml`) lets a host draft, describe, publish, suspend and archive a
listing, and lets anyone see a published one. Only a host may create one, and only Accounts knows who is a host.
ADR 1 declared the relationship Accounts → Listings as `planned` (an owned port, the contract `Hosts`), to be
carried by the code before it is marked done. The storm asks two questions: how Listings knows an account is a
host, and whether publishing again after a suspension is a new fact.

## Decision

- **Listings asks in its own words.** `IHosts` is a port of Listings' Application layer: `isHost(accountId)`. Its
  adapter, `AccountsHosts`, lives in Listings' Infrastructure and answers from Accounts' roles: an account is a
  host when it has the host role. The roles remain Accounts' (`AccountRole`).
- **Accounts exposes a read port of its own, in its Domain.** `IAccountRoles` (`rolesOf(accountId)`) is declared
  in `Contexts/Accounts/Domain/Ports` and implemented by the SQLite adapter that already reads the accounts.
  Accounts' wiring exports it as `accountRoles`, and Listings' wiring imports that export and nothing else. The
  dependency table lets Listings' Infrastructure read another context's Domain, not its Application, where
  `IAccountQueries` lives; a narrow port in the Domain keeps `IAccountQueries` where it is.
- **Publishing again is a new fact, and the first publication is kept.** A suspended listing published again
  records `ListingPublished` again, and keeps `firstPublishedAt`, the moment it was first published, for search's
  order. Publishing a published or an archived listing is refused.
- **A listing its caller cannot see does not exist.** A published listing is seen by anyone; any other by its
  host. A command or a query about a listing its caller cannot see answers not found. A stranger's change to a
  listing that is visible to them answers `NotTheHost`. The rule is one pure function (`isSeenBy`), used by the
  handlers that decide what a caller may see.
- **Changes are commands answered `202 { operationId }`; the created listing's id is the operation's result.**
  This is the sign-up's shape (ADR 2): `POST /v1/listings` answers the operation, and the id is read at
  `GET /v1/operations/:id`. The API table's `{ id }` is that result.
- **One table in the application's file.** `listings` lives in the database `DATABASE_PATH` names, next to the
  accounts. A save over a version another writer has moved past updates no row and is refused as a
  `ConcurrencyConflict` (ADR 8), so the command re-reads and decides again.

## Consequences

- The relationship Accounts → Listings is carried by the code and no longer `planned` in `conventions/domain.yaml`.
- Accounts gains one read method and one port. Its own API is unchanged.
- A host is checked when a listing is drafted, from the roles as they are then. Roles are not revoked in this
  feature: a host who loses the role keeps the listings already drafted, and a change to the roles is a decision
  for the storm that introduces it.
- Listing rows and account rows share one SQLite connection, so a draft's host check and its save are one transaction's
  reads and writes against the same file.

## When to revisit

When Booking needs to know a listing's host (then it asks Listings through its own port, as the map declares), when
Accounts splits hosts from travellers (ADR 1 names the trigger), or when a host can lose the role (then the check
at draft time is not enough, and the storm decides what a revoked host keeps).
