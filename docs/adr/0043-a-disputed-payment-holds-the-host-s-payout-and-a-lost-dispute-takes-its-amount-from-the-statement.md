# 43. A disputed payment holds its host's payout, and a lost dispute takes the disputed amount out of the statement

## Context

Feature 39 (the storm `disputes`) asks that a traveller's bank may take a payment back: the traveller disputes it. The provider says so by
webhook (`dispute.created`, then `dispute.closed` with an outcome of `won` or `lost`), with the provider's id of the payment, not the
booking's reference. The product asks three things:

- while a dispute is open, the booking's payment reads `disputed: true`, and the host's payout for it is held, not made;
- when it closes, `disputed` reads `false` again and the payment gains `dispute: { outcome }`; a `won` dispute lets the payout go ahead as
  before; a `lost` one takes the disputed amount out of the host's money, so the host is paid nothing more for the booking, and the
  host's statement (ADR 39) shows a line `dispute` of minus that amount;
- a dispute on a booking already paid out changes no payout, and a lost one still shows on the statement.

The storm decides "Where?" before the code: a state of the payment that the payout sweep reads. Its events are `DisputeOpened` and
`DisputeClosed`, and it declares no links and no new context. So no new context and no new relationship are needed: Payments already
takes the provider's webhooks (ADR 32, ADR 34, ADR 35), reads its payment by the provider's id, and keeps the host's ledger (ADR 39).

Three facts of the code shape the decision:

- A payout is opened `owed` by the sweep and asked of the provider by a second step of the same run (ADR 37, ADR 38). A dispute that opens
  between the two must hold a payout already owed, not only the ones not yet opened.
- The sweep reads its batch oldest first and stops at a fixed size (`PAYOUT_BATCH`). A held payment left in the batch would take a slot
  each run and starve the hosts behind it.
- The statement is a ledger of the money the provider confirmed, one line per fact (ADR 39). A lost dispute is such a fact, and it is
  owed by the host whether or not the host was paid for the booking.

## Decision

- **The payment holds its dispute as a state.** `Payment` keeps `disputed`, the provider's id of the dispute and its outcome (`won`,
  `lost`, or none while open), in the `payments` row (`disputed`, `dispute_id`, `dispute_outcome`, added once to a database that has not
  got them). `openDispute` sets `disputed` and records `DisputeOpened`; `closeDispute` clears it, sets the outcome and records
  `DisputeClosed`. A dispute on a payment not paid is refused, as a provider answer the payment cannot take (`InvalidProviderDispute`);
  a dispute already known is nothing new, open or closed. A close whose opening was never seen opens and then closes it, so the outcome
  is never lost to an out-of-order webhook.
- **The payout is held by the payment's state, in two places.** `Payment.hostPayoutOn` is zero while `payoutHeld` (disputed, or lost), so
  the sweep opens no payout for it. The sweep's query for payments payable to hosts and its query for owed payouts both leave out a
  payment that is disputed or lost, in SQL, so a held payment never takes a slot of the batch. An owed payout held that way is not asked
  of the provider; it stays `owed` after a lost dispute, which is the one visible trace the host sees of a payout that will not be made.
- **A lost dispute is a line of the statement, in the transaction that applies it.** `ApplyPaymentEvent` handles `dispute.created` and
  `dispute.closed` as it handles the payment's and refund's webhooks (ADR 29, ADR 32): it applies the event to the payment, saves it,
  publishes its events, and on a `lost` close records `disputeEntries`: a `dispute` line of minus the disputed amount, with the fact
  `dispute:{id}`, at the moment the provider gave. The line is written once; a repeated webhook changes nothing. A `won` dispute writes no
  line.
- **The booking reads the state.** `GET /v1/bookings/{id}` gains `payment.disputed` (always present) and `payment.dispute: { outcome }`
  once a dispute has closed; both come through Booking's `PaymentStatus` port from Payments' read model, as the rest of the payment does
  (ADR 32).

## Consequences

- A payment paid out before the dispute keeps its payout: the sweep opens no second one, and a lost dispute only takes the line
  (`payoutHeld` only stops a payout not yet made). A host paid for a lost stay is therefore out of pocket by the amount, as the statement
  shows.
- A payment disputed while its payout is owed is held, not cancelled: on `won` the sweep asks for it as before; on `lost` it is never asked,
  and it stays `owed` on the payout list. Cancelling the owed payout outright would add a payout state; the product did not ask for one.
- The payment keeps one dispute: its id, and its outcome once closed. A second dispute on the same payment overwrites the first in the
  row. The product's `dispute: { outcome }` is one object, so one dispute per payment is what it shows; a second dispute is not kept
  apart from the first in storage.
- The disputed amount is the amount the provider gives at closing, checked against the payment's amount; it is not compared with the
  amount the dispute was opened for.
- A database created before this decision has no dispute on any payment: `disputed` reads `false` and no `dispute` is shown.

## When to revisit

When a payment can be disputed more than once and each dispute must read on its own (then the disputes move to their own rows, like the
refunds did, ADR 36). When a lost dispute must cancel an owed payout rather than leave it held. When the host must see a held payout
as held, not owed.
