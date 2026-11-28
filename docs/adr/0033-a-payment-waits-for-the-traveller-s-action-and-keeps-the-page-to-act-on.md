# 33. A payment waits for the traveller's action at the bank, and keeps the page they act on

## Context

Feature 28 (the storm `strong-authentication`) lets a bank ask the traveller to prove it is them: the provider may hold a
payment until they act. The storm was decided before the code, with one hot spot decided: the payment has a state
`requires_action`, with the provider's `actionUrl`, reached only from an earlier state. No new context and no new
relationship between contexts is needed: Payments owns the payment, and Booking shows it through the `PaymentStatus` port
that already exists (ADR 32).

Building it showed three things the storm did not say, each needed to keep the decisions it did make:

- The state is reached from `pending`, the payment under way. A `payment.requires_action` that arrives before the payment is
  under way, or after it is decided, is nothing new for it.
- The payment leaves `requires_action` the same way it leaves `pending`: by the provider's `payment.succeeded` (paid) or
  `payment.failed` (due again, with a new attempt). The traveller acting is not an event OpenStay receives; only the
  provider's word moves the payment (ADR 32).
- Asking to pay while the payment waits for the traveller gives the same payment and its page, as it does while pending.

## Decision

- **`Payment` has the state `requires_action`**, reached by `receiveRequiresAction()` from `pending` only, and records
  `PaymentRequiresActionEvent` (the storm's `PaymentRequiresAction`). It keeps the `actionUrl` the provider gave; a
  requires-action answer without one is refused, and so is one whose `amount`, if given, is not the amount owed. A
  requires-action answer for a payment that is not pending, or is already waiting, changes nothing.
- **Success and failure apply from both under-way states** (`pending` and `requires_action`). Each clears the `actionUrl`.
- **`ApplyPaymentEvent` takes `payment.requires_action`** with the other two payment webhooks, and the webhook route applies
  it to the payment first, as it does the others (ADR 29, ADR 32).
- **Paying again** returns the same payment for either under-way state, and the answer carries `actionUrl` while the payment
  requires the traveller's action: `{ paymentId, payUrl, actionUrl }`. `payUrl` is still the page the payment was asked on.
- **Booking's payment view** carries `status: "requires_action"` and `actionUrl` in `GET /bookings/{id}` only while the
  payment requires the traveller's action. Otherwise the view has no `actionUrl`, so the shape of the other states is unchanged.
- **Storage** adds `action_url` to `payments`, added to an existing database the way Booking's columns are.
- **Changing the dates** is refused for `requires_action` as it is for `pending` and `paid`: Booking refuses any status other
  than `due`.

## Consequences

- An answer or a view that carries `actionUrl` says the traveller must act; one without it does not. A screen that shows the
  page to act on reads it from that field, and needs no other fact.
- A payment waiting for the traveller can be left there forever if the provider never says more: as with `pending`, OpenStay
  does not poll the provider, and a lapse of an unpaid booking is a later feature (J4 session).
- The traveller's acting is not observed by OpenStay: the page is the provider's, and it is the provider's word that decides.

## When to revisit

When the traveller's action must be observed by OpenStay itself (a return page, a timeout), or when a payment that waits for
action must lapse with its booking (features 31 and onwards).
