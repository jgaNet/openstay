# 158. The transport limits requests, hardens what it answers, builds the MCP catalogue once and runs STDIO without background work

## Context

An audit of the HTTP transport, the MCP channel and the deployment (December 2026) found that `POST /mcp` rebuilt and
recompiled the whole MCP server (validators, projectors, view HTML) on every request; that no route was rate limited, sign-in
and password reset included; that no response carried `X-Content-Type-Options`, a referrer policy or a framing policy; that a
5xx answered the exception's message and the HTMX branch echoed it unescaped; that any `x-trace-id` a client sent was logged and
answered back; that the STDIO MCP server migrated the database and ran the jobs, the relay, the notices and the demo marking
like the web server; that `start_acting_as` ran without the administrator's approval and an acting session applied to every
token of the administrator; and that the cluster had no network policy, containers ran with their defaults and CI used
third-party actions by mutable tag.

## Decision

- **Rate limits are the transport's.** `@fastify/rate-limit` is registered by `FastifyApplication`, after authentication, with
  buckets the Bootstrap declares (`rateLimits.ts`): a generous default per address or per signed-in account, stricter buckets on
  sign-in, sign-up, password reset, email codes, two-factor, the anonymous photo-upload link, `/oauth/token`,
  `/oauth/interaction/*` and `POST /mcp`; the payment and channel-manager webhooks are not limited. A limit answers 429 with
  `Retry-After`. Contexts' route files declare nothing: the limits are a property of the edge. The client address is trusted from
  `X-Forwarded-For` only as far as `TRUST_PROXY` says (unset: not trusted; `1` in production behind ingress-nginx);
  `RATE_LIMITS=off` turns them off, for the tests only. The counters are in the database, shared by every instance (ADR 159).
- **Every answer is hardened.** `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY` and
  `Content-Security-Policy: frame-ancestors 'none'` are set on the raw response, so hijacked replies (MCP, OIDC) carry them.
  HSTS is left to the ingress, which sets it.
- **A 5xx says nothing of the server.** It is logged with its trace id and answered `{ error: 'InternalServerError', message,
  traceId }`; the HTMX branch escapes what it shows. A client's `x-trace-id` is kept only when it is 1 to 64 letters, digits or
  hyphens; otherwise a new id is made. The trace id is Fastify's request id, given to the execution context and the MCP server.
- **The MCP catalogue is built once.** `McpCatalogue` validates the exposures, compiles every tool's validators and projector
  and loads every view once, when the transport starts; a request builds only the server bound to its caller.
- **STDIO runs no background work.** `createApplication({ background: false })` attaches to a database another process
  migrated (`PostgresDatabase.attach()`, a change to the building blocks: it sets the search path to the declared schemas and
  creates nothing) and starts no job, relay, notice sender, demo marking or welcome. The web server's default is unchanged.
- **Acting as an account runs on the administrator's approval** (ADR 100, ADR 119): `StartActingAs` is approval-required at L3,
  bound to a digest of the account found by `find_account_by_email`; Accounts runs it on `ApprovalGranted`. An acting session
  started over MCP applies only to the assistant (OAuth client) whose approval started it; any other token of the administrator
  stays the administrator. The approval tools run as the administrator during a session, so it can be read and ended.
  `wait_for_approval` holds at most three long waits per caller; past that it answers the approval as it stands.
- **The cluster and CI.** Network policies deny by default and allow ingress-nginx → api, api → postgres, api → the internet
  (not private ranges) and DNS; containers run as non-root, without privilege escalation, with every capability dropped (the
  api with a read-only root filesystem and an `emptyDir` for `/tmp`); the deployer's Role updates named objects and creates
  only config maps. Third-party actions are pinned by commit; `:latest` is pushed from `main` only; `.mcp.json` pins its package.

## Consequences

- Brute force on sign-in, codes and reset is slowed per address and per account; assistants behind one address share the
  anonymous MCP and `/oauth/token` buckets. Limits are counted in the database (ADR 159): a restart forgets nothing and more than
  one replica counts in the same rows.
- Behind a load balancer that hides the client's address, every request counts against one address: ingress-nginx must see the
  client (`externalTrafficPolicy: Local` or the PROXY protocol).
- What the deployer may no longer create (a network policy, a new object) is applied once by an administrator.
- `confirm_arrival` and `waive_deposit` stay at L2 without approval; making them approval-required needs a digest of the
  arrival and of the deposit, owed by Booking and Payments.
