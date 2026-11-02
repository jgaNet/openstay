# 33. Refunds through the provider: owed, pending, refunded

## Context

Feature 31 (`conventions/storms/refunds.yaml`) says a cancelled paid booking is given its money back through the provider. The storm decided two hot spots: the refund lives in Payments and is opened by Booking's cancellation event, which carries the refundable amount; and a refund that fails is asked again by the sweep until the provider says it succeeded.

Booking → Payments already existed as an integration-event link (`BookingConfirmed`, `BookingLapsed`); it gains `BookingCancelled`. No new context and no new relationship is declared.

## Decision

- **Booking says what was cancelled and what is refundable.** `BookingCancelledHandler` turns the domain event into `BookingCancelledIntegrationEvent` (the shared kernel's published language), carrying `refundable`. Booking knows nothing of money moving.
- **The refund is part of the payment.** `Payment.cancel({ refundable })`: a paid payment owes `min(refundable, amount - refunded)` back and records `RefundOwed`; zero owes nothing. A payment not yet paid lapses (it can no longer be paid, and what the provider takes of it later is owed back whole, as in ADR 32). The refund is a state of the payment, `owed` → `pending` → `refunded`, with the amount in hand, the amount refunded so far (`refunded`, never above `amount`, which request 32's host refunds will add to), the provider's refund id and the count of failed attempts.
- **The sweep asks** (`AskOwedRefundsSweep`, as in ADR 32): `POST /refunds { payment, amount, reference }` with the booking's id as `reference`. A refusal leaves it owed. When the provider takes it, it answers an id and the refund is `pending` (`RefundRequested`). The idempotency key names the payment and the attempt, so asking again after a failure is a new refund, and asking again after a crash is the same one.
- **Only `refund.succeeded` makes it refunded** (`RefundSucceeded`), and only for the refund in hand (its id, or a refund the provider ran before the id was stored) and the amount asked. `refund.failed` for the pending refund makes it owed again (`RefundFailed`), asked again by the next sweep. Refund webhooks go through `ApplyProviderPaymentEvent`, found by the provider's payment in `data.payment`, once each by event id (ADR 31).
- **Booking shows where the money is.** `GET /v1/bookings/{id}`: `refund.status` is `owed`, `pending` or `refunded` as Payments says (a booking never paid keeps `owed`), and `payment.refunded` is the amount refunded so far. Booking reads it through its existing PaymentStatus port.

## Consequences

- `payments` gains `refund_amount`, `refunded`, `provider_refund_id`, `refund_attempts`, and a refund state `asked` is now `pending`: existing database files must be recreated, as before.
- `RefundAsked` becomes `RefundRequested`; `RefundOwed` carries `refundAmount`.
- A payment still under way when its booking is cancelled lapses; `POST /bookings/{id}/pay` then answers the lapse's 409.

## When to revisit

Request 32 (host refunds) adds refunds of its own to `refunded`; the payment then needs more than one refund in hand, and the single `refund` state becomes a list.
