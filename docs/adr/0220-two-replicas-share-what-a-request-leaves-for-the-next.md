# 220. Two replicas share, in PostgreSQL, what a request leaves for the next

Date: 2026-12-23. **Accepted**, by the maintainer, who validated the production hardening plan and its phase G (PR 16: two
replicas, a rolling update, a failure test), and chose 2 copies of the API within 100 PostgreSQL connections, and a disruption
budget whose access the maintainer applies once.

## Context

The API ran as one replica, updated by `Recreate`: every deploy stopped it before the next started, and a node lost stopped the
service. ADR 182 (the sweeps run where the leader lock is held), ADR 184 (each replica relays the outbox entries it claims) and
ADR 217/218 (write transactions lock what they decide about) made a second replica safe for the writes. An audit of what one
process kept for the next request found what a second one would break:

- the **second factor of a sign-in**: the email and the password of the first step, held in the process's memory for the step
  that sends the code alone (ADR 137). Reaching the other replica, that step asked for the password again;
- the **expiry a Checkout Session was first asked with** under its key (ADR 199), in the process's memory: asked again on the
  other replica, the key carried another expiry, Stripe answered `idempotency_error`, and the key's walk opened a second payment
  page while the first was still payable;
- the **operation a 202 names**, stored after the 202 was answered: the client's next request, on the other replica, could find no
  operation (an anonymous caller is then told 401, a signed-in one 404);
- **what an assistant's client said of the views** at its initialisation (ADR 217), in the process's memory: the other replica
  listed it the tools it said it does not render;
- a **destructive migration** (ADR 209) run by the new replica while an old one still serves, reading what it removes.

Everything else a request leaves is in PostgreSQL already: the OAuth records, the rate limits and attempt counters, the inbox,
the outbox, the provider requests, the photo upload links. The MCP transport keeps no session (ADR 105).

## Decision

- **What a request leaves for the next is in PostgreSQL, never in one process.**
  - The pending second factor is held in `oauth_pending_sign_ins`, sealed with AES-256-GCM under a key derived from the
    authorization server's signing key (configuration, never stored), the interaction's uid as its associated data, for 5
    minutes: the database alone opens none.
  - The Checkout expiry of a key is kept beside the provider requests' journal (`provider_checkout_expiries`), the first asking
    winning in one statement, on a connection of its own.
  - What each client said of the views is kept by its OAuth client id (`mcp_client_views`); the transport reads it again
    before each request and waits for an initialisation's to be stored before it answers.
- **A 202 waits for its operation's first record** (`EventBus.recorded()`), after the command itself is stored (ADR 219): the operation is found on whichever replica the client
  reaches next. The record is written on a connection of its own, outside the write turn, and never goes back to an earlier
  status (#250), so it waits behind no write.
- **A destructive migration runs only when no other replica serves.** A replica serves from its first jobs tick, on its
  leadership's connection, named `akoste-serving`. The migration counts them and is refused while one is. The new replica then
  does not start and the old ones keep serving. Its deploy stops every replica first (the k8s README).
- **Two replicas, updated one at a time**: `RollingUpdate` with `maxSurge: 1` and `maxUnavailable: 0`, a `PodDisruptionBudget`
  of `minAvailable: 1`, spread over the nodes when there are several (`ScheduleAnyway`).

## Consequences

- One replica answers through a deploy and a node drain; a replica lost leaves the other to lead the sweeps (ADR 182) and relay
  the outbox (ADR 184).
- Each replica opens 11 connections (its pool of 10, its leadership): 33 during an update, of PostgreSQL's 100 (12 and 36 since ADR
  221, which adds the connection each listens on).
- **Per replica, by design.**
  - The caches stay per replica: the timetable, the regions, the pictures, the providers' tokens. They are read again on their
    own schedule.
  - The cap of three `wait_for_approval` per caller is per replica: three on each.
- The deploy's account may change the disruption budget, never create it: an administrator applies the access and the overlay
  once, before the first deploy with two replicas.
- Held by tests:
  - `two-replicas.e2e.spec.ts` runs two whole applications on one database. An operation accepted on one is found on the other at
    once. An account made on one signs in on the other. The leader stops with a command just accepted, and the other replica takes
    the lead, ends the command and answers what follows.
  - `pendingSignIns.spec.ts`, the provider requests' spec, `PostgresMcpClientViews.spec.ts`, `TrackedEventBus.spec.ts` and the
    migrations' spec hold each piece.
- Not done here: two token requests with the same authorization code on two replicas may both succeed (the code's consumption is
  not conditional), as two on one process already could. It is the security campaign's (PR 17).
