# 143. The contract is brought to clean-ddd 3.2, and OpenStay's one clock is held by the linter

Date: 2026-12-10. **Accepted**, by the maintainer, as part of the fixes of the review of 9 December 2026. Builds on ADR 59 (OpenStay's
date is the machine's time plus `CLOCK_OFFSET_DAYS`).

## Context

The tooling OpenStay vendors (`vendor/clean-ddd-3.2.0.tgz`) is the reference's current build, byte for byte; the contract OpenStay
carries (`conventions/architecture.yaml`, `conventions/concepts.yaml`) was not. It was the one `create` wrote before four rules joined it:
DOMAIN-ONE-CLOCK (an application has one now, passed from the wiring), API-CALLER-AT-TRANSPORT (a command answered 202 needs a caller,
refused with 401 in one helper), CTX-PUBLISHED-LANGUAGE (every integration event declared once, versioned) and DOMAIN-RULE-NAMED (every
refusal named in a rule register). OpenStay's guide already said what the first says, in its own words ("OpenStay's now"), and the
domain's time defaults were removed in the same review; nothing held it.

## Decision

- **The contract is the one `clean-ddd create` writes today**: `architecture.yaml` and `concepts.yaml` are replaced by it, and the
  documents rendered from it (`yarn conventions:write`). The four rules are stated in the README and the guide.
- **DOMAIN-ONE-CLOCK is held**, as in the reference:
  - the building blocks carry `Clock` (`@Architecture/Application`) and the one place that reads the machine's time, `systemClock`
    (`@Architecture/Infrastructure/Clock/SystemClock`); the shared kernel's `Clock` is that type, and `openStayClock(offset, machine)` is
    built on the clock it is given;
  - the wiring passes OpenStay's clock to the bus (an operation's `createdAt` and `finishedAt`) and `systemClock` where the machine's
    time is meant: two-factor codes, a provider's webhook signature age, the storage's signed addresses, the authorization server's
    records;
  - a duration is measured with `performance.now()`, which is no time of day;
  - the linter refuses `new Date()` and `Date.now()` everywhere in `src` but the system clock and the tests (`eslint.config.js`).
- **API-CALLER-AT-TRANSPORT is stated, not yet held by the linter.** OpenStay's routes already answer a command through
  `reply.acceptCommand`, which refuses a missing caller with 401 before anything is published; two controllers publish on the bus
  themselves, for commands answered at once and anyone may ask for: the sign-in (which needs the tracked operation and the transaction
  the bus gives) and the provider's webhooks (which wait for each reaction to settle before answering the provider). The reference's
  linter block refuses any publication from a Presentation file; adopting it means giving those two a way to run a command at once
  through the bus, which is a change of the building blocks of its own.
- **CTX-PUBLISHED-LANGUAGE and DOMAIN-RULE-NAMED are stated, and hold nothing yet**: OpenStay has no published language
  (`conventions/integration-events.yaml`) and no rule register (`conventions/rules.yaml`); the check holds each once the file exists.

## Consequences

- A `new Date()` in a handler, an adapter or the domain is refused by `yarn lint`, with the rule's id.
- Every in-process bus is constructed with a clock (the tests pass one).
- Owed, each a change of its own: the sign-in and the webhooks answered through a helper of the transport, then the reference's
  API-CALLER-AT-TRANSPORT block in `eslint.config.js`; the published language of OpenStay's integration events; a rule register.
