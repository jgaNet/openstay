# 32. A confirmed booking is paid through the provider, and the provider says so

## Context

A booking owes its total once it is confirmed, at once or by its host's acceptance of a request (J4 session, U1 and U2). The traveller pays at the provider, through a payment OpenStay asks for and the provider opens (ADR 30). The provider alone knows whether the money came, and tells OpenStay by webhook (ADR 31). Three relationships were declared `planned` for this feature before its code: Booking to Payments by `BookingConfirmed`, Payments to Booking by `BookingPaid`, and Payments to Booking by a port answering a booking's payment.

ADR 31 also left one promise to this feature: a webhook that moves money is applied once, by the id of its event.

## Decision

- **A payment is due from the booking's confirmation.** `BookingConfirmed` (the shared kernel's contract, already published for the host's notice) now carries the traveller and the total, and Booking publishes it too when its host accepts a request. Payments opens one `Payment` per booking, due for the total; a booking confirmed twice owes it once. A request waiting for its host owes nothing, so the host's notice (ADR 14) is not sent twice.
- **Paying asks the provider once per attempt.** `PayBooking` answers the payment under way, if there is one, and otherwise opens a new one for the total, with the booking as its reference, under the key `payment:<payment>:<attempt>`. Two asks at once meet the version check (ADR 8) and the second re-reads and is given the first.
- **The provider's word moves the payment, and only forward per attempt.** `payment.succeeded` makes it paid, with the fee the provider gave, as given: OpenStay computes and keeps nothing. `payment.failed` makes it due again, for a new payment. A word about a payment OpenStay did not give is ignored and answered as handled.
- **Booking keeps "paid" as its own fact.** Payments publishes `BookingPaid` (a new contract in the shared kernel) when a payment succeeds, and Booking records `BookingMarkedPaid`. The booking's status does not change: the lapse stays Booking's rule.
- **Dates are refused once a payment is under way or paid.** Booking asks Payments through an owned port, `PaymentStatus`, answered from Payments' read model; its own paid fact refuses too.
- **Each provider event is applied once.** The table of applied event ids, which ADR 31 deferred, is written in the transaction that applies the event, for account events too. A rolled-back event leaves no id behind.

## Consequences

- Payments has its second aggregate (`Payment`), two tables (`payments`, `provider_events`), and a provider call (`POST /payments`). Booking has one new column (`bookings.paid`) and one port.
- A confirmed booking's payment appears once Payments has applied the confirmation: a booking read in between shows `payment: null`. Consistency is eventual, as it is for every reaction (ADR 11).
- The three planned relationships are now carried, so the domain map no longer lists them as planned.

## When to revisit

When a refund needs the fee in a ledger (feature 28 or later), or when a payment must be due in the same transaction as the booking rather than after it.
