# 70. Every administrator decision is one audit entry, kept by Backoffice and never changed

## Context

Request 67 (`conventions/storms/audit-log.yaml`): when an administrator suspends someone or removes a review, the person concerned asks why, and
who decided. Each decision must be written down, and nothing written is ever changed. Four contexts take administrators' decisions: Moderation
(report dismissed, report upheld), Accounts (account suspended, account reinstated) and Listings (listing reinstated, by moderation). Each of
them is the owner of its decision, so the log cannot be written by any one of them without the others knowing its shape.

## Decision

A new context, Backoffice, keeps the audit log (the storm's first hot spot). Every context that takes an administrator's decision publishes the
integration event `AdministratorDecided` from the shared kernel, carrying `action`, `subjectId`, `adminId`, `note` (`null` for a decision that
takes none) and `at`; Backoffice reads it through an anti-corruption handler and writes one `AuditEntry` for it (the storm's second hot spot).
The entry's id is born in Backoffice, when the entry is written, and the event carries the subject's id, not the entry's.

- The write is the decision's: the decision publishes the event through its outbox with the state it changes (ADR 11, the outbox), so an entry
  exists for a decision that was taken and for no other, and a crash between the two is covered by the relay.
- Once per decision: the reaction runs in its own transaction and the base handler keeps each message once (`EventHandler`), so a fact
  delivered twice is written once. One announcement is one decision, and a decision that is refused publishes nothing and writes nothing.
- An entry is never changed or removed: Backoffice has no route and no command that changes an entry, and its table has no update and no delete.
- Reading is the administrators': `GET /v1/admin/audit?subjectId=` answers the entries about one subject, the oldest first. The administrators are
  Accounts' fact, asked through the port `IAdministrators`, answered from Accounts' read model (ADR 58, ADR 41). Anyone else gets `403`.
- The `action` is a string, not a list in Backoffice: the actions are the publishing contexts' words, and a later request adds one without
  changing Backoffice. Backoffice refuses only an entry that names no administrator, action, subject or a time that is not one.

The relationships are declared in the domain map: the three integration events as `planned` until the publishing contexts carry them, and the
administrators' port as carried by the adapter Backoffice owns.

## Consequences

- An administrator decision that another context takes later is one more publisher of the same event, and one more row kept here.
- A consumer of the audit log reads a subject's history; it does not read the other contexts' tables.
- The event carries what Backoffice needs as it was at the decision (who, what, why, when), so Backoffice does not read the deciding context back.
