# 0041. Disputes: a state of the payment that holds its payout

## Context

A traveller's bank may take a payment back: the traveller disputes it (request 39 of the J4 session, `disputes.yaml`). The provider
says so by webhook: `dispute.created` with `{ id, payment, amount }`, and `dispute.closed` with the same plus `outcome`, `won` or
`lost`. The host's payout (docs/adr/0035-payouts-once-per-booking.md) must not be made while the dispute is open, and a lost dispute
must leave the host paid nothing more for the booking, shown on the host's statement (docs/adr/0037-the-host-statement.md).

The storm decided where the hold lives: as a state of the payment the payout sweep reads. Dispute is a word of the Payments context,
which already believes the provider and only the provider (docs/adr/0027-the-j4-session-payments-and-pricing.md), so no context and no
relationship between contexts is added.

## Decision

- **The dispute is a state of the Payment.** A paid payment may carry one dispute: the provider's id for it, the disputed amount in
  cents, and how it closed (`won` or `lost`, null while open). `payoutFor` returns nothing while `payoutHeld()` is true: the dispute is
  open, or it was lost. The payout sweep reads that state twice: when it opens a booking's payout, and before it asks the provider for
  a payout already owed (a payout opened before the dispute, and not yet made, is held too).
- **Two events, recorded by the aggregate:** `DisputeOpened` (the payment is disputed) and `DisputeClosed` (won or lost, with the host
  and the moment the provider gave). A won dispute leaves the payout as it was.
- **A dispute on a booking already paid out changes no payout.** The payout is a separate fact made by the sweep; a dispute only holds
  what is not yet made. A lost dispute on a booking already paid out still shows on the statement.
- **A lost dispute is one statement line,** `dispute`, of minus the disputed amount, written by a reaction to `DisputeClosed` in its own
  transaction, with the id `dispute:<dispute id>` (docs/adr/0037-the-host-statement.md). A won dispute writes no line.
- **Only the provider's word moves it.** A dispute opens only on a paid payment, once; it closes only when the dispute open on the payment
  has that id. Any other word is ignored, and the webhook is answered as handled (docs/adr/0031-webhooks-as-they-come.md).
- **Booking shows it** through the port Booking already owns: `payment.disputed` (true while open) and `payment.dispute: { outcome }` once
  closed (docs/adr/0029-paying-a-booking.md).

## Consequences

- No new context, no new relationship, no command: the storm's `links` and `commands` stay empty, and the events are the Payments
  context's own.
- A payout asked of the provider before the dispute opened is not recalled: the hold stops what is not yet asked. A lost dispute on a
  payout already asked is a balance that may go negative on the statement, as ADR 0037 already accepts for refunds.
- One dispute per payment: a second dispute on the same payment is ignored. A provider that disputes a payment twice would need its own
  rule, and the storm would decide it.
- The three `dispute_` columns are added to `payments` in the schema, with no migration, as the pilot's database has none
  (docs/adr/0037-the-host-statement.md); a database created before this feature is recreated.

## When to revisit

When a dispute must be recalled from a payout already asked of the provider, or a payment may be disputed more than once, or a lost dispute
must claw back a payout already paid. Each is a new rule on the payout, and its storm decides it.
