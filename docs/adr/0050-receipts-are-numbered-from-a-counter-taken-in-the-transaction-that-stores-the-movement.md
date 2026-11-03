# 50. Receipts are numbered from a counter taken in the transaction that stores the movement

## Context

Every payment and every refund the provider confirms gets a receipt (feature 46): its number, its kind (`payment` or `refund`), its
booking, its amount (positive, for a refund too) and when the provider said it happened. The numbers run from 1 across all of OpenStay,
with no gap and no number given twice, in the order the provider's successes were handled, whether many succeed at the same moment,
across two servers, or across a crash. The storm (`conventions/storms/receipts.yaml`) decided the hot spot: the number is taken in the
transaction that records the success, from a counter behind the version check, and never from a database sequence, which a rollback
would leave with a gap. The receipt belongs to Payments, where the provider's words are applied (ADR 32, ADR 34); no new context and no
new relationship.

## Decision

- **The aggregate.** `Receipt` (Payments, Domain) is issued once and never changed. `Receipt.issue()` refuses what is not a whole number
  from one, a kind that is neither `payment` nor `refund`, an amount that is not a positive whole number of cents, or a missing
  reference, with `InvalidReceipt`. It records `ReceiptIssued`. The number is not the aggregate's to invent: it is proposed to it, as
  any input is, and the aggregate validates it.
- **The counter.** `payments.receipt_counter` holds one row. The number is taken by one upsert,
  `INSERT ... VALUES (1, 1) ON CONFLICT (id) DO UPDATE SET last = last + 1 RETURNING last`. That statement locks the row until the
  transaction ends, so the numbers are taken one transaction at a time, and a transaction that rolls back gives its number back.
- **The order of the steps.** `ApplyPaymentEvent` takes the number only after the payment's version check has passed (`payments.save`):
  a conflict re-reads and re-decides with no number taken. The payment is saved, the ledger written, the number taken and the receipt
  stored, all in the one transaction. A payment receipt is written when a payment becomes paid, and a refund receipt when a refund
  becomes refunded: the same words that write their ledger lines, once each.
- **The storage.** `payments.receipts` keeps the receipt by its id, with `number` unique and `provider_event_id` unique, so the provider's
  word that made it can be kept once.
- **The API.** `GET /v1/receipts/mine` for a signed-in account: the receipts of the account as the payer, the most recent first (by number),
  each `{ number, kind, bookingId, amount, at }`. A caller who is not signed in is refused with 401.

## Why not a database sequence

A sequence hands out a number outside the transaction: a payment that rolls back after its number was taken leaves a gap, and the law
asks for none. The counter's row lock is held until the commit, so the number is only ever given to a receipt that is stored.

## Why not the receipt on the Payment aggregate

A receipt is a fact of its own: it is never changed, it outlives the payment's later words (a refund after a payment), and it is read
apart from the payment. A separate aggregate keeps each movement's number and its event in one place, and the payment's rules stay in
the payment.

## Consequences

- **A single counter is the throughput of receipts.** Every receipt takes the counter's lock, so receipts are issued one transaction at
  a time. A receipt is a few writes at the end of a transaction, so the lock is held briefly; a heavier load would move the counter to
  a sharded or per-period scheme, decided then.
- **A number is given to a successful movement only.** A payment that fails or is held for action, and a refund that is refused, takes no
  number and writes no receipt.
- **Receipts are kept by the provider's event.** A word applied a second time is recognised by the event handler (ADR 31) and writes no
  second receipt; the unique provider event id guards it at the table as well.

## When to revisit

When receipts must be issued for other movements (a payout to a host, a tourist tax line), or when the counter's lock becomes the
bottleneck of the provider's words. The number's rule stays the same: from one, with no gap, in the transaction that stores the fact.
