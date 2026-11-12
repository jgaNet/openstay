# 80. A host declares its trader information in Accounts, and a listing shows its host's as it is now

## Context

Feature 78 (`conventions/storms/trader-information.yaml`): a traveller who books from a business has rights a traveller who books from a
private person does not, and must be able to see who the business is. A host declares itself professional with a legal name, a
registration number and an address; a private host has none, and every listing the host hosts shows the host's trader information to
anyone who can see the listing, organisation listings included.

## Decision

- **The information is Accounts'.** Accounts knows who someone is and what roles it has (ADR 3, the storm's first hot spot), so the
  trader information is kept on the account, in three nullable columns, all null while the host is private. The account aggregate
  records `TraderInformationDeclared` when a host declares it and `TraderInformationCleared` when a host clears it; clearing what is not
  there changes nothing and records nothing. Giving it again replaces what was declared before.
- **The value is the domain's to check.** `TraderInformation` is a value object: each text is trimmed and kept trimmed, and must be one to
  200, 50 or 500 characters (the length counts characters), not only spaces. Each refusal is named by its own rule
  (`TraderLegalNameLength`, `TraderRegistrationNumberLength`, `TraderAddressLength`). The transport checks only that the three texts are
  strings and present, with a 400.
- **Only a host has it, and the aggregate says so.** The aggregate holds its roles, so `declareTraderInformation` and
  `clearTraderInformation` refuse an account that is not a host with `NotAHost`, without a port. A closed account is refused as it is
  everywhere else in Accounts (`AccountIsClosed`). The commands are accepted at once (202, the outcome at `/operations/{id}`).
- **The host reads its own.** `GET /hosts/me/trader` answers `200` with the information, `404` while the host is private, and `403`
  `NotAHost` to an account that is not a host, as the payout schedule and the bank details do (ADR 72).
- **Listings asks Accounts through the port it already has.** `IHosts` in Listings gains `traderOf(hostId)`, answered by the adapter over
  Accounts' read model (`findTraderInformation`), as `isHost` is. `GET /listings/{id}` asks it for the listing's host, so every listing
  of a host shows the host's information as it is now, to anyone who can see the listing. A listing's host is the account that holds it,
  and for an organisation's listing that is the organisation's owner (request 23). A private host's listings show `trader: null`.
- **No new context and no new relationship.** The link Accounts → Listings through `Hosts` is already declared in the context map
  (ADR 3), and the storm declares no other. Accounts' read model gains one question, not a new contract.

## Consequences

- A change to a host's trader information shows on every listing at once: the listing is read live, and nothing is copied.
- A closed account keeps the trader information it had. The request does not say what closing does to it, so nothing changes it here;
  it is a question for the product owner.
- The domain events carry the account only, not the information: a reader that needs the information asks Accounts, as it asks for
  every other fact.
