# 67. An upheld report is said once per subject, and each context changes what it keeps in its own words

## Context

Request 65 (`conventions/storms/upholding-reports.yaml`): an administrator upholds a report through the queue of request 64, and the
decision must change something: a listing is suspended by moderation, a review is removed, a message is hidden. Upholding closes every
open report of the subject (ADR 66), so one decision reaches each context once, whatever the number of reports it closes. Each of the
three contexts keeps a different thing: Listings the listing and whether it is offered, Reviews the review and the ratings, Messaging the
message and the conversation. An administrator reinstates a listing, which asks who the administrators are.

## Decision

- **Moderation says one fact per decision.** The behaviour `uphold()` records `ReportUpheld` on the case (ADR 66). A policy in Moderation,
  `ReportUpheldHandler` (`src/Contexts/Moderation/Application/Events/`), turns that domain event into the integration event
  `ReportUpheld` (SharedKernel, `ModerationIntegrationEvents.ts`) in a transaction of its own: its payload is the id of the report the
  administrator upheld (`reportId`), the kind of the subject (`message`, `review` or `listing`) and the id of the subject (`subjectId`).
  A decision on a subject is one event; a later report on an already upheld subject is open (ADR 66), and its own decision is one more
  event, which each consumer takes as it takes any fact told twice (at-least-once delivery). The payload carries no conversation: the
  case keeps none (ADR 66), and a message's consumer finds the conversation of the message it owns by `subjectId`.
- **Each context reads the fact in its own words.** Listings suspends the listing with `suspendedBy: moderation`, and a host's own
  suspension is left as it is. Reviews removes the review, its reply and its place in the ratings. Messaging hides the message from both
  parties and its attachments. Each reads the subject's id from the payload and changes only what it keeps; none of them reads Moderation's
  case or its tables.
- **Reinstating is Listings' decision.** An administrator reinstates a listing suspended by moderation through `ReinstateListing`, on
  Listings. Listings asks who the administrators are through a port it owns, `Administrators`, answered from Accounts' read model, as
  Moderation asks Accounts (ADR 58, ADR 66). A reinstatement of a listing not suspended by moderation is refused.
- **The links are declared before the code.** Moderation → Listings, Moderation → Reviews and Moderation → Messaging are declared in the
  context map as `integration-event` links with `published-language` and `anti-corruption-layer`, `planned` until the consumers carry them
  (ADR 58, ADR 63). The link Accounts → Listings gains the contract `Administrators`.

## Consequences

- Moderation's upheld decision is one aggregate and one rule, as closing was (ADR 66). A change to what upholding means for a subject is
  a change in the case; a change to what a listing, a review or a message does on the fact is a change in its own context.
- A consumer must be idempotent: a `ReportUpheld` told twice suspends, removes or hides once, and a second decision on a subject that is
  already upheld changes nothing it does not already hold.
- Moderation does not wait for its consumers. The consequences are visible after the outbox relay (ADR 11, ADR 13), not in the response
  to `POST /v1/admin/reports/{id}/uphold`, which answers `200 { id, status }` as before.
