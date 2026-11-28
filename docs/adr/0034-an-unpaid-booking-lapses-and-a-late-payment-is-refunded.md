# 34. An unpaid booking lapses by a sweep, and a payment that succeeds for it is refunded in full

## Context

Feature 30 (the storm `unpaid-bookings-lapse`) makes a booking that nobody pays stop holding its nights: a confirmed booking owes its
payment within `PAYMENT_TTL_SECONDS` of its confirmation, and one still not paid past that deadline lapses with nobody acting. A
payment that succeeds for a lapsed booking is refunded in full, and asked again while the provider refuses. Work nobody asks for runs
every `JOBS_INTERVAL_SECONDS`. The storm decided two hot spots before the code: the rule is Booking's, which knows "paid" from
`BookingPaid` and lapses what is past its deadline with the time as a parameter; and Payments refunds a late payment on Booking's
`BookingLapsed` integration event.

Building it showed what the storm did not name, each needed to keep those decisions:

- The deadline has to be known to Booking, which lapses on it, and to Payments, which shows it on the payment. It is decided once, where
  the booking is confirmed (a stay confirmed at once, or a request its host accepts): Booking alone knows that moment, so Booking decides
  `dueBy` and says it in the payload of its confirmation and acceptance. Payments does not compute a second deadline.
- The provider had no refund at all: `POST /refunds` and the `refund.succeeded` and `refund.failed` webhooks are new to Payments.
- A payment and a lapse can meet in either order: a payment may succeed at the provider before Booking hears of it and lapses the
  booking, or the lapse may come first. Both orders have to end in one refund.
- The timer that expired requests was fixed at a minute. The work nobody asks for now shares one timer, set by `JOBS_INTERVAL_SECONDS`.

No new context and no new relationship between contexts are needed: Booking and Payments already speak by integration events in both
directions (ADR 32, ADR 33). The one relationship that changes is Booking → Payments, which carries one more contract: `BookingLapsed`.

## Decision

- **Booking decides the deadline.** `Booking.book()` (a stay confirmed at once) and `Booking.accept()` (a request its host accepts) set
  `dueBy` to the confirmation time plus `PAYMENT_TTL_SECONDS` (3600 when not set). The deadline is in `BookingConfirmed`, `BookingAccepted`
  and the domain events they come from, so Payments opens the payment with it. A request waiting for its host has none. A date change
  keeps the deadline: a booking owes its payment by the time it was confirmed, not by the time its dates moved.
- **Booking lapses a booking by a sweep.** `Booking.lapse(at)` lapses a confirmed booking whose payment is not made and whose deadline has
  passed by `at`. It records `BookingLapsed` and a history step `lapsed`, by nobody, at the deadline. The calendar frees its nights in the
  same transaction, as a cancellation does (`release(…, { kept: true })`). A lapsed booking is no longer cancelled, changed or paid:
  its status is not `confirmed`, and Payments refuses a payment of it. `BookingLapsed` reaches Payments as an integration event, through
  the domain-event handler that translates it (ADR 12).
- **Payments marks the payment, and owes the refund.** `Payment.lapse()` marks a lapsed booking's payment. A payment already paid is owed back
  in full at once. A payment still under way is owed back when its success comes: `receiveSucceeded` owes the refund of a marked payment.
  `RefundOwed` is recorded by the aggregate, once. Only a booking with a payment is affected; a booking with none owes none.
- **Payments asks the provider for the refund.** A sweep asks for each owed refund `POST /refunds { payment, amount, reference }`, with the
  whole amount and the booking's id as the reference, under the idempotency key `refund:{payment}:{attempt}`. A refusal, a silence or an
  answer that is not the refund asked for leaves the refund owed; the next run asks again under the same key, since no refund was recorded.
  An accepted refund is pending, with the provider's id. `refund.succeeded` makes it refunded, whether it was asked for here or not;
  `refund.failed` makes it owed again under the next attempt's key. A refund is matched to its payment by the booking's reference.
- **One timer does the jobs.** The composition root sends the expiry of requests, the lapse and the refund asking every
  `JOBS_INTERVAL_SECONDS` (60 when not set). Each is an operation of its own, sent by nobody, and each is bounded by a batch, so a
  backlog is taken over several runs.
- **The payment time is a parameter, like the others.** `PAYMENT_TTL_SECONDS` is read by the composition root and checked by
  `bookingWiring`, as `QUOTE_TTL_SECONDS` and `HOLD_TTL_SECONDS` are.

## Consequences

- Two contracts gain a field or a fact: `BookingConfirmed` and `BookingAccepted` carry `dueBy`, and `BookingLapsed` is new. A
  consumer that ignores the field is unaffected. Booking → Payments carries `BookingLapsed` in its map entry (`conventions/domain.yaml`).
- A booking made before this feature has no deadline and never lapses: its confirmation time was not kept. A pilot database is the
  only one this touches. Its payment shows no `dueBy`.
- Money moves at the provider and OpenStay does not poll it. A refund the provider accepts and never reports stays pending, and is not
  asked again. Only a refusal is asked again. This is the one window left open, and it is narrow: the provider's webhooks are the record.
- A payment that succeeds after the lapse is refunded in full, not in part. A payment's fee is the provider's and is not returned by OpenStay.
- A payment under way at the lapse is refunded if the provider reports it succeeded afterwards. A payment the provider reported
  succeeded before the lapse is refunded at the lapse, whether or not Booking had yet heard it was paid.

## When to revisit

When OpenStay must poll the provider for a refund it has accepted and not been told about, or when refunds reach the traveller's receipts
and the host's payouts (features 31, 32 and 36): the storm is taken again before either is built.
