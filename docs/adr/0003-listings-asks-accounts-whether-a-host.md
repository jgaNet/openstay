# 3. Listings asks Accounts whether an account is a host, through a port it owns

## Context

Feature 2 (publish a listing) needs one fact that Accounts owns: whether the signed-in account is a host. Only a
host may draft a listing, and the roles stay Accounts' business (conventions/domain.yaml, the relationship
Accounts → Listings, declared `planned` by the strategic session). Until now no context read another, and the
dependency table (`conventions/architecture.yaml`, `Infrastructure` may import `others.Domain` and nothing else
of another context) allows a context's Infrastructure to read another context's Domain only.

Accounts' read model port, `IAccountQueries`, sat in its Application layer, which the table refuses to any other
context's Infrastructure. An adapter in Listings could not reach it.

## Decision

- **Listings owns the port it asks: `IHosts` in `Application/Ports`,** with one question, `isHost(accountId)`. The
  word and the rule are Listings'; Accounts' roles are not imported into its Application or Domain.
- **The answer is an adapter in Listings' Infrastructure, `AccountsHosts`,** that implements `IHosts` over
  Accounts' read model: an account is a host when its view carries the `host` role. This is the contract the
  relationship carries (`Hosts`), and the check reads it from the code.
- **`IAccountQueries` and the read models it returns move to Accounts' Domain** (`Domain/Account/Ports`,
  `Domain/Account/AccountReadModels.ts`). A read-model port is what another context may read, so it sits where
  the table lets it be read. Accounts' own handlers and adapters are unchanged in behaviour; only their imports move.
- **The composition root hands the port to the Listings module.** `accountsWiring` exports its read model, and
  `createApplication` builds `AccountsHosts` from it and gives it to `listingsWiring`. The Listings wiring file
  imports nothing of Accounts, which the table forbids to a wiring file (it may import another context's wiring only).
- **The relationship Accounts → Listings is declared as carried** (its `planned` flag is removed): the code now
  carries it, over an owned port, with the contract `Hosts`.

## Consequences

- A context that needs a fact from Accounts adds its own port, an adapter over Accounts' read model in its
  Infrastructure, and a line in the context map; nothing else of Accounts is shared.
- Accounts' read model is now a public read of Accounts' Domain. What it exposes is the contract to keep stable: a
  change to `AccountView` is a change to what Listings reads.
- A host check is a read at the time of drafting. A later change of roles does not change a listing already drafted,
  which is right: a listing belongs to the host who drafted it.
