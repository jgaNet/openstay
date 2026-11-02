# 29. Paying a booking: the payment due, the provider's word, and the paid fact

## Context

Feature 27 (`conventions/storms/pay-a-booking.yaml`) makes a confirmed booking owe its total, and lets its traveller pay it at the provider. The relationships it needs were declared `planned` in the context map by the J4 session (ADR 27): Booking → Payments by integration event, Payments → Booking by integration event and by an owned port. Payments already exists, from feature 26, and needs no new context.

Three facts the storm did not state had to be decided: where the booking's total comes from, what Booking knows of the payment's state, and where the payment webhooks are recorded.

## Decision

- **The total travels with the confirmation.** `BookingConfirmedIntegrationEvent` carries the booking's total in cents, as the quote showed it. Payments opens the payment due from that event, one per booking; a booking whose payment is owed already is not owed another.
- **A request, once accepted, is confirmed to Payments too.** Booking's `BookingRequestAccepted` is a domain event of its own; a reaction publishes `BookingConfirmed` from it, with the same payload. Notifications already holds a booking-requested notice for that booking, and its dedupe keeps the host from a second notice.
- **Paying is a command with one answer.** `PayBooking` asks the provider for a payment of the total, with the booking as the reference, and gives back the provider's payment id and its `payUrl`. A payment under way is given back as it is. The idempotency key names the payment and its version, so two asks at once make one provider payment, and a payment the provider failed makes a new one on the next ask. Only the booking's traveller pays; anyone else is told the booking does not exist.
- **The provider's word is the only word that makes a payment paid.** `payment.succeeded` makes the payment under way paid, with the fee the provider gave, in cents; `payment.failed` makes it due again. A word about any other provider payment is one the payment has moved past, and is ignored. Both go to `ApplyProviderPaymentEvent`, a command of their own, so that the payout accounts' `ApplyProviderEvent` keeps recording only what it did (ADR 28).
- **Booking keeps "paid" as its own fact.** `PaymentSucceeded` is published as `BookingPaid` in the shared kernel, and Booking marks the booking paid with `BookingMarkedPaid`, once, in its own transaction. The booking's status does not change, and a paid booking refuses a change of dates. The lapse of an unpaid booking, when it comes, is Booking's rule and reads this fact.
- **Booking shows the payment through a port it owns.** `IPaymentStatus` is answered over Payments' read model (`IPaymentQueries`) by an adapter in Booking's Infrastructure. A request still waiting has no payment, so `payment` is `null` for it. A change of dates is also refused while the port reports a payment under way.

## Consequences

- The fee is the provider's, never computed, and OpenStay takes nothing for itself: the traveller pays the total and the host bears the fee (request 33).
- Each webhook changes what it names only once, because a payment moves only from under way to paid or to due. A webhook about a payment OpenStay does not know is ignored; none can name one before it exists, since the traveller can only pay a payment that was opened.
- The payment is opened by an event, so it is the outbox's guarantee, not a call, that a confirmed booking gets its payment. A payment is opened at least once and stored once: a second opening is a conflict that re-runs as a no-op.
- The `payments` and `bookings` tables gained columns and a table. Existing database files made before this feature must be recreated; there is no migration, as there was none before.

## When to revisit

When refunds (features 31 to 33) need the payment's history kept, not only its last word, or when a second provider is added: the payment's provider id is then no longer one column.
