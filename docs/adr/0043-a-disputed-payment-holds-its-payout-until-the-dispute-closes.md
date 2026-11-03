# 43. A disputed payment holds its payout until the dispute closes, and a lost one takes the host's money for the booking for good

## Context

A traveller's bank may take a payment back: the traveller disputes it at the bank, and the provider opens a dispute on the paid payment and later closes it,
won or lost (feature 39, `conventions/storms/disputes.yaml`). Until then the host's payout of the booking (ADR 37) may already be waiting to be made, and the
host's statement (ADR 39) must show what a lost dispute took. The product's owner decided the question before any code: a disputed payment holds its payout,
and the hot spot of where that state lives is a state of the Payment the payout sweep reads.

The storm declares no new context and no new relationship (`links` is empty). Booking reads the payment's status through the port Payments already owns
(ADR 35), so the booking's view of a dispute travels through that same port and needs no new contract.

## Decision

- **A dispute is held by the payment.** `Payment` keeps every dispute the provider opened on it, oldest first, each with its provider id, the disputed amount in
  cents and its outcome: `null` while open, `won` or `lost` once the provider closes it. A dispute can only be opened on a paid payment; a word about another
  payment, or a payment not paid, is no change, as the provider's other words are (ADR 32).
- **The payout is held while a dispute is open, and for good once one is lost.** The payout sweep decides on `payoutHeldByDispute`, a state of the Payment: it
  is true while a dispute is open, and once one is lost, since the host is then paid nothing more for the booking. A won dispute holds nothing, and the payout goes
  ahead as before. A booking already paid out has a live payout, so the sweep never asks again for it: a dispute on it changes no payout, and a lost one still
  shows on the statement.
- **A lost dispute writes one ledger line.** `dispute`, the disputed amount negative for the host, written in the transaction that applies the provider's
  `dispute.closed` word (ADR 39), and only on the word that closes it lost: a repeated close, under another event id, writes nothing. A won dispute writes no line.
- **A dispute names the provider's payment, not the booking.** `dispute.created` and `dispute.closed` carry the provider's payment id as `payment`, so Payments
  finds the payment through a new port method, `loadForProviderPayment`, rather than the booking reference the payment words carry (ADR 32).
- **A close may arrive before its opening word.** The provider's words are delivered late, twice or out of order (feature 29). A close whose opening has not been
  heard opens the dispute first, so that no close is lost; the same amount must be given as it was opened with.
- **The booking shows the dispute.** The payment block of `GET /v1/bookings/{id}` gains `disputed` (true while a dispute is open), and `dispute: { outcome }`
  once one is closed, the latest one when there are several. Booking maps them from Payments' view, as it maps the refund (ADR 35).
- **The events.** `DisputeOpened` and `DisputeClosed` are recorded by the payment, and carry the booking, the provider's payment and dispute ids and the amount;
  the close carries its outcome. No handler reacts to them yet.

## Consequences

- Payments gains a value object (`Dispute`), two events, an exception (`InvalidProviderDispute`), a port method and a table (`payment_disputes`) written with the
  payment, and a ledger line type (`dispute`). The webhook route sends `dispute.*` words to the command that applies payment words.
- The payout sweep's due check gains one condition; its other conditions and its once-per-booking key are unchanged.
- `GET /v1/bookings/{id}` gains two fields on the payment block, and the response schema names them; a payment's block always has `disputed`.
- A host's statement may show a `dispute` line, which the balance includes, as it includes a refund line.
- Nothing is backfilled: a payment stored before has no disputes, and a dispute the provider opened before this release is applied only when its word arrives.
