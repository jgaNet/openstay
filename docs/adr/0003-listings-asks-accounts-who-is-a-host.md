# 3. Listings asks Accounts who is a host, through a port it owns

## Context

Feature 2 (publish a listing) is the first to make two contexts talk. Only a host drafts a listing,
and the roles of an account are Accounts' (ADR 1, and the storm's hot spot: "It asks Accounts
through a port it owns (Hosts); the roles stay Accounts' business"). The context map declared the
relationship Accounts → Listings `planned`; this is the code that carries it.

## Decision

- **The port is Listings'**: `IHosts.isHost(accountId)`, in `Listings/Domain/Listing/Ports`, in
  Listings' words. The domain service `ListingDrafting` asks it before `Listing.draft()`, and refuses
  with `NotAHost`.
- **The adapter is in Listings' Infrastructure**: `AccountsHosts` reads Accounts' read-model port
  (`IAccountQueries`, in Accounts' Domain — the only part of another context an adapter may import)
  and translates "has the role `host`" into a yes or no.
- **The wiring passes the read model**: Accounts' `module.local.ts` exports `accountQueries`, the
  instance its own query handler uses; Listings' wiring imports it (a wiring file may import another
  context's wiring) and hands it to `AccountsHosts`.
- **Only drafting asks.** Describing, publishing, suspending and archiving are decided by the listing
  itself (is the caller its host?), so an account that loses the host role keeps its listings.
- The relationship is no longer `planned` in `conventions/domain.yaml`.

## Consequences

- Listings depends on the shape of Accounts' `MyAccount` read model: a change to it breaks
  `AccountsHosts`, and only it. If Accounts grows a read model meant for other contexts, the adapter
  moves to it.
- The answer is read when the command is decided, not kept: a role given or withdrawn applies to the
  next listing drafted.
- Both contexts share the one SQLite file (ADR 2); the adapter reads it outside the command's
  transaction, as any read is.
