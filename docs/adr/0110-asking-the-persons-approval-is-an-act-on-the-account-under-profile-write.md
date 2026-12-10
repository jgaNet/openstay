# 110. Asking the person's approval is an act on the account, under `profile:write`

Date: 2026-11-29. **Implemented**; proposed for the maintainer. Amends ADR 104 (the scopes) for ADR 100 (the approval).
**Superseded for `request_approval` by [ADR 116](0116-asking-the-persons-approval-needs-the-scope-of-the-operation-approved.md)**: asking needs the scope of the operation approved.

## Context

ADR 104 names nine scopes, one `:read` and one `:write` per part of what a person may lend, and `profile:read` alone for
the account. ADR 100 exposes `request_approval`, the one tool every engaging operation starts with, whatever the part it
belongs to: a booking (`booking:write`), a listing (`accommodation:write`), a refund or the bank details (`payment:write`).
Its fragment had to name a `:write` scope, as every L2 operation must, and named `booking:write`, the first part the
approval was built for.

That made a host's agent, lent `payment:write` to set where the money goes, need `booking:write` to ask the person's
approval of it — a scope that also lets it quote, hold and request stays. The scope asked was not the scope meant.

## Decision

- **`profile:write` joins the scopes**: the account's own things an agent may ask of the person. Today that is one thing,
  asking for an approval (`RequestApproval`, Accounts). The account's own operations (terms, trader information,
  organisations, email, two-factor, closing, revoking an agent) stay on the web, as ADR 104 says: `profile:write` lends
  none of them, and no fragment names it for them.
- **`request_approval` is under `profile:write`** and under no other scope: an approval is a fact of Accounts, about the
  account, whatever the operation it is for. The operation then approved keeps its own scope, which the agent needs too.
- **The list is published as before** (the resource metadata, the Auth0 API's scopes, the default grant): ten scopes.

## Consequences

- An agent that does an engaging operation holds the part's `:write` and `profile:write`; a client that asked for the
  nine scopes before asks for the tenth, and the person consents to it on the provider's page.
- The tenant is configured again (`deployments/auth0/configure-tenant.mjs`), which adds the scope to the API and to the
  default grant; nothing else changes there.
- ADR 104's wording "`profile:read`" for the account becomes "`profile:read`, `profile:write`"; its rule for the levels
  holds: `request_approval` is L2, a write, under a `:write`.

## When to revisit

If a second act on the account is lent to agents (closing it, changing its email), `profile:write` is where it goes, and
the question becomes whether one scope for the account is still few enough.
