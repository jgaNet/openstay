# 34. An unpaid booking lapses, and a payment that follows it is refunded

## Context

A confirmed booking owes its total from its traveller (ADR 32), and a booking nobody pays holds its nights for ever. Feature 30 of the J4 session asks that it lapse: a payment deadline, `PAYMENT_TTL_SECONDS` after the confirmation (3600 when unset), and a booking still unpaid past it is `lapsed`, with its nights free and its history saying so, by nobody. A payment that succeeds for a lapsed booking is refunded in full, through the provider's refund (`POST /refunds`, request 26), asked again while the provider refuses it. The storm for the feature (`conventions/storms/unpaid-bookings-lapse.yaml`) decided the two questions: the lapse is Booking's rule, a sweep lapses what is past its deadline with the time as a parameter, and Payments refunds a late payment on Booking's `BookingLapsed` integration event.

The relationship the storm needs is already declared: Booking to Payments by integration event, which carries `BookingConfirmed` since ADR 32 and carries `BookingLapsed` from this decision. No context and no relationship is new.

## Decision

- **Booking owns the deadline and the lapse.** A confirmed booking, at once or by its host's acceptance, is due to be paid `PAYMENT_TTL_SECONDS` after its confirmation: the deadline is kept on the booking (`payment_due_by`), and the payment shows it as `dueBy`, read from Booking's own row. A lapse is `lapse({ at })`: it happens only while the booking is confirmed, unpaid, and past its deadline, and it is recorded at the moment the deadline passed, as an expiry is (ADR 8, ADR 10). It records `BookingLapsed`, and frees the nights in the same transaction.
- **The sweep runs on one jobs timer.** `JOBS_INTERVAL_SECONDS` (60 when unset) drives every sweep in turn: the requests nobody decided expire (ADR 8, which before ran on a fixed minute, and is now on the same timer), the confirmed bookings nobody paid lapse, and the refunds owed are asked again. A tick still running is not overlapped by the next. Each sweep is a class with the time as a parameter, not a command: nobody asks for it (ADR 30).
- **A lapsed booking is no longer cancelled, changed or paid.** Cancelling and changing dates are refused for any status but confirmed. Payments refuses a payment for a lapsed booking with `PaymentBookingLapsed`, before the provider is asked, so no payment is opened for it.
- **A payment that succeeds for a lapsed booking is refunded in full, in either order.** Payments hears `BookingLapsed` through its own policy (`MarkBookingLapsedHandler`) and keeps the lapse on the payment. A payment that is paid when the lapse arrives owes its refund then, and one that succeeds after the lapse owes it at that moment. The owing is recorded once as `RefundOwed`, and is order-independent: a payment that succeeds before the lapse arrives and one that succeeds after it both end owed.
- **The refund is asked until the provider accepts it.** The sweep asks `POST /refunds` with the provider's payment id, the whole amount, and the booking's id as the reference. The key is `refund:<payment>:<n>`, where `n` counts every ask, so a refused ask is asked again under a new key, and so is a refund the provider says failed. `refund.succeeded` makes the refund refunded; `refund.failed` makes it owed again. A refund the provider accepted is not asked again.
- **Booking keeps its lapse as a fact of its own.** A late `BookingPaid` marks the booking paid and leaves it lapsed (ADR 32). A lapsed booking that was confirmed still shows its parties to each other, as a cancelled one does (ADR 10).

## Consequences

- Booking has one new column (`payment_due_by`), one status (`lapsed`), one port method (`findUnpaidDueBefore`), one sweep, and one integration event in the shared kernel (`BookingLapsed`). Payments has four columns on `payments` (`booking_lapsed`, `refund_status`, `refund_id`, `refund_attempts`), a refund in the provider port (`createRefund`), one reaction, one sweep, and the `refund.*` webhooks, which the route now passes to the payments' webhook command.
- A booking confirmed before this decision has no deadline, and is never lapsed by it: its `payment_due_by` is null. The deadline is kept from the confirmation on, not backfilled, since the setting it came from is not known at the store.
- A lapsed payment still reads `due` on the payment view: the booking's status is what says it lapsed. The refund's state is not in the API, as the feature does not ask for it.
- The refund is requested in the sweep's transaction, so a crash between the provider's acceptance and the commit leaves the refund owed; the next ask goes under the same key, which the provider answers with the refund it already made, and a `refund.succeeded` that arrived before that commit is not applied to it.

## When to revisit

When refunds become partial or come from a host (features 31 and 32), the refund amount stops being the whole payment and the owing moves into Payments' ledger. When a lapsed booking should be told to its traveller or its host, that is a reaction to `BookingLapsed` in Notifications. When the provider's refund is first asked in a queue rather than a sweep, the jobs timer and its per-tick ordering are the first thing to change.
