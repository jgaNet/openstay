# 2. One database for the application, and how Listings asks about hosts

## Context

Feature 1 (accounts) gave the Accounts context a SQLite database of its own, opened by the composition root, with the request's unit of work on it. Feature 2 (publishing a listing) needs the Listings context to write its own rows, and needs a request's commands to run in one transaction with one outbox: a command that stores a listing and records `ListingDrafted` must store both or neither.

The application has one unit of work per request. A second database would need a second unit of work, and the bootstrap gives a request only one. So the two contexts cannot each open a file.

Listings also needs to know whether an account is a host. That fact is Accounts'. The dependency table lets Listings' Infrastructure read another context's Domain, but not its Application or Infrastructure.

## Decision

- **One database for the application.** The SQLite mechanics (the connection, the writer's lock, the outbox table, the unit of work and a settings table) are a building block: `src/Architecture/Infrastructure/Sqlite/`. The database knows no table of any context. Each context gives its tables as a schema, and the composition root makes the database with all of them (`src/Bootstrap/Fastify/database.ts`).
- **The token key moves to a setting.** Accounts asks the database for its key under a name it owns (`accountTokenSecret`), so the building block no longer names one.
- **Listings owns a `Hosts` port** (`IHosts`) in its Application layer. Its adapter, `AccountsHosts`, lives in Listings' Infrastructure and answers from Accounts' read-model port `IAccountRoles` (its Domain), which Accounts' wiring exports as `accountRoles`. The link is `owned-port` with Hosts as its contract, and it is no longer planned in `conventions/domain.yaml`.
- **The answer to a refusal to create** is `NotAHost`, a failed result mapped to 403 by the listings controller.
- **`answerAtOnce` is a building block's presentation helper**, moved from Accounts to `src/Architecture/Presentation/answerAtOnce.ts`, since every context answers commands at once the same way.

## Consequences

- A request that stores a listing and an account in one transaction is possible, because both write to the same connection and the same outbox. Nothing in this feature needs it yet.
- The relay of the outbox is one relay, over the one database, started by the composition root for every context's events.
- Accounts' tokens stay valid across a restart: the key is stored in the database under `token-secret`.
- The cost is that a context's tables share a file with every other context's. A context that needs its own file will need its own unit of work, and that is a decision to write down before it is made.
- Listings reads Accounts' roles through a read port that is answered from committed rows, on the reader connection.

## When to revisit

When a context needs a store of its own (for instance for search, or a separate process), revisit whether the unit of work is still one per request. When Accounts' role model changes shape, the `IAccountRoles` read port changes with it, and `AccountsHosts` is the only place that translates it.
