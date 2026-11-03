# 35. A cancelled booking is refunded what its cancellation says is refundable, through the provider

## Context

A confirmed booking that its traveller or its host cancels says what is refundable, and the refund is owed (ADR 9). Until now nothing
asked the provider for it: the refund stayed `owed`, and only a lapse (ADR 34) ever sent money back. Feature 31 of the J4 session asks
that the money go back: the booking's refundable amount, or what is left of what was paid, is refunded through the provider with the
booking's id as its reference, `owed` until OpenStay has asked, `pending` while the provider works on it, and `refunded` once the
provider says `refund.succeeded`. A refund the provider refuses, or that fails, is asked again. The storm for the feature
(`conventions/storms/refunds.yaml`) decided the two questions: the refund is Payments', opened by Booking's cancellation event with the
refundable amount, and the sweep asks again until the provider says it succeeded. No context and no relationship is new: Booking to
Payments by integration event already exists (ADR 32, ADR 34), and carries `BookingCancelled` from this decision.

## Decision

- **Booking says what is refundable, and Payments owes it.** A cancellation publishes `BookingCancelled` in the shared kernel, carrying
  the `refundable` the cancellation recorded, in the same way the lapse and the confirmation are published (ADR 34). Payments keeps it on
  the payment for the booking. The refund owed is what is refundable, but never more than what was paid less what was refunded: the whole
  payment is never sent back for a cancellation that refunds less.
- **A refund is owed once the payment is paid, in either order.** A payment already paid when the cancellation arrives owes its refund then.
  One that is paid later owes it when the provider says it succeeded. The owing is recorded once, as `RefundOwed`, by the behaviour that
  owes it. A refundable amount of zero owes nothing and sends nothing: the refund stays `owed`, as request 8 left it, and never reads
  `refunded` without the provider.
- **A cancelled booking takes no payment.** Payments refuses a payment for a cancelled booking with `PaymentBookingCancelled`, before the
  provider is asked, as it does for a lapsed one (ADR 34). A payment already under way at the provider is answered as refused as well:
  if the provider says it succeeded, it is refunded what is refundable and nothing more.
- **The refund is asked by the sweep, for its amount.** The sweep that asks for lapsed refunds (ADR 34) asks for the refund owed: its
  amount, the payment's id at the provider, and the booking's id as the reference, under the key `refund:<payment>:<n>`. A refusal or a
  `refund.failed` is asked again under a new key, as before. `refund.succeeded` makes the refund refunded and adds its amount to what the
  payment refunded.
- **Booking shows where the refund stands, from Payments.** A cancelled booking's `refund` reads `owed` until OpenStay has asked the
  provider, `pending` while the provider works on it, and `refunded` once the provider says so. A payment reads `refunded`: the amount
  the provider refunded so far, in cents. Booking asks for both through its existing port to Payments and keeps no copy. Cancelled and
  refunded stay two states: a cancelled booking is still `cancelled`.
- **The events are recorded where they happen.** Payments records `RefundRequested`, `RefundSucceeded` and `RefundFailed` in the behaviours
  that see the provider's word, as it records `RefundOwed` (ADR 34). Nothing reacts to them yet.

## Consequences

- Booking publishes one more integration event (`BookingCancelledIntegrationEvent`, `{ bookingId, refundable }`) from a domain-event
  handler, and Payments reacts to it in its own transaction. The link Booking to Payments carries it.
- Payments has three columns on `payments` (`cancelled_refundable`, `refund_amount`, `refunded`), added in place. A refund stored before
  this decision was the whole payment, as a lapse made it, so its amount and its refunded amount are filled from the payment's amount when
  the column is added.
- The API's answers only gain fields: `refund.status` may now be `pending` or `refunded`, and `payment.refunded` is given on every payment.
- A booking cancelled before this decision was never announced to Payments. Its payment, if it was paid, is not refunded by this change,
  and its refund reads `owed` as it did. Nothing backfills it: the cancellations are Booking's facts, and a migration that refunds real
  money must be decided on its own.
- The refund is still one per payment. Its amount is what the cancellation says, or the whole payment for a lapse, and no other refund exists.

## When to revisit

When a host refunds part of a booking (feature 32), the payment has more than one refund, each with its own provider id and amount: the
refund stops being a slot on the payment and becomes a refund of its own in Payments' ledger, and "what is left" is then the amount less
every refund that succeeded or is pending. When a refund must be told to its traveller, that is a reaction to `RefundSucceeded` in
Notifications. When a cancellation that refunds nothing should still read `refunded`, the provider must say so: a refund of zero is not
sent, and its status stays what the cancellation recorded.
