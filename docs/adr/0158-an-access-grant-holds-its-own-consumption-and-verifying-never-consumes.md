# 158. An access grant holds its own consumption, verifying never consumes, and an unverifiable state is refused

## Context

The brief asks for a universal access system — resources, policies, grants, presentation, verification, consumption,
revocation — independent of what is protected, with no double consumption, explainable decisions and no language model
deciding. The critical invariant is decided at the door, under load.

## Decision

- **`AccessResource`** (in Access) is a protected thing owned by an account or an organisation, with its access points and its
  **policy**: a value made of conditions from a closed list (valid grant, validity period, usage limit, zone, minimum age
  attested, invitation, confirmed booking). No arbitrary code in a policy.
- **`AccessGrant`** is one right of one holder to one resource: its source (a confirmed ticket order or stay, an invitation, a
  manual grant, an outside ticket), its validity, its usage limit, its usages and its state (`pending`, `active`,
  `suspended`, `consumed`, `expired`, `revoked`). It is issued once per source, holder and resource, so a fact delivered
  twice issues nothing more.
- **Verifying and consuming are two operations.** `VerifyAccessPresentation` answers a decision (`AccessGranted`,
  `AccessDenied`, `AdditionalVerificationRequired`, `AccessAlreadyConsumed`, `AccessExpired`, `AccessRevoked`,
  `VerificationUnavailable`) and changes nothing; `ConsumeAccessGrant` records a usage. Of two controllers consuming the same
  single-use grant, the optimistic write lets one win; the other is answered `AccessAlreadyConsumed`.
- **The decision is a pure domain service** over the grant, the policy and the clock; it is explained by the condition that
  refused.
- **An unverifiable state is a refusal**: when the grant or its revocation cannot be read reliably, the answer is
  `VerificationUnavailable`, never a grant; the organiser's fallback is theirs and is logged.
- A cancelled source revokes its grants (a policy on the cancellation); a failed payment never issues an active grant.

## Consequences

- Access can be used alone, with grants issued manually or from an outside ticketing, before Tickets exists.
- Offline verification is out of the first version and comes later with its documented limits.
