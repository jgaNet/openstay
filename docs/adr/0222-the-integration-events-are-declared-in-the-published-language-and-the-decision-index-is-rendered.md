# 222. The integration events are declared in the published language, and the decision index is rendered from the records

## Context

OpenStay was built on clean-ddd before the reference had a published language (its ADR 44). Its guide lists
CTX-PUBLISHED-LANGUAGE among the rules it says are enforced. Its contexts publish 93 integration events, yet there was
no `conventions/integration-events.yaml`, so the conventions check held none of them. A field added to
`BookingConfirmed` (`timeZone`, ADR 165) went unchecked, and a field removed would have gone unchecked too.

The decision index was a table written by hand:

- Two parallel branches each wrote an ADR 163, and the collision surfaced only as a merge conflict.
- The index changed in almost every merge.
- Rows had been appended in two places, and 16 records were missing from it.

clean-ddd now holds both (its ADRs 50, 51 and 52, pull request #141). A tree that publishes must declare its published
language. The decision records each carry a number of their own, and the index is rendered from them.

## Decision

- **The published language is drafted from the tree** (`yarn architecture register published-language --write`): each
  event the code publishes, its publisher and its payload as it is today, as version 1. The check holds every payload
  to that version from now on, and the gate refuses a merged version changed in place, unless the change is an added
  optional field.
- **`AdministratorDecided` lists its nine publishers** (Accounts, Listings, Messaging, Moderation, Payments, Pricing,
  Regulations, Support, Sustainability). It is the audit journal each of them feeds and Backoffice reads (ADR 70). One
  payload, kept by all nine, is what Backoffice relies on (ADR 52 of the reference).
- **The decision index is rendered** between its markers, from each record's heading. `yarn architecture adr new
  "<the decision>"` writes the next record and updates the index.
- The tooling is the one of clean-ddd's pull request #141, vendored as `vendor/clean-ddd-3.3.0-pr141.tgz`, until that
  version is published.

## Consequences

- Every row of the index is now the record's heading. The longer summaries that some rows carried beyond their heading
  are gone, and the 16 missing records are listed.
- A new integration event is declared in the published language before the code publishes it. A breaking change to a
  payload is a new version. A feature may make either change: the feature mode allows the file.
- Events that announce a thing (DOMAIN-IDENTITY) do not yet say which one (`announces`). Adding it is the next step,
  event by event.
- The rule register (DOMAIN-RULE-NAMED) is not adopted. Its draft names 621 refusals, each needing a statement, an
  origin and a test.

## When to revisit

When clean-ddd publishes the version of pull request #141, replace the vendored archive with it. Revisit the rule
register when there is time to write its rules, context by context.
