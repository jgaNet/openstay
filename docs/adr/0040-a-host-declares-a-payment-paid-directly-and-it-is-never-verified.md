# 40. A host declares a payment paid directly: a state of the payment that is never verified, and that the provider never moves

## Context

Feature 36 (the storm `direct-payment`) asks for a booking paid in cash, or by a bank transfer the host arranges, which never went through
OpenStay. Such a host declares the booking paid. The product rules are fixed by the storm: the declared payment reads `declared` with
`verified: false`; it is never shown as paid through OpenStay or as verified, since OpenStay has no proof of it; the booking does not lapse
(request 30) and cannot be paid through the provider; it gives no payout (request 33); a cancellation of it refunds nothing through the
provider. Only the listing's host, or a manager of its organisation, may declare it.

The storm decides three hot spots: where the state lives (a state of the Payment, never verified, with no payout), how the lapse stops
(Booking hears `BookingDeclaredPaid` and stops the lapse as it does for `BookingPaid`), and who may (the listing's host or a manager,
through `IListingActors`, feature 32).

The contexts and their relationships are already in the map. Payments already publishes `BookingPaid` to Booking, and Booking already keeps
"paid" as a fact of its own from it (ADR 32). What is new is a second word from Payments to Booking, in Payments' own words.

## Decision

- **Declared is a state of the payment, not a second kind of payment.** `PaymentStatus` gains `declared`. A payment moves to `declared`
  only from `due`: a payment under way, paid, or lapsed is refused (`PaymentNotDue`, `PaymentAlreadyPaid`, `PaymentBookingLapsed`), and a
  payment already declared is nothing new. The aggregate records `PaymentDeclared`, and the behaviour that moves it is `declarePaid`.
- **The provider never moves a declared payment, and a declared payment never reaches the provider.** Every provider path already refuses
  a status other than the one it needs: `start` needs `due`, `receiveSucceeded` acts only on a payment under way, `refundByHost` needs
  `paid`, and the payout sweep selects `paid` payments only. A booking's pay command is refused for a declared payment before the provider
  is asked, so no payment is created at the provider for it.
- **Verified is the provider's word and only that.** The payment view carries `verified`, which is true exactly when the status is `paid`.
  A declared payment reads `verified: false`. Booking's payment view carries the same field, so a screen cannot show a declared payment as
  verified.
- **The lapse stops through Booking's own fact.** Payments publishes `BookingDeclaredPaid` (an integration event) from a domain-event
  handler on `PaymentDeclared`, in the same transaction as the state it describes (the outbox, ADR 11). Booking's reaction marks the booking
  paid through its existing `markPaid`, which records `BookingMarkedPaid` and stops the sweep, exactly as for `BookingPaid`. The booking's
  status does not change.
- **The relationship carries one more contract.** The link Payments → Booking, through the integration event, carries `BookingDeclaredPaid`
  beside `BookingPaid`. The contract is read from the code; the map's `why` is updated to say what the link carries.
- **Who may is asked of Listings, when the command runs.** `DeclarePaidDirectly` is refused unless `IListingActors.managesListing` says the
  caller is the host or a manager or owner of the listing's organisation, as a host's refund is (ADR 36). The command is accepted at once
  (202, an operation id); the refusal is the operation's error.

## Consequences

- A declared payment has no provider id, no pay page and no refund; a cancellation of the booking finds it `declared` and owes nothing, and
  a host refund of it is refused as a payment that is not paid. Money that never went through OpenStay is never refunded or paid out by it.
- A payment that the provider later says succeeded for the same booking is ignored: the webhook is not for a payment under way. The host
  who declared the booking is the one who can see it was never verified.
- Booking's `paid` now means "Payments said it was paid, or the host declared it so". The booking's status and its dates do not change, and a
  declared booking's dates are fixed as a paid one's are (ADR 32).
- A declaration of a payment for a booking the traveller cancelled while it was still due is accepted: Payments does not keep the booking's
  status, and this is the same gap a traveller's payment of a cancelled booking has today.
- A declaration that races the lapse sweep, before Payments has heard the lapse, is accepted, as a payment that races it is today.

## When to revisit

When the host must say how the money was paid (a method, a reference) or who declared it, which would be a fact the payment keeps. When a
declaration must be undone (a refund of cash OpenStay never held), which is a rule of its own. When Payments must refuse to declare a
cancelled booking's payment, which needs the booking's status in Payments through a port or an integration event.
