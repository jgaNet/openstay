# 111. The execution context names the client acting for the caller

Date: 2026-11-29. **Implemented**; proposed for the maintainer. Completes ADR 104 (the audit names the agent) for ADR 100 (the
approval); a change of the building blocks.

## Context

ADR 104 decided that the engaging operations' approvals record which client asked for them, so that the person reads on
their page who is asking — their assistant, by name — and not only what. The transport knows the client: the session
carries it, the audit line names it. The handler that makes the approval (`RequestApproval`, Accounts) does not: it reads
the caller from `ExecutionContext.auth`, which carries a subject and a role and nothing else, and the building blocks are
not a feature's to change. The approval was therefore made without its asker.

`ExecutionContext` carries what exists per request and nothing else (ARCH-EXECUTION-CONTEXT): who is calling, the
trace, the transaction, the bus, the logger. The client acting for the caller exists per request — it is who is calling,
as much as the subject is — and nowhere else.

## Decision

- **`ExecutionContext.auth` names the client when one acts for the subject**: `clientId`, and `clientName` when the
  client gave one at initialisation, beside `subjectId` and `role`; absent when the person calls themselves, over the
  web or over STDIO. A reaction's context carries them on, as it carries the caller.
- **The transport fills it, nothing else.** The MCP server builds the call's context from the session: the caller its
  token names and the agent the session holds (ADR 104). The HTTP API refuses delegated tokens (ADR 104), so its
  contexts carry no client; nothing in a context says more than the token proved.
- **The approval records who asked.** `Approval.request()` keeps the client (`clientId`, `clientName`, both null when
  the person asked), `ApprovalRequested` carries the client's id, the person reads `client` on each approval
  (`GET /v1/accounts/me/approvals`), so the page can say "Claude asks you to approve…". Nothing decides on it: the
  handler that uses an approval asks for the account, the operation and the digest, as before; a client is a fact
  recorded, not a right.

## Consequences

- `ExecutionContext` is one of the mechanics the reference ships; this application's copy now says more of who is
  calling than the reference's. The reference may take the same line (its `auth` stays a plain record of strings, and
  which clients exist is no more the mechanics' business than which roles are), or this stays a divergence the
  binding documents.
- A handler may now record the client on what it makes, as the approval does; none decides by it. A rule that would
  depend on which client asked is a rule of the domain, decided in a storm, not a check at the transport.
- The approvals table gains two nullable columns; approvals made before read `client: null`.

## When to revisit

If a second transport lets clients act for a person (the API served to agents, phase 5), it fills the same two fields
from its own token, and nothing else changes.
