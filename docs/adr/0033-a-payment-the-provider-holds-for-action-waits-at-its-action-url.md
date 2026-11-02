# 33. A payment the provider holds for the traveller's action waits at its action url

## Context

A bank may ask a traveller to prove it is them before it lets a payment through (J4 session, feature 28). The provider then holds the payment and says so by webhook (ADR 31, ADR 32), giving the url where the traveller acts. Until then the payment is under way, and nothing in the booking moves: the provider alone decides, by a later word, whether the money came. The storm for the feature decided one state, `requires_action`, reached from an earlier state (U4), and no new context or relationship: Booking reads the payment through the port it already owns (ADR 32).

## Decision

- **A payment under way may wait for the traveller's action.** The provider's `payment.requires_action`, about the payment under way, moves it from `pending` to `requires_action` and stores the `actionUrl` it gave. A word about a payment OpenStay did not give, or about a payment not under way, is ignored; an empty url is refused. The same word again changes nothing and is not recorded twice. The state is reached only from `pending`: nothing else can hold a payment the provider has not opened.
- **The payment stays so until the provider decides.** `payment.succeeded` makes it paid, as it does from `pending`, with the fee given. `payment.failed` makes it due again, for a new payment, as it does from `pending`. A traveller who never acts leaves it where it is: OpenStay does not time it out.
- **Paying again gives the same payment, with its action url.** `PayBooking` answers the payment under way as before, and adds `actionUrl` to its answer only while the payment waits for the traveller. A pending payment answers as it did.
- **Booking reads the action url through the same port.** The payment view Booking is given carries `actionUrl` only while the status is `requires_action`. A date change is still refused once a payment is under way, which covers this state, since it is not `due`.
- **The transition is recorded.** The aggregate records `PaymentRequiresAction` with the booking, the provider's payment id and the action url; no subscriber reacts to it yet.

## Consequences

- The `payments` table has one new column, `action_url`, added in place for a database made before this decision. The API's answers only gain fields: `payment.actionUrl` and the pay answer's `actionUrl`, each present only when the traveller must act.
- A traveller's action is not seen by OpenStay: the provider's later word is the only thing that moves the payment on, as it is for every state (ADR 32).

## When to revisit

When a traveller must be told, by a notice, that the bank is waiting for them: that is a reaction to `PaymentRequiresAction`, and it would be a policy in Payments. When a payment that waits too long should be given up: that needs a time the provider does not give, and the domain would have to decide it.
