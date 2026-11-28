# 32. A booking owes its total, Payments holds the payment due until the provider says it is paid

## Context

Feature 27 (the storm `pay-a-booking`) lets a traveller pay a confirmed booking through the provider. The J4 session decided the
shape before the code (ADR 29): Booking and Payments speak by integration events both ways, the booking shows its payment through
a port it owns, and a webhook changes things once. Three relationships were declared `planned` for it: Booking → Payments
(BookingConfirmed), Payments → Booking (BookingPaid), and Payments → Booking (the PaymentStatus port).

Building it showed three facts the storm did not name, each needed to keep the decisions it did make:

- A request is confirmed by its host's acceptance, which recorded only `BookingRequestAccepted`. Publishing `BookingConfirmed` for it
  would make Notifications send the host a "booking confirmed" notice for a decision the host just made, which ADR 12 rules out.
- The payment must say what the booking costs, so the booking's facts carry its `total`. ADR 29 already said Booking says a booking
  was confirmed "with the amounts"; the event carried none.
- A confirmed booking whose dates move while its payment is still due would owe its old total. The payment must follow the new one.

## Decision

- **The three relationships are carried, and their `planned` flags come off** in `conventions/domain.yaml`. Each reason now names the
  question this feature asks; the contracts each carries are read from the code.
- **Payments opens the payment due from `BookingConfirmed`, and from `BookingAccepted`** (a new integration event: the accepted request
  is confirmed and owes its total, and nothing is announced to the host). Each opens one payment per booking, and a booking that
  owes nothing (a zero total) owes no payment. A fact delivered twice opens nothing.
- **`BookingDatesChanged` carries the new total to Payments**, which moves a payment that is still `due` to it. The host is not told
  (ADR 22). A payment under way or paid keeps its amount: Booking refuses the change for it, so this is not reached.
- **The booking facts carry `total`** (`BookingConfirmed`, `BookingRequested`, `BookingAccepted`, `BookingDatesChanged`).
- **Payments asks the provider once per attempt**: `POST /payments` with the booking's id as the `reference`, and the idempotency
  key `payment:{id}:{attempt}`. A payment under way is the same payment; asking again asks nothing. A payment that fails is due
  again, and its next attempt is a payment of its own.
- **The provider's answer is checked by the aggregate** (`Payment.start()`): the amount, the reference, `requires_payment` and the
  page to pay on, or the answer is refused and nothing changes. A webhook's `payment.succeeded` is checked the same way for the
  amount, and its fee must be a whole number of cents; it is taken as the provider gave it and never computed.
- **Booking keeps "paid" as its own fact** (`paidAt`), set by `BookingPaid`, and the status does not change. A booking whose payment is
  under way or paid can no longer change its dates (`BookingPaymentStarted`), which Booking reads through its `PaymentStatus` port.
- **Booking shows the payment through `PaymentStatus`**, an owned port over Payments' read model, in `GET /bookings/{id}` as
  `payment: { status, amount, fee }`, or `null` for a request still waiting for its host.

## Consequences

- Three contracts go between Booking and Payments, not one: `BookingConfirmed` (the storm's), `BookingAccepted` and
  `BookingDatesChanged`. The storm named the first; the other two are the cases its decision needed and it did not list.
- The relay runs each entry's reactions to the end before the next one (ADR 11), so a date change is never reacted to before the
  confirmation that opened its payment.
- A payment and a date change are not one transaction: a payment that starts between a date change's check and its repricing keeps
  the amount it was asked for. This is the one window left open; it is narrow and the provider's record is the truth of what was paid.
- A webhook whose fee or amount does not match the payment is refused and answered `500`, so the provider sends it again; the
  payment stays under way until someone reads the log. OpenStay does not poll the provider.
- A cancelled booking that was never paid keeps its payment `due`. Its refund and its nothing-more are later features (J4 session).

## When to revisit

When cancellations and lapses reach the payment (features 31 and onwards), or when a payment's amount must follow a booking's total
inside one transaction: the storm is taken again before either is built.
