# 40. A host declares a booking paid directly, and the payment never reads verified

## Context

Some hosts are paid in cash, or by a bank transfer they arrange themselves. OpenStay never sees that money, so it has no proof of it.
The product's owner decided the feature before any code (feature 36, `conventions/storms/direct-payment.yaml`): the host of a booking
whose payment is `due` may declare it paid directly, and the payment then reads `declared`, with `verified: false`. The storm declares
no new context and no new relationship: the payment lives in Payments, the booking in Booking, and the link between them already
carries the paid fact (ADR 32).

A declared booking must not keep lapsing (ADR 34), must not be paid through the provider, and must give no payout (ADR 37): the money
never went through OpenStay. A cancellation of it refunds nothing through the provider (ADR 35).

## Decision

- **`declared` is a state of the payment, reached only from `due`.** The aggregate's `declareDirectly` refuses a payment that is paid,
  under way, lapsed or cancelled, and answers "declared already" as no change. It records `PaymentDeclared`, and nothing else: no
  provider id, no fee, no refund.
- **`verified` is true only for a paid payment.** The provider's word is the only way a payment becomes `paid`, so `verified` is derived
  from the status the payment holds, in Payments' read model, and Booking shows it as given. A declared payment is never verified.
- **Declared is not paid, for the provider and for the money.** `PayBooking` refuses a declared payment before it asks the provider for
  one. A provider's word about a payment OpenStay did not start is no change, as before. A cancelled declared payment owes no refund, since
  automatic refunds are owed only for a paid payment (ADR 35). A declared payment is not a paid one, so no payout is made (ADR 37) and
  no ledger line is written (ADR 39).
- **A declaration stops the lapse, through Booking's own fact.** Payments publishes `BookingDeclaredPaid` from the `PaymentDeclared` fact,
  in the outbox of the transaction (ADR 31). Booking marks the booking paid, as it does for `BookingPaid` (ADR 32): the status does not
  change, and the lapse sweep no longer finds the booking due.
- **Only the listing's host, or a manager of its organisation, declares it.** The role is asked of Listings through `IListingActors`
  (ADR 36). A traveller who paid through OpenStay, or a stranger, is refused: a stranger is told there is no payment for the booking.

## Consequences

- Payments gains a status (`declared`), an event (`PaymentDeclared`), a command (`DeclarePaidDirectly`) with its handler and route
  `POST /v1/bookings/{id}/declare-paid`, and a policy that publishes the integration event. Booking gains a handler for
  `BookingDeclaredPaid`, and its read model shows `verified`. The Payments→Booking link carries one more contract, which the code now holds.
- Booking's "paid" is one fact for both a verified payment and a declared one. That is intended: Booking uses it only to stop the lapse.
  Only Payments' read model says whether the money is verified, and that is what a host or a traveller sees as `verified`.
- A declared payment can still be overtaken: if a provider payment that OpenStay started earlier succeeds afterwards, that is the
  provider's word about real money, and the payment becomes paid. A declaration is a host's word and the provider's word wins.

## When to revisit

When a host must be able to undo a declaration, the reversal is a new fact in Payments, not a change to `declared`. When a declared
payment must be paid out or statemented, that is a new decision: the money is still not verified, and the host's word is all there is.
