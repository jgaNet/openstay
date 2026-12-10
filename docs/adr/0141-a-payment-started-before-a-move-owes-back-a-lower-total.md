# 141. A payment started before a move reached Payments owes back what a lower total no longer costs

Date: 2026-12-10. **Accepted**, by the maintainer, as part of the fixes of the review of 9 December 2026. Amends ADR 32 (a booking's
payment follows its total while it is due).

## Context

Booking refuses to move a booking whose payment was started (ADR 32). It reads that from Payments' read model, through the port
`IPaymentStatus` it owns, outside Payments' transaction. A traveller who pays while the dates change can therefore start the payment
at the old total after Booking read it as due: Booking commits the new dates and the new total, and `BookingDatesChanged` then reaches
a payment under way, which `reprice` ignored. The traveller was charged a total the booking no longer shows, and every later refund and
receipt read mismatched figures.

The two contexts are asynchronous: no read from one can make the other's write safe. The decision is taken where the money is.

## Decision

- **A payment started meets the move in Payments.** `BookingDatesChanged` reaches every payment of the booking. One due follows the new
  total as before. One under way or paid keeps the amount the provider was asked for, takes the new check-in (the payout waits for it,
  ADR 37), and:
  - a **lower** total owes the difference back: at once when the payment is paid, once it succeeds while it is under way
    (`repricedTotal` keeps it until then);
  - a **higher** total is left as asked: the traveller paid what they were shown and approved.
- The refund of a moved stay is owed by nobody and carries its reason. A cancellation's or a lapse's refund carries none, and stays the
  one a booking shows as what its cancellation owes back (ADR 35); both are capped by what is left of the payment.
- A payment declared paid directly, lapsed or cancelled keeps its amount.

## Consequences

- One column, `payments.repriced_total`.
- A booking moved to a higher total in that window is paid less than its total; the host is paid out on what was paid. This is rare
  (the window is the time between two transactions), visible in the booking's total and its payment's amount, and accepted.

## When to revisit

When a payment can be topped up: a higher total then asks the traveller for the difference.
