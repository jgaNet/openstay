# 104. An agent acts under a delegation the person grants, reads and revokes, held by scopes at the transport

Date: 2026-11-28. **Implemented**; proposed for the maintainer. The brief's §10 (scopes, revocation, delegated permissions, audit)
and §9 (the risk levels). Depends on ADR 103; ADR 100 (the approval) sits above it for the engaging operations. Amended by
ADR 110: `profile:write` joins the scopes, for asking the person's approval; and by ADR 112: an agent starts a payment on
the person's approval, the person paying at the provider. Amended by ADR 137: the consent is given on OpenStay, and the
delegation is made when it is given; and by ADR 138: the person's consent grants a revoked access anew.

## Context

A person who connects an assistant to OpenStay lends it a part of what they may do: read their bookings, quote a stay,
message a host, and not pay, not publish, not close the account. OAuth carries that as scopes the person consents to
at the provider (ADR 103). But a scope in a token is a claim about what was granted, not a fact OpenStay keeps: the
person must see, on OpenStay, which assistants act for them, since when, with what, and must be able to stop one at
once — whatever the provider still thinks; and every call an assistant makes must be attributable to it in the audit.

Today OpenStay has roles and no scopes; the contract's rule is that the transport refuses a missing caller and the
aggregate decides what a caller may do (API-CALLER-AT-TRANSPORT). The delegation must fit between the two without
changing either.

## Decision

- **The scopes are OpenStay's, few, and named for the brief:** `accommodation:read`, `accommodation:write`,
  `booking:read`, `booking:write`, `payment:read`, `payment:write`, `message:read`, `message:write`,
  `profile:read`. An exposure fragment (ADR 101) names the scopes its operation needs; a public read (L0) needs
  none; a personal read (L1) needs the `:read` scope of its context; a write (L2 and above) the `:write`; an engaging
  operation (L3, L4) needs its scope and an approval (ADR 100). The list is published in the resource metadata.
- **The transport holds the scopes; the handler holds the caller.** A tool call with a token lacking a scope the
  fragment names is refused before anything is published: the contract's `403` for a signed-in caller the rule
  refuses, as a structured refusal `InsufficientScope` naming the scope wanted, and, at the HTTP layer, the
  `WWW-Authenticate: Bearer error="insufficient_scope", scope="…"` the specification asks so that a client can step
  up. The handler then runs as for any signed-in caller: it asks the caller's id and the aggregate decides what that
  person may do; a scope never widens what the person themselves may not.
- **A delegation is a fact of Accounts: `AgentAccess`.** The first call of a (account, client) pair creates it —
  the client's id and the name its metadata document gives, the scopes seen, `grantedAt`, `lastUsedAt`; each later
  call updates `lastUsedAt` and the widest scopes seen. The person reads their delegations (`GET
  /accounts/me/agents`) and revokes one (`POST /accounts/me/agents/{id}/revoke`, a command of Accounts, L2 from the
  web, never exposed to an agent): from then on every call of that pair is refused (`AccessRevoked`, 401) before
  anything is published, however valid the token still is. OpenStay also asks the provider to revoke the client's
  grant where it offers an endpoint, best effort; OpenStay's own fact is what decides.
- **A revocation is immediate and checked on every call**, through a port the transport owns (`IDelegations.standing(
  accountId, clientId) → granted | revoked | none`), answered over Accounts' read model. No cache in the transport:
  a revoked assistant is stopped on its next call, and that is the promise the page makes.
- **The audit names the agent.** The transport's log of every call (ADR 99) carries the client id beside the caller,
  the trace, the tool and the outcome; the engaging operations' approvals (ADR 100) record which client asked for
  them; an `AgentAccess` revoked records who revoked it and when, as a domain event (`AgentAccessRevoked`), which the
  Backoffice audit takes up as it takes the administrators' decisions.
- **Risk levels, as the brief's table, held in the fragment and checked by the exposure check (ADR 101):** L0 open
  to anyone; L1 a signed-in caller with the `:read` scope; L2 the `:write` scope; L3 and L4 the `:write` scope and
  `approval: required`. A fragment that puts a write at L1, or an L3 without approval, fails the check; the brief's
  "renforcée" for L4 is the approval's expiry made shorter and the digest made of more fields, decided in ADR 100's
  table per operation.

## Consequences

- One aggregate in Accounts (`AgentAccess`), two commands (`RevokeAgentAccess` by the person, the first-use creation
  by the transport's adapter through a command of Accounts), one query, one page; one port the transport owns; a
  scope list in the fragments and in the metadata. No handler changes.
- A token's scopes and OpenStay's delegation are two things: the token says what the provider granted, the
  delegation what OpenStay still allows. Both must agree for a call to run; either can stop it.
- A scope per context keeps the list short and the consent screen readable; it also means an assistant allowed to
  write bookings may quote, hold and request a booking, and still needs the person's approval to confirm one
  (ADR 100): the scope is the ceiling, the approval the act.
- A cost: one read of the delegation per call. It is one indexed row; if it ever shows in the latency, the remedy
  is a short-lived cache keyed by the token's `jti`, never longer than a minute, and said here.

## When to revisit

- When a person wants to lend an assistant less than a scope (one listing, one booking): the delegation then
  carries a restriction the transport checks, and the handler still decides; the fragment's `security` block gains
  a `restrictable` word.
- When an assistant acts for an organisation rather than a person (ADR 26, ADR 27): the delegation is the
  organisation's, granted by an owner, and the member's permissions apply through the ports that already read them.
- When the provider can push revocations (a back-channel event): OpenStay's fact is set from it as well as from the
  page, and the best-effort call the other way becomes two-way.
