# 32. Unpaid bookings lapse: a deadline kept on the booking, a sweep, and a late payment refunded whole

## Context

Feature 30 (`conventions/storms/unpaid-bookings-lapse.yaml`) says a confirmed booking nobody pays should not hold its nights for ever, and that a payment which succeeds after the lapse is given back. The storm decided two hot spots: the rule is Booking's (it knows paid from `BookingPaid`, and a sweep lapses what is past `dueBy`, the time a parameter), and Payments refunds a late payment in full, on Booking's `BookingLapsed` integration event.

The relationship Booking → Payments already existed (`BookingConfirmed`, `BookingPaid` the other way); it gains the contract `BookingLapsed`, so no new context and no new relationship is declared.

## Decision

- **The deadline is a fact of the booking, fixed when it is confirmed.** A booking confirmed at once, or a request its host accepts, keeps `paymentDueBy` = the moment of confirmation + `PAYMENT_TTL_SECONDS` (3600 when not set), read once by the composition root. Changing the setting later does not move a deadline already given. A booking with no deadline (one stored before this feature) never lapses.
- **`Booking.lapse(at)`** is refused unless the booking is confirmed, not paid, and `at` is at or past its deadline. It records `BookingLapsed` and a history step `lapsed`, by nobody, at the deadline. A lapsed booking is neither cancelled, changed nor paid, since each of those needs a confirmed booking; `markPaid` on a lapsed booking changes nothing, so a late `BookingPaid` cannot unlapse it.
- **A sweep lapses, in a transaction of its own per booking** (`LapseUnpaidBookingsSweep`), and releases the nights in the same write as `ExpireBookingRequestsSweep` does. It is not a command. A lapse is a recorded state, so it is read once the sweep has run: at most `JOBS_INTERVAL_SECONDS` after the deadline.
- **One timer runs the jobs nobody asks for**, at least every `JOBS_INTERVAL_SECONDS` (60 when not set): the expiry of requests, the lapses, and the refunds owed, one after the other. The payouts and retries of the next requests join it.
- **`dueBy` is shown inside the booking's `payment`**, read from the booking's own deadline; Payments does not know it.
- **Payments lapses the payment with the booking.** On `BookingLapsed` a payment not yet paid becomes `lapsed` (it keeps the provider's payment id); one already paid is owed back at once. A `payment.succeeded` for a lapsed payment makes nothing paid and records `RefundOwed` for the whole amount; a lapsed payment cannot be started again (409).
- **The refund is asked by a sweep**, `AskOwedRefundsSweep`, with `POST /refunds` (`payment`, `amount`, `reference` = the booking's id) and an idempotency key named by the payment. A provider that refuses leaves the refund owed, and it is asked again on the next run; once it takes the request, `RefundAsked` is recorded and the refund is no longer owed. What the provider later says of the refund (`refund.*` webhooks) is not applied yet.

## Consequences

- Two columns are new (`bookings.payment_due_by`, `payments.refund`): existing database files must be recreated, as before, since there is no migration.
- `BookingLapsedIntegrationEvent` joins the shared kernel's published language; the Booking → Payments link carries it.
- The payment of a lapsed booking reads `due` in Booking's `payment` (Booking's port has no `lapsed` status); the booking's own status says `lapsed`.

## When to revisit

When the refund's outcome at the provider must be known (feature 31), `RefundAsked` becomes a state with the provider's word. When a lapsed booking must read as lapsed at its deadline without waiting for the sweep, as a request reads as expired, `statusAt` learns the deadline.
