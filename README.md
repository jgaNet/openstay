# Akoste

A place where hosts let rooms and homes to travellers and take no commission: every euro a traveller pays is named
before they commit, no night is ever booked twice, and what was accepted is kept as it was accepted. The product's
brief, as its author wrote it, is [`docs/brief.md`](docs/brief.md).

This repository is the product track. Since 28 November 2026 it starts from the tree Akoste's benchmark took to a
hundred features (J5b's `clean-3`, kept as the branch `j5b/clean-3`): fourteen contexts then, fifteen since Hotels (ADR 109), sixteen since Distribution (ADR 151), seventeen since Trips (ADR 179), their decisions under
[`docs/adr`](docs/adr/README.md), their storms under [`conventions/storms`](conventions/storms). The track's first
step, the strategic session that declared four contexts (ADR 1), is the first decision of that tree too. The
benchmark itself, with its requests, its hidden tests and its storms, stays in
[clean-ddd](https://github.com/jgaNet/clean-ddd/tree/main/docs/evaluations/benchmark/akoste), so that no tree an
agent works in ever holds the tests that grade it.

An application built on the Clean Architecture and Domain-Driven Design reference implementation
[clean-ddd](https://github.com/jgaNet/clean-ddd), in TypeScript: its building blocks, its shared kernel, its
architecture contract and its checks, with none of its business.

## What is here

```
src/Architecture/     the building blocks: Entity, AggregateRoot, ValueObject, Result, the handlers,
                      the execution context, the event bus, the in-memory adapters. Mechanics, no vocabulary.
src/SharedKernel/     what every context will agree on: the shared kernel's model (an email, a role, the
                      signed-in guard) and, under src/SharedKernel/Application/IntegrationEvents/, the integration events your contexts will publish.
src/Contexts/         the seventeen bounded contexts, each listed with its purpose in src/Contexts/README.md.
src/Bootstrap/        the composition root: the transport, the bus, the modules and their routes.
conventions/          the architecture as data; the import rules are generated from it.
                      The tooling that holds the code to it is the clean-ddd package (yarn architecture …, yarn check:conventions).
```

## The MCP channel

The application is also served to AI assistants over the Model Context Protocol, from the same modules as HTTP
(ADR 99): `DATABASE_URL=… yarn start:mcp` runs the server over STDIO, anonymous, read-only plus the quote (phase 1), and
the API server serves the same catalogue over Streamable HTTP at `POST /mcp`, stateless, beside the API (ADR 105), for a
remote client that holds a token of the authorization server; `GET /mcp` answers 405, and a browser page calls it from
`WEB_ORIGINS` only. A tool exists where a fragment under [`exposure/`](exposure/README.md) declares it (ADR 101); the
transport is [`src/Bootstrap/Mcp`](src/Bootstrap/Mcp/README.md). The catalogue is what a directory of plugins (OpenAI's,
shared by ChatGPT and Codex) reviews and lists (ADR 113): each tool says as `_meta`, from its fragment, who may call it
and under which scopes, the read of the account is the profile, a refusal for want of a caller or a scope carries the
challenge the client signs in or steps up on, and the host is proved at `/.well-known/openai-apps-challenge` by the
token `OPENAI_APPS_CHALLENGE` holds. The package the directory installs is [`plugins/akoste`](plugins/akoste/README.md)
(ADR 114): the manifest and its listing, five skills that sequence the tools (the search on the full price, the booking
and the payment on approval, the host's bookings, the host's money), the MCP configuration that asks at the link for the
reads alone (ADR 116), the review cases; `plugin.spec.ts` holds it to the catalogue.

Akoste is an OAuth 2.1 resource server, and the authorization server is Auth0 (ADR 103): with `AUTH0_DOMAIN` (the
tenant's domain) and `MCP_RESOURCE` (the resource's URI, the audience its tokens carry), a token the tenant signed for
that resource calls as the Akoste account its subject is linked to, linked the first time it is seen on an email both
sides verified; a client may ask for the link itself (`POST /v1/accounts/links`, the token as its proof), and the account
reads and removes its links (`GET`, `DELETE /v1/accounts/me/links`). The protected resource metadata is served at
`/.well-known/oauth-protected-resource`, and every 401 names it. The tenant is made by
[`deployments/auth0`](deployments/auth0/README.md); without the two variables, no such token proves anything.

Akoste is also its own authorization server (ADR 137, `src/Bootstrap/OAuth`), on `oidc-provider`, under `/oauth` and at
`/.well-known/oauth-authorization-server`, once `OAUTH_ISSUER` (the API's origin), `MCP_RESOURCE` and `OAUTH_SIGNING_KEYS` (a
JSON Web Key Set of EC P-256 private keys) are set: a client registers by its metadata document or by DCR, public or signing its assertions with a key it publishes, never with a secret, the person
signs in on Akoste's page with the account's password and, when it is on, its second factor, at every authorization, and
consents there, which makes the delegation; the access token is a JWT for the MCP resource, an hour long, carrying the
account's session epoch, and the refresh token is rotated at each use. Its tokens are accepted beside the tenant's; the
protected resource metadata names Akoste's issuer once `MCP_AUTHORIZATION_SERVER=akoste`, or when no tenant is set.

An agent acts under a delegation the person reads and revokes (ADR 104): the first call of a (account, client) pair makes
it, every call is held at the transport to the scopes the tool's fragment names (`InsufficientScope`, naming the scope
wanted) and noted on it, and the account reads its agents and revokes one (`GET /v1/accounts/me/agents`,
`POST /v1/accounts/me/agents/{id}/revoke`): every call of the pair is then refused by name (`AccessRevoked`), however valid
the token, and the tenant is asked to forget the grant through the Management API application `AUTH0_MGMT_CLIENT_ID` /
`AUTH0_MGMT_CLIENT_SECRET` name, best effort. The API itself is not served to agents yet (phase 5): a token of the
authorization server on a `/v1` route is refused by name (`DelegatedTokenNotAccepted`).

An engaging operation an agent asks for runs on the person's approval (ADR 100): a quote answers its `digest`; the agent asks
for an approval bound to it (`POST /v1/accounts/me/approvals`, the tool `request_approval`, under the scope of the operation
approved, ADR 116) and is answered the page of
Akoste's where the person grants it (`APPROVAL_PAGE_URL`, with `{id}`; the first web origin's `/approvals/{id}` when not
set); the person reads their approvals (`GET /v1/accounts/me/approvals`, each naming the `client` that asked, ADR 111) and grants one under their own session
(`POST /v1/accounts/me/approvals/{id}/grant`, exposed to no agent); the booking then runs with `approvalId`
(`confirm_booking`), which the handler uses once, for that quote's digest as it is now: a price or a condition that changed
since is a mismatch, and a booking refused after the use gives the approval back. The approval runs only on the intention and
the arguments it carries, the ones the person read on the page: an operation called with another target or another argument
is a mismatch too, whatever digest the approval was asked with. From the web, under the person's own
session, no approval is asked. Cancelling a booking (`cancel_booking`) and publishing a listing (`publish_listing`) run the
same way: the booking answers what cancelling it now would refund for the reader (`cancellationNow`) and its `digest`, the
listing its `digest` over its terms; the route takes the approval in an optional body. Refunding part of a paid booking
(`refund_booking`, L4) runs on a prepared intention: `GET /v1/bookings/{id}/refunds/preview?amount=` (`preview_refund`) says
what is refundable now, what would remain and the `digest` the approval binds; a refund decided in between voids it.

A host's assistant does over MCP what the host does over the API for a listing (ADR 101, one fragment per decision): drafting
and describing it, its location, country, currency, languages and translations, its stay limits, registration number,
booking window, arrival days, amenities, house rules, booking mode and tourist tax, moving it to an organisation,
suspending it, and its prices (nightly, seasonal, discounts, extra guests, last minute, promotion codes), each answering the
listing afterwards; archiving, like publishing, runs on the person's approval. Around the bookings: the calendar (nights
blocked and freed, the calendar file's address, the outside calendars followed and their conflicts, the nights booked in a
year), the bookings a host reads (one booking, its history and conditions, a listing's, the host's over a range, the
occupancy) and decides on (a request declined, or accepted on the person's approval), and the conversations with travellers
(read, started, answered, marked read, a message reported). Around the money: the payment of a booking read with its
digest (`GET /v1/bookings/{id}/payment`), declared paid directly or its transfer confirmed on the person's approval, a
transfer contested, the payout account opened, the payout schedule set, and the reads of payouts, earnings, statement,
tourist tax and bank details. The reviews a host answers, reports and writes, the claims a host answers, and the reads of the
account, the trader information, the organisations and the notice preferences. Setting the bank details runs on the person's
approval of a stored intention, since a digest of an IBAN would show them nothing: the agent proposes the details
(`POST /v1/hosts/me/bank-details/proposals`, `propose_bank_details`), the person reads the proposal in clear beside their current
details on Akoste's page (`GET /v1/hosts/me/bank-details/proposals/{id}`) and grants, and the agent applies it
(`POST …/proposals/{id}/apply`, `set_bank_details`, L4); the details are set from what was stored, never from what is sent then.
The account's own operations (terms, trader information, organisations, email, two-factor, closing) stay on the web: no scope of
ADR 104 lends them.

A traveller's assistant follows the traveller's journey the same way: it holds nights while they decide and releases them,
reads their holds, quotes (one by its id, shown in another currency on request), bookings, favourites (marked and removed)
and receipts, reads how a booking is paid directly to its host, writes the review of a stay and opens a claim on one, each
answering what the traveller reads afterwards; the rules a review follows are anyone's. Moving a confirmed booking to other
dates runs on the person's approval, bound to a prepared intention as refunding is: `GET
/v1/bookings/{id}/change-dates/preview?checkIn=&checkOut=` (`preview_date_change`) says what the booking would become, priced as
the change prices it today, what it costs now, and the `digest` the approval binds; a booking, a term or a price changed in
between voids it. Paying runs the same way (ADR 112): `pay_booking` (L4) starts the payment on the person's approval, bound to the
payment as `GET /v1/bookings/{id}/payment` answers it, and hands the person the provider's page, where they pay themselves; a
transfer to the host stays the person's, at their bank (`get_payment_instructions`).

## The product page

The web client, [`web/`](web/README.md), is the page that presents the product and the app, served on GitHub Pages by
`.github/workflows/pages.yml` from `main`: the facts an assistant or a person can rely on, the MCP tools, and a `llms.txt` beside it. It states what the
code does and nothing more.

`/connect/` (and `/en/connect/`) is where a person connects Akoste to their assistant. The page renders what
[`web/static/connect-registry.js`](web/static/connect-registry.js) lists: the MCP endpoint, each assistant with how it is installed
(Claude by Anthropic's documented install link, ChatGPT by its custom MCP server steps until the app's address is set,
Gemini as coming soon, any other MCP client by the URL), and the example prompts with the tools that answer them. A new
assistant is an entry there and its words in [`web/static/connect-i18n.js`](web/static/connect-i18n.js). Two meta tags override the
registry at deploy time: `akoste-mcp` (the endpoint) and `akoste-chatgpt-app` (the app's page in ChatGPT's
directory, once published). `tests/site/connect.spec.ts` holds the registry, the links, the translations, the SEO and
the colour contrasts in `yarn test:units`; `yarn test:web` runs the page in Chromium (both languages, phone and
desktop, light and dark, clipboard, keyboard, axe), every outside host mocked.

`/messages/` (and `/en/messages/`) is where a signed-in account reads and answers its conversations, starts one from a
listing (`?listing=<id>`) or a booking (`&booking=<id>`), attaches files and reports a message; the bar of the account
pages counts the unread ones. The site is installable (`web/static/manifest.webmanifest`) and its service worker
(`web/static/sw.js`, which caches nothing) shows the notices pushed to the devices an account turns on from its account page,
under the same settings as the email (ADR 129; the VAPID keys are in the [deployment guide](deployments/k8s/README.md)).
`tests/site/pwa.spec.ts` holds the manifest and the service worker in `yarn test:units`; `yarn test:web` runs the
messages page and the account's notifications in Chromium too.

## First steps

```bash
yarn install                          # the language's toolchain
yarn check:conventions                # the contract is sound, the documents are rendered from it
yarn check:conventions                # the tree and the imports, by the language's own tool
yarn format:check                     # as CI runs it
yarn lint                             # as CI runs it
yarn typecheck                        # as CI runs it
yarn test:units                       # as CI runs it
yarn test:e2e                         # as CI runs it
yarn architecture inspect             # what the contract holds
yarn architecture checklist context   # what your first context is made of
```

Then: name your first context in `conventions/typescript.yaml` and describe it in `conventions/domain.yaml`,
create it under `src/Contexts`, and register its module and its routes in the composition root under
`src/Bootstrap`, as the ones already there are. `yarn architecture checklist aggregate` says
what goes in its Domain, and `yarn architecture can-import <file> <specifier>` or the language's own `can-import` answers,
before you write an import, whether the rules allow it.

## The rules, and how they are enforced

Every rule has a stable id; `yarn architecture rule <ID>` explains it, `--json` for a tool.

<!-- generated from conventions/architecture.yaml (rules); edit the YAML, then run the conventions check with --write -->
| Rule | Enforced by |
| --- | --- |
| **ARCH-RELATIVE** — A relative import names a sibling file and nothing else; anything across directories goes through the path the import rules are written against. | ESLint, generated from `architecture.yaml` |
| **ARCH-INWARD** — Dependencies point inward and contexts stay apart — each file imports only what its row of the dependency table allows; there is no exception and none may be added. | ESLint, generated from `architecture.yaml` |
| **ARCH-TREES** — The building blocks import nothing outside themselves, not even the shared kernel; the shared kernel imports the building blocks and no context. | ESLint, generated from `architecture.yaml` · [Architecture](src/Architecture), [SharedKernel](src/SharedKernel) |
| **ARCH-CONTEXT-DECLARED** — Every directory under the contexts tree is a context declared in the language's binding, holds only the declared layers and its wiring file. | `yarn check:conventions` |
| **ARCH-MODULES-DATA** — A context's wiring is one file building a Module as data — its name, its commands, its queries, its domain event and integration event handlers; anything else it exposes is a named export of that file. No container, no builder, no service locator. | review (stated here, not yet mechanical) |
| **ARCH-ONE-HANDLER** — A command has exactly one handler — the Module lists it once, with one handler, and every command a route or a policy builds is one the Module lists; a fact may have any number of subscribers. | `yarn check:conventions` |
| **ARCH-EXECUTION-CONTEXT** — ExecutionContext carries what exists per request and nothing else — who is calling, the trace, the transaction, the bus, the logger. A mailer, a clock, a model client is a constructor dependency of the handler that needs it. | review (stated here, not yet mechanical) · [ExecutionContext.ts](src/Architecture/Application/ExecutionContext.ts) |
| **DOMAIN-RESULT** — A refused command or query is a failed Result value, never a thrown exception; throwing (or panicking) is for programming errors and corrupted state only. | a spec · [CommandHandler.spec.ts](src/Architecture/Application/CommandHandler.spec.ts) |
| **DOMAIN-RECORDS-EVENTS** — Only an aggregate root records domain events (`record(...)` inside a behaviour); handlers never construct one, they call `publishDomainEvents(aggregate, context)` after saving. | the type checker · [AggregateRoot.ts](src/Architecture/Domain/AggregateRoot.ts) |
| **DOMAIN-CREATE-VS-RECONSTITUTE** — `create()` / `register()` validates and records a creation event; `fromSnapshot()` records nothing and throws on corrupted data. | a spec |
| **DOMAIN-IDENTITY** — An aggregate generates its own identity (`Id.generate()` in `create()`). A repository loads and saves aggregates, and answers the facts a domain rule needs about the collection (`findByEmail`, `countByOwner`); it never hands out identities and never searches for a screen. Identity is born once — a thing first made in one context and taken up by another keeps the id it was born with; the integration event that announces it carries that id, and the receiving side builds its object on it instead of generating a new one, so the id a client was answered finds the thing in every context. | review (stated here, not yet mechanical) |
| **DOMAIN-NON-DETERMINISM** — Time comes from the one clock the wiring passes (DOMAIN-ONE-CLOCK); identity is generated by the domain; anything else that is not a function of the business state (randomness, a model, a person, another system) lives behind a port named for what it decides, and its result is a plain value the aggregate validates and may refuse. | review (stated here, not yet mechanical) |
| **DOMAIN-ONE-CLOCK** — An application has one now: a clock the wiring builds and passes to whatever decides or records a time — a command handler, an event handler, a job, an adapter, the bus — and that hands it to the domain as a parameter, always given; a domain method's time parameter has no default, and nothing but the building blocks' system clock reads the machine's time. | ESLint, generated from `architecture.yaml` · [Clock.ts](src/Architecture/Application/Clock.ts), [SystemClock.ts](src/Architecture/Infrastructure/Clock/SystemClock.ts), [Clock.ts](src/SharedKernel/Application/Clock.ts), [eslint.config.js](eslint.config.js) |
| **EVENT-AFTER-COMMIT** — Domain events are made durable with the state they describe, in the same transaction (the outbox), and published from there after the commit — never before, and never from memory alone; a rolled-back transaction stores nothing and leaves the events on the aggregate; a fact a crash kept from being published is published on the next relay, so a subscriber may see a fact twice and the bus delivers a message it already delivered once only; a reaction runs in a transaction of its own, and what it saves and what it publishes are made durable and published the same way. | a spec · [DomainEvents.spec.ts](src/Architecture/Application/DomainEvents.spec.ts), [InMemoryEventBus.spec.ts](src/Architecture/Infrastructure/EventBus/InMemoryEventBus.spec.ts) |
| **QUERY-READ-MODELS** — Queries return read models, repositories return aggregates; never the other way. | the type checker |
| **CTX-CONTRACTS** — Contexts talk in two ways only — integration events published in the shared kernel, and ports the asking side owns, answered by an adapter over the other context's read model; a context's Domain never imports another context. | ESLint, generated from `architecture.yaml` |
| **CONC-OPTIMISTIC** — An aggregate carries the version it was read at and never changes it; `save()` stores version + 1 and refuses an aggregate that is no longer at the stored version with a ConcurrencyConflictException; the command handler then re-reads and re-decides in a new transaction, up to three attempts, and the third conflict is the operation's refusal. | a spec · [CommandHandler.spec.ts](src/Architecture/Application/CommandHandler.spec.ts) |
| **ARCH-MAP-IS-REAL** — Every file the concept map names exists, every documentation link resolves, nothing silences the linter, and the generated import rules refuse and allow what the probes say. | `yarn check:conventions` |
| **ARCH-LEARNABLE** — A newcomer, or an agent, can add a feature in the right shape from the documentation alone. | fresh-agent evaluations |
| **ARCH-ONE-CONTRACT** — Every language the reference is written in is held to this file — the same layers, the same rules under the same ids, the same HTTP grammar — through a binding that says where its trees are and which file shows each concept; a language never carries a rule of its own. | `yarn check:conventions` |
| **API-ONE-SURFACE** — Every language answers the same HTTP API — the same routes, status codes, body shapes and public names — so one black-box scenario, run against each server, passes unchanged; the public name of an operation is its intent or its fact without the suffix of its kind (`ShareNote`, `NoteShared`). | a spec · [OperationProjection.ts](src/Contexts/Tracker/Application/Projections/OperationProjection.ts) |
| **API-BODY-SHAPE** — A command's request body is refused by the transport for its shape only — a field missing or of the wrong type answers 400; whether a value is allowed (one of a list, a format, a length, a range, a count) is the domain's to decide, and its refusal is the operation's ERROR behind the 202, named by the rule's exception. | a spec · [eslint.config.js](eslint.config.js) |
| **API-CALLER-AT-TRANSPORT** — A command whose outcome is read later (answered 202 with an operation) needs a signed-in caller unless its handler says, once, that anyone may ask for it, and so does a use case of a profile that answers every command at once unless its definition says so; the transport refuses a missing caller at once with 401, before anything is published or run, in the one helper every such route calls. A query that needs a caller and has none answers 401 too, 403 is for a signed-in caller the rule refuses, and any other command answered at once keeps its own 4xx; the handler still asks for its caller's id and the aggregate, or the decision, still decides what that caller may do. | a spec |
| **CTX-MAP-DECLARED** — Every relationship between two contexts is declared once in the context map, with the strategic pattern it follows, the mechanism that carries it and why; the contracts it carries are read from the code, and the check refuses a link in the code the map does not declare and a declared relationship nothing in the code carries, unless it is declared `planned` — decided before the code that carries it. | `yarn check:conventions` |
| **CTX-PUBLISHED-LANGUAGE** — Every integration event is declared once in the published language, with the context that publishes it, the thing it announces when it announces one, and the payload of each version it was published in; every language's code carries the last version, field for field, and the check holds each inventory to it; a version once merged is changed only by an added optional field — a field removed, renamed or retyped is a new version, and the gate refuses the change in place; an event that announces a thing carries the id it was born with. | `yarn check:conventions` |
| **ARCH-ONE-APPLICATION** — Every language's tree says the same application, in words every language shares — the commands of each context with who may call them, their route, the aggregate they reach and the events it records; the queries; the domain events; the policies and what they publish or reach; the links between contexts; each language's tool writes that inventory from its own tree, and the check holds the inventories equal. | `yarn check:conventions` |
| **ARCH-COMPAT-ROUTE** — A compatibility route — the legacy's wire a migrated application serves while its clients move to the contract's grammar — lives in the transport and nowhere else, is declared in the language's binding under `migration` with the one command or query of the inventory it stands for and the condition of its retirement, waits for the outcome with the awaited operation and answers the legacy's shape; under `api: native` none is declared, and nothing outside the transport waits for an operation. | `yarn check:conventions` |
<!-- end generated -->

### Who may import whom

The dependency table, per layer. `own` is the file's own context, `architecture` the building blocks, `kernel` the shared kernel, `others` any other context; anything not listed is refused, and the refusal names the rule. It is rendered here while a context is declared.

<!-- generated from conventions/architecture.yaml (dependencies); edit the YAML, then run the conventions check with --write -->
| A file in… | may import | Rule |
| --- | --- | --- |
| Domain | `own.Domain`, `architecture.Domain`, `kernel.Domain` | ARCH-DOMAIN |
| Application | `own.Domain`, `own.Application`, `architecture.Domain`, `architecture.Application`, `kernel.Domain`, `kernel.Application` | ARCH-APPLICATION |
| Application specs | `own.Infrastructure`, `architecture.Infrastructure` | ARCH-APPLICATION-SPECS |
| Infrastructure | `own.Domain`, `own.Application`, `own.Infrastructure`, `architecture.Domain`, `architecture.Application`, `architecture.Infrastructure`, `kernel.Domain`, `kernel.Application`, `others.Domain`, `libraries` | ARCH-INFRASTRUCTURE |
| Presentation | `own.Domain`, `own.Application`, `own.Presentation`, `architecture.Domain`, `architecture.Application`, `architecture.Presentation`, `kernel.Domain`, `kernel.Application`, `libraries` | ARCH-PRESENTATION |
| wiring_file | `own.*`, `architecture.*`, `kernel.*`, `others.wiring`, `bootstrap`, `libraries` | ARCH-WIRING |
| e2e_specs | `bootstrap`, `libraries` | ARCH-E2E |
<!-- end generated -->

## The map: concept → file

One canonical example per concept, rendered from `conventions/concepts.yaml` and `conventions/typescript.yaml`.

### Domain layer

<!-- generated from conventions/concepts.yaml (domain); edit the YAML, then run the conventions check with --write -->
| Concept | Canonical example | Notes |
| --- | --- | --- |
| Entity | [`Entity.ts`](src/Architecture/Domain/Entity.ts) | identity, `equals()` |
| Aggregate root | [`AggregateRoot.ts`](src/Architecture/Domain/AggregateRoot.ts) | behaviours enforce invariants and `record()` events |
| Value object | [`Email.ts`](src/SharedKernel/Domain/Email.ts) | built through `create()` → `Result`; never invalid once you hold one |
| Identity | [`Id.ts`](src/Architecture/Domain/Id.ts) | generated by the domain (`Id.generate()`), not by the database — ADR 2; born once, kept by every context that takes the thing up — ADR 33 |
| `Result` | [`Result.ts`](src/Architecture/Domain/Result.ts) | `IResult<T>` is the type you write in signatures |
| **Optimistic concurrency** | [`AggregateRoot.ts`](src/Architecture/Domain/AggregateRoot.ts) | the aggregate carries the version it was read at and never changes it; the repository stores version + 1 and refuses a stale one with `ConcurrencyConflict`, so of two writers who read the same version only the first wins — ADR 8 |
<!-- end generated -->

### Application layer

<!-- generated from conventions/concepts.yaml (application); edit the YAML, then run the conventions check with --write -->
| Concept | Canonical example | Notes |
| --- | --- | --- |
| Guard (authorization) | [`Guards.ts`](src/SharedKernel/Application/Guards.ts) | *who may call* is answered here; *what they may do to which object* is the aggregate's business |
| Base handler (guard, transaction, safety net) | [`CommandHandler.ts`](src/Architecture/Application/CommandHandler.ts) | a concrete handler only writes `execute()` |
| Execution context | [`ExecutionContext.ts`](src/Architecture/Application/ExecutionContext.ts) | who is calling, with which logger, bus and unit of work; `withTransaction`, `afterCommit` |
| Publish after commit | [`CommandHandler.ts`](src/Architecture/Application/CommandHandler.ts) | ADR 3 |
| Transactional outbox | [`Outbox.ts`](src/Architecture/Application/Outbox.ts) | the facts a transaction makes durable with the state they describe, relayed to the bus after the commit; a crash after the commit loses nothing, the next relay publishes what is pending (ADR 24) |
| Retry on conflict | [`CommandHandler.ts`](src/Architecture/Application/CommandHandler.ts) | a command refused by a concurrency conflict is re-read and re-decided by its handler in a new transaction, up to three times; the third conflict is the client's (ADR 25) |
| **Projection / read model** | [`OperationProjection.ts`](src/Contexts/Tracker/Application/Projections/OperationProjection.ts), [`OperationRecord.ts`](src/Contexts/Tracker/Application/ReadModel/OperationRecord.ts) | a context with no aggregate at all |
| Module (wiring) | [`Module.ts`](src/Architecture/Application/Module.ts) | plain data: which handler answers which command, query, event |
<!-- end generated -->

### Infrastructure layer

<!-- generated from conventions/concepts.yaml (infrastructure); edit the YAML, then run the conventions check with --write -->
| Concept | Canonical example | Notes |
| --- | --- | --- |
| Event bus | [`InMemoryEventBus.ts`](src/Architecture/Infrastructure/EventBus/InMemoryEventBus.ts) | the only bus implementation |
| Idempotent delivery (the inbox) | [`InMemoryEventBus.ts`](src/Architecture/Infrastructure/EventBus/InMemoryEventBus.ts) | a fact relayed from the outbox may reach the bus twice; the bus recognises a message it already delivered to a subscriber by the message's id and delivers it once (ADR 24) |
| Decorator (cross-cutting concern) | [`TrackedEventBus.ts`](src/Contexts/Tracker/Infrastructure/TrackedEventBus.ts) | tracking layered on any bus; neither the bus nor the handlers know |
| Unit of work | [`InMemoryUnitOfWork.ts`](src/Architecture/Infrastructure/UnitOfWork/InMemoryUnitOfWork.ts) |  |
| The "database" | [`InMemoryDataSource.ts`](src/Architecture/Infrastructure/DataSources/InMemoryDataSource.ts) | a `Map`; the ports are what a real adapter would implement |
<!-- end generated -->

### Presentation layer

<!-- generated from conventions/concepts.yaml (presentation); edit the YAML, then run the conventions check with --write -->
| Concept | Canonical example |
| --- | --- |
| Presenters (one use case, several formats) | [`Format.ts`](src/Architecture/Presentation/Format.ts) |
| Composition root | [`createApplication.ts`](src/Bootstrap/Fastify/createApplication.ts), [`Application.ts`](src/Architecture/Application/Application.ts), [`FastifyApplication.ts`](src/Bootstrap/Fastify/FastifyApplication.ts), [`application.ts`](src/Bootstrap/Fastify/application.ts) |
<!-- end generated -->

## Decisions

Why the architecture is the way it is, in the reference: [docs/adr](https://github.com/jgaNet/clean-ddd/tree/main/docs/adr).
Your own decisions go in [`docs/adr`](docs/adr/README.md), numbered from 1.

## Licence

- **The code** is free software under the GNU Affero General Public License, version 3 or any later version
  ([`LICENSE`](LICENSE), `AGPL-3.0-or-later`). Whoever runs a modified version as a service offers its users the source
  of that version.
- **The texts**, the documentation under [`docs`](docs) and the words of the site's pages, are under
  [Creative Commons Attribution-ShareAlike 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.fr) (`CC-BY-SA-4.0`):
  they may be shared and adapted, for any use, crediting Akoste (EXOSTIC) and sharing the adaptation under the same licence.
- **Not covered:** the name Akoste, its logos and the brand's drawings (`web/static/brand/`), which stay EXOSTIC's;
  the fonts, under their own licence ([`web/static/fonts/OFL.txt`](web/static/fonts/OFL.txt)); the plugin under `plugins/akoste`,
  under the MIT licence its manifest names; and what hosts and travellers publish (listings, photos, reviews, messages),
  which stays theirs, under the terms of use.
