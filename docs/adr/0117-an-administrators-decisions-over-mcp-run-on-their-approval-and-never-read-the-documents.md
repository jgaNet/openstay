# 117. An administrator's decisions over MCP run on their approval, under `moderation:*`, and the assistant never reads the documents

Date: 2026-12-06. Builds on ADR 100 (approvals), ADR 104 (delegation scopes), ADR 116 (`request_approval` under the operation's
scope) and feature 106 (verification documents).

## Context

Verifying a listing, refusing its verification request, reinstating a listing an upheld report suspended, and dismissing or
upholding a report were the administrators' page alone (`site/admin/`, the REST routes under `/admin`). An administrator who
works through an assistant had no way to read the queues or to decide there. Two things made the step more than a list of
tools: a decision engages the platform towards a host or a reporter, as a publication engages a host, and a verification
request carries documents (an identity document, a bill) that a person reads and that an assistant should not.

## Decision

- **Two delegation scopes, `moderation:read` and `moderation:write`**, published with the others (the resource metadata, the
  Auth0 API). The plugin's link does not ask for them: only an administrator does. A scope is a delegation, not a role — the
  handlers still refuse anyone who is not an administrator (Accounts decides who is, from `ADMIN_EMAILS`), with the scopes or
  without them.
- **The reads are L1 under `moderation:read`**: `list_verification_requests`, `get_listing_to_moderate` (a listing whatever its
  status, a suspended one included), `list_reports`, `get_report`. Each answers the digest an approval of a decision on the thing
  binds.
- **Each decision is L3 under `moderation:write` and runs on the administrator's approval** (ADR 100): `verify_listing`,
  `refuse_listing_verification`, `reinstate_listing`, `dismiss_report`, `uphold_report`. The handler uses the approval before
  its transaction, for the operation's name and the digest of the thing as it is now, and gives it back when the decision is
  refused. A verification request's digest binds its time and its documents; a reinstatement's, the listing's status; a report's,
  its subject, reason, details and status. A request decided, a document sent or a report closed since is a mismatch.
  `request_approval` is held to `moderation:write` for these operations (ADR 116).
- **The documents are never read over MCP.** No tool answers their bytes; the reads name them (kind, name, type, size) and answer
  `documentsPage`, the administrators' page where they are read, and the server's instructions tell the assistant to send the
  administrator there and to decide only on what they say they read.
- Moderation owns its `IApprovals` port, answered from Accounts as Listings', Booking's and Payments' are: a new consumer of the
  existing Accounts → Moderation relationship, whose reason now says so.
- REST stays the same surface: the bodies take an optional `approvalId`, the reads answer the digests, and
  `GET /admin/listings/{id}` answers the listing to moderate.

## Consequences

- An administrator can clear the queues from an assistant, one approval per decision, the person granting each on OpenStay's page.
- A host's assistant lent `moderation:*` reads and decides nothing: the handler refuses it by name.
- The documents' content never reaches a model; an assistant that is asked to read one has no tool for it.

## When to revisit

If administrators come to be many, with roles of their own, the scopes would say a role and the handlers' check would follow it.
If an approval comes to cover a batch of decisions, the digest would bind the batch.
