# 74. A claim after a stay is opened, answered and decided in Support, and its decision is one audit entry

## Context

Request 71 (`conventions/storms/claims.yaml`): something went wrong during a stay that took place, and either side asks for amends. The other
side answers once, and an administrator decides once. Nothing in the existing contexts owns that conversation: Reviews keeps what each side says
of the other, Messaging keeps the talk before a booking, and Payments keeps the money. A claim is a conversation and a decision before it is money,
so it needs a home of its own (the storm's first hot spot, V6).

## Decision

A new context, Support, keeps the claims. It asks Booking whether a stay took place and which side the asking account is on, through the port
`IStays` it owns; the port is answered from Booking's read model, as Reviews asks Booking (ADR 59). "Host side" is the listing's host or a manager
or owner of its organisation, so Booking's `StayFacts` gains `hostSide`, computed by the same adapter that computes `mayRead`. Support asks Accounts
whether the caller is an administrator, through the port `IAdministrators` it owns (ADR 58).

- A claim is one aggregate, born with its id when it is opened. Its side (`traveller` or `host`) is the side of the account that opened it; an account
  on both sides cannot open one. The answer is the other side's, once; a decision is an administrator's, once, and moves no money.
- At most one undecided claim per booking. The handler checks it through the repository, and the database holds it too: a partial unique index on the
  booking for the claims not decided, so two openings at once leave one claim.
- A decision publishes `ClaimDecided`, and a policy on it publishes `AdministratorDecided` with the action `claim-decided`, the claim's id as the
  subject, the administrator and the note. Backoffice writes one audit entry for it (ADR 70). The action is added to the shared kernel's list, so
  Backoffice still takes a string it does not know, as before.
- Reading: the traveller, anyone who may read the booking as its host side, and the administrators read a claim. Anyone else gets `404`, and the
  administrators' queue, the claims open or answered oldest first, is `403` to anyone else.
- Time is the clock's, as every context takes it (ADR 59). The window is the 14 days after the check-out, the same window as a review's.

## Consequences

- The Stays contract gains one field (`hostSide`); Reviews ignores it, and Booking's own queries are unchanged.
- The relationships Booking → Support and Accounts → Support are carried by the adapters Support owns; Support → Backoffice is carried by the policy.
- A claim's money is a later request: a decision does not move it, and Payments does not read Support.
