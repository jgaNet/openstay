# 31. A host opens a payout account with the provider, and only the provider enables it

## Context

Money goes through a payment provider (ADR 30). To be paid, a host needs an account with it. The provider alone knows what became of an account, and tells OpenStay by webhook.

## Decision

- **`PayoutAccount` is Payments' aggregate**, one per host. `OpenPayoutAccount` asks the provider, through the `IPaymentProvider` port Payments owns, under an idempotency key of the host's own (`payout-account:<host>`), and keeps the answer; asking again gives the account already kept, without asking the provider. The provider's id is the account's public id, and the onboarding url is passed on as given.
- **Only a host** has one: Payments asks Accounts "is this a host?" through the `IHosts` port it owns, answered over Accounts' roles. This carries the relationship Accounts → Payments, no longer `planned`.
- **The status is the provider's word.** `ApplyProviderEvent` applies an `account.updated`; the aggregate ignores a word older than the last one heard (by the event's `created`), so a late retry does not undo a newer fact. Other event types, and accounts OpenStay does not know, are ignored and answered as handled, so the provider stops retrying.
- **The webhook route checks the signature** (`Provider-Signature: t=…,v1=…`, HMAC-SHA256 of `<t>.<body as sent>` under `PAYMENT_WEBHOOK_SECRET`, at most five minutes old) in Payments' presentation, over the raw body, and refuses with 400 before anything is decided. Without a secret every webhook is refused. A valid one is accepted with `202 { operationId }`.
- **Without `PAYMENT_PROVIDER_URL`** the server starts; what needs the provider is refused as `PaymentProviderUnavailable`.
- Each webhook is applied by its nature once (a status set to what it already is changes nothing); the table of processed event ids ADR 30 mentions arrives with the first webhook that moves money.

## Consequences

Payments has its first aggregate, table (`payout_accounts`), routes and port. Later payment features add their ports beside `IPaymentProvider`.

## When to revisit

When a provider event must be applied exactly once whatever its kind: the id log of ADR 30 then covers account events too.
