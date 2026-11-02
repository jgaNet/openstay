# 35. A cancelled booking is refunded what its cancellation owes back, never more than was paid

## Context

Request 8 (the storm `cancel-a-booking`) lets a confirmed booking be cancelled and records what the cancellation owes back: `refundable`,
decided by the booking's own policy, its lines and the days before check-in. Until now nothing was refunded: the refund read `owed`
and stayed so. The J4 session left the money to feature 31 (the storm `refunds`). ADR 34 already built a refund of a whole payment for a
lapse, asked of the provider and settled by its `refund.succeeded` and `refund.failed` webhooks.

The storm decided two hot spots before the code: the refund belongs to Payments, opened by Booking's cancellation event, which carries
the refundable amount; and the refund is asked again by the sweep until the provider says it succeeded.

Building it showed what the storm did not name, each needed to keep those decisions:

- A refund is no longer always the whole payment. A cancellation refunds what its policy says, so a refund carries its own amount, and
  the provider is asked for that amount, not the payment's. ADR 34's rule that a refund is of the whole payment is now the rule for a
  lapse only.
- A cancellation can meet a payment still under way, as a lapse can (ADR 34). The payment must remember what the cancellation owes back and
  owe it when the provider reports the payment succeeded; a payment that fails owes nothing.
- A booking never paid owes nothing: its payment stays `due`, and its refund reads what request 8 left it.
- The provider's answers are checked against the refund's amount, not the payment's, so a refund of the wrong amount is refused.

No new context and no new relationship between contexts are needed: Booking → Payments already carries three contracts by integration
event (ADR 32, ADR 33, ADR 34). The contract it carries grows by one, `BookingCancelled`.

## Decision

- **Booking says what a cancellation owes back.** `Booking.cancel()` already decides `refundable` and records `BookingCancelled`. A
  domain-event handler translates it into `BookingCancelled` (the integration event, with `refundable`), in Booking's words, as
  `BookingLapsed` is (ADR 12, ADR 34). The link Booking → Payments carries it.
- **Payments owes the refund of what the cancellation owes back.** On `BookingCancelled`, Payments calls `Payment.cancel(refundable)`,
  which owes `min(refundable, amount)`: the amount paid, never more. A payment already paid is owed back at once (`RefundOwed`). A
  payment still under way keeps the amount, and is owed back when its success comes. A payment due, or a refund already owed or made, is
  nothing new. A zero refundable owes nothing.
- **A refund carries its amount.** `PaymentRefund.amount` is the amount owed; a lapse owes the whole payment as before. The provider is
  asked `POST /refunds { payment, amount, reference }` with that amount, the booking as the reference, and the key
  `refund:{payment}:{attempt}`. An answer that is not the refund asked for, with another amount, payment or reference, is refused and the
  refund stays owed.
- **The refund's life is recorded.** `RefundOwed` when it is owed; `RefundRequested` when the provider accepts it (pending, with the
  provider's refund id); `RefundSucceeded` when the provider says it was made, whether it was asked for here or not; `RefundFailed`
  when the provider says it failed, which owes it again under the next attempt's key. `RefundedEvent` is renamed `RefundSucceededEvent`.
- **Booking reads the refund from Payments.** A cancelled booking's `refund` is Payments' refund once Payments owes one: its amount, and
  `owed`, `pending` or `refunded` (never `refunded` before the provider says so). Until then it is the cancellation's `refundable`,
  `owed`, as request 8 left it. `payment` gains `refunded`, the amount refunded so far, from Payments' read model through the
  `PaymentStatus` port it owns (ADR 32).
- **Never more than paid.** The owed amount is capped at what was paid, and a refunded amount is the refund's own. Request 32 (the host's
  own refunds) will need the sum of refunds made on a payment; this feature has one refund per payment, and a cancellation only once.

## Consequences

- One contract is added to Booking → Payments: `BookingCancelled`, carrying `refundable`. Its map entry names it
  (`conventions/domain.yaml`). The reason the map gives for the relationship no longer says a cancelled booking's refund is a later feature.
- The refund of a cancellation and of a lapse are one refund in Payments: a booking cannot be both cancelled and lapsed (a lapsed booking is
  no longer cancelled, ADR 34), so one payment has one refund.
- A booking cancelled while its payment is under way reads `owed` until the payment succeeds, and then the refund is asked. A payment that
  fails after a cancellation is due again and owes nothing; a payment that is then made for the cancelled booking owes its refund once it
  succeeds, as the cancellation said.
- The list views (`GET /bookings`, the host's list) still show the cancellation's `refund` as request 8 left it: `owed`. Only a single
  booking's read (`GET /bookings/{id}`) asks Payments. This is the one place the list is behind the single read; it is narrow and closes
  when the lists read Payments too.
- A refund the provider accepts and never reports stays pending and is not asked again (ADR 34): the provider's webhooks are the record.

## When to revisit

When host refunds (request 32) add refunds to a payment: a payment will hold more than one refund, and the refund slot becomes a list.
The storm is taken again before then. Also when the list views must show the refund's status: they will read Payments as the single
booking does.
