# 30. Strong authentication: a payment the traveller must act on at the provider

## Context

Feature 29 (`conventions/storms/strong-authentication.yaml`) lets a bank hold a payment until the traveller proves it is them. The provider says so with `payment.requires_action`. The storm decided one hot spot: a payment has a state `requires_action`, with the provider's `actionUrl`, reached only from an earlier state. It named one event, `PaymentRequiresAction`, in Payments, and no link to another context.

Three facts the storm did not state had to be decided: which state the webhook may move a payment from, where the `actionUrl` is kept and how it is answered, and what a traveller who asks to pay again is given.

## Decision

- **Only a payment under way moves to `requires_action`.** `payment.requires_action` moves the payment the provider names from `pending` to `requires_action`, with its `actionUrl`, and records `PaymentRequiresAction`. A word about another payment, or one that already waits for action, is ignored; a repeated word changes nothing.
- **The provider's word still decides the end.** A payment waiting for action is still open with the provider: `payment.succeeded` makes it paid, and `payment.failed` makes it due again, as for a payment under way. Both clear the `actionUrl`. A traveller who never acts leaves the payment in `requires_action`.
- **The `actionUrl` is kept with the payment.** It is one column of the payment, next to the `payUrl`. It is refused as a value only when it is not a non-empty string, and then the word is left unheard, as the other malformed webhooks are.
- **Asking to pay again gives the payment back, with its `actionUrl`.** `PayBooking` answers `{ paymentId, payUrl, actionUrl }` for a payment waiting for the traveller. `actionUrl` is `null` for a payment under way without an action, and never a second payment is started.
- **Booking shows the new status through the port it already owns.** `IPaymentStatus` answers `requires_action` with the `actionUrl`, and `GET /bookings/{id}` shows it in `payment`. A change of dates is refused while the payment waits, as it is while it is under way.

## Consequences

- No new context and no new relationship: the storm lists none, and Booking's existing port carries the state.
- The `payments` table gained a column, `action_url`. Existing database files made before this feature must be recreated; there is no migration, as there was none before (ADR 29).
- The pay answer gained an `actionUrl` field that is `null` for a payment under way, so a client reads one shape for every ask.

## When to revisit

When the traveller's action has a deadline, or when the provider sends an action again after a payment is paid. Either needs the payment's history, not only its last word.
