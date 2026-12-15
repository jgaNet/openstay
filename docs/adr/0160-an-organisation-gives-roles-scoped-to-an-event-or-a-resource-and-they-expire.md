# 160. An organisation gives roles scoped to an event or a resource, and they expire

## Context

An organisation today has an owner and members who are `manager` or `viewer` of its listings. The brief asks for event
managers, access managers and access controllers, scoped to a resource or an event, delegated, expiring and audited, with
isolation between organisations.

## Decision

- The `Organisation` aggregate (Accounts) keeps its owner and its listing permissions unchanged, and gains **scoped roles**:
  `event_manager`, `access_manager`, `access_controller`, each given on a scope (every experience or resource of the
  organisation, one experience, one resource) and optionally until a date.
- Granting, revoking and expiring a role are facts of the organisation; who may act on what is answered to other contexts by
  a port they own, over Accounts' read model (no other context reads an organisation's members directly).
- **A controller verifies only the resources of their scope**; outside it, they are refused (403) before any grant is read.
- Every query of Experiences, Tickets and Access filters by the caller's organisations; a test per context holds the
  isolation between two organisations.

## Consequences

- An organiser who acts alone needs no organisation; one who hires controllers for a weekend gives them a role that expires
  on Monday.
- Technical accounts and partner API keys (milestone 10) are decided later.
