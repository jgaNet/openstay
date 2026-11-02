# 31. Webhooks, as they come: each applied event recorded by its id, in the transaction that applies it

## Context

Feature 29 (`conventions/storms/webhooks-as-they-come.yaml`) says the provider's webhooks arrive late, twice, or out of order, and money must still move once. The storm decided two hot spots: the provider's event id is recorded in Payments in the transaction that applies it, and each state moves only forward, with `succeeded` final.

ADR 27 and ADR 28 had already named the mechanism: each webhook changes things once, recorded by its event id in the transaction that applies it. Until now nothing recorded it. The state machine of a payment already ignores a word about a payment that moved past it, so a late `payment.requires_action` after a success changed nothing. But a provider's repeated word about the payment under way still re-ran the decision: it saved the payment again, bumped its version and published its domain event a second time.

Three facts the storm did not state had to be decided: which events are recorded, when, and what an event that names nothing OpenStay knows does to the record.

## Decision

- **An applied event is recorded by its id, in the transaction that applies it.** `ApplyProviderPaymentEvent` and `ApplyProviderEvent` both record the webhook's own event `id` through the `IProviderEvents` port in Payments, with its type. The insert is `INSERT OR IGNORE` on the id, run on the same writer inside the command's transaction, so it commits with the change it records and rolls back with it. A crash before the commit leaves neither, and the provider's redelivery applies the event once; a crash after the commit leaves both, and the redelivery finds the id and changes nothing.
- **A delivery of a recorded event changes nothing and is answered 2xx.** The handler checks the record after it finds the aggregate the event names, and returns before the decision; the provider is told it was handled.
- **A missing event id is refused as the other malformed bodies are: ignored.** Without an id a delivery cannot be told apart from its repeat, so nothing is applied to it.
- **Only an event about something OpenStay knows is recorded.** A payment or a payout account nobody here opened records nothing, so that a delivery after the aggregate is opened (the ADR 28 and ADR 29 retry) can still be applied. Events of other types (`payout.*`, `refund.*`) are answered 2xx and recorded nowhere, as before.
- **Each state moves only forward, as before.** A payment moves from under way to waiting for action, or to paid or due; `succeeded` is final, and a word about a payment that is not the one under way is ignored. A payout account keeps the `created` order of ADR 28. Refunds and payouts (features 30 to 33) are not in the application yet, so their states are decided when they are built.

## Consequences

- No new context and no new relationship: the storm lists none, and the record belongs to Payments' own database.
- The `provider_events` table is new, with the application's other tables; existing database files must be recreated, as with the earlier Payments tables, since there is no migration.
- A duplicate `payment.requires_action` no longer saves the payment again, so the payment's version and its `PaymentRequiresAction` fact are made once per event.
- The record grows by one row per applied webhook. It is kept, not swept: a sweep of old records is a later decision, made when the table is large.

## When to revisit

When the provider's event ids are no longer unique across its accounts or its test and live modes, the record needs the account too. When the record is large enough to matter, a sweep of old rows needs its own decision.
