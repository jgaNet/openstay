# 154. Akoste grows into experiences, trips, tickets and access as four contexts of the same application

## Context

On 15 December 2026 the owner handed over a strategic brief, « STORM — Akoste 2.0 », that widens Akoste from stays to an
ecosystem: discover experiences around a stay, plan a trip with others, book activities and events, keep tickets and rights in
the passport, and let organisers check them at the door — still with no commission taken by Akoste. The brief names sixteen
candidate bounded contexts and asks that they be validated, avoiding fragmentation and microservices. The Milestone 0 dossier
([`docs/strategy/akoste-2-milestone-0.md`](../strategy/akoste-2-milestone-0.md)) audited the tree and proposed a target; the
owner validated it the same day.

## Decision

- **Four new contexts, in the same modular monolith**, each with its own wiring, tables and storms:
  - **Experiences** — what can be done somewhere: an experience, its occurrences, its publication, its provenance (ADR 155).
  - **Trips** — a trip, its participants, its schedule, and the discovery sessions and votes that feed it (ADR 156).
  - **Tickets** — capacity per occurrence, holds and ticket orders, apart from Booking's nights (ADR 157).
  - **Access** — protected resources, their policy and the access grants, from issue to consumption and revocation (ADR 158, 159).
- **No new context for the rest.** The passport, identity verification (later) and organisations stay in **Accounts**, where
  they already live (ADR 160 for the roles); the passport's wallet is a query composed through ports, not a wider aggregate.
  External ingestion is a provenance of an experience, in Experiences. Payments stays the one context that moves money.
- **Each context and each relationship is declared before its code**: in the binding and the domain map, a relationship
  not yet carried declared `planned` (CTX-MAP-DECLARED), each milestone opened by a storm (ADR 22 of the reference).
- **Delivery order**: the first product is « Explore La Rochelle » — Experiences, then discovery, then trips (milestones 1 to 3
  of the brief); Access (milestone 5) next, usable alone by an organiser who keeps their own ticketing; Tickets and payment of
  tickets after (milestone 6).
- **A product evolution, not a benchmark request.** `docs/brief.md` stays the benchmark's source as it was handed over; Akoste 2.0
  is decided here, in ADRs and storms, and is not written as numbered requests of the clean-ddd benchmark.

## Consequences

- No new service to deploy; the same bus, outbox, clock, approval and MCP machinery carry the new contexts.
- Discovery living inside Trips means a discovery session needs a signed-in account; extracting it later is a move, not a
  rewrite, if anonymous discovery is wanted.
- Booking and Payments, the most exacting contexts, are not touched before milestone 6.
