# 28. Payout accounts, the provider behind a port, and the webhook's signature

## Context

Feature 26 brings the first money into Payments: a host connects an account with the payment provider, to be paid. The provider is an outside system that alone knows what happened to money, and it tells by webhook.

## Decision

- **The provider is a port Payments owns** (`IPaymentProvider`, in its words), answered by an HTTP adapter in Payments' Infrastructure. The adapter reads `PAYMENT_PROVIDER_URL` and `PAYMENT_PROVIDER_KEY` when it is called, not at start: a server without them starts, and what needs the provider is refused (`PaymentProviderUnavailable`, 503).
- **One payout account per host**, an aggregate of Payments, unique by host in the table. Opening it asks the provider with the host as reference and idempotency key, then keeps the answer; asking again returns the stored account without asking the provider. Two requests at once end in a concurrency conflict for one of them, whose re-run finds the account.
- **Who is a host** is Accounts' fact, asked through a port Payments owns (`IHosts`), answered over Accounts' roles: the relationship Accounts → Payments of the context map is carried by it.
- **The status is the provider's alone.** Only `account.updated` changes it, through `ApplyProviderEvent`, which anyone may send: the signature is what lets a webhook in. A word older than the last one heard (by the provider's `created`) is ignored, so a retry cannot undo a later status. Any other event, or one about an account nobody here opened, is answered 2xx and ignored.
- **The signature is checked in Payments' Presentation**, on the body as sent (the route keeps the raw string and parses it only after the signature held), with `PAYMENT_WEBHOOK_SECRET` read per request: HMAC-SHA256 of `<t>.<body>`, compared in constant time, refused with 400 when absent, wrong or more than five minutes old.
- **The two routes answer at once** (`answerAtOnce`), as the holds' do: the account, or the refusal, in the body.

## Consequences

A webhook arriving before the opening commits finds no account and is ignored; the provider's own retries, or the host's next read of the status through a later webhook, repair it. The command event of `ApplyProviderEvent` is named `ApplyProviderEventEventCommandEvent`, since the tools strip one trailing `Event` when they read a public name.

## When to revisit

When payments, refunds and payouts (features 27 to 33) need events recorded once by id: the webhook route is where that record would be made.
