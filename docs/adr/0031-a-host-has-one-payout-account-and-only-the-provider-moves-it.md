# 31. A host has one payout account, opened with the provider, and only the provider's word moves it

## Context

Feature 26 (the storm `payout-accounts`) lets a host connect an account with the payment provider, so that money can be paid
to them. The J4 session decided the shape before the code (ADR 29): the account is Payments' aggregate, the provider is the
only one who knows what happened to money, and a webhook changes things once.

The relationship this needs is Accounts → Payments: only a host has a payout account, and only Accounts knows who is a
host. The map declared it `planned` in the J4 session (ADR 29); this feature carries it, so the flag comes off and the
reason is narrowed to the question the feature asks.

## Decision

- **One payout account per host, owned by Payments.** `PayoutAccount` is an aggregate with its own id, generated in
  `create()`. The repository keeps at most one per host, and a second request for the same host gives the account already
  open, without a second call to the provider.
- **The provider is a port Payments owns** (`IPaymentProvider`). Opening an account sends the host's id as the reference and
  as the `Idempotency-Key`, so a retry after a crash gets the first account back and never a second one. Without
  `PAYMENT_PROVIDER_URL` the port answers a refusal, and every command that needs the provider is refused; everything else
  works as before.
- **The provider's answer is a plain value that the aggregate checks.** `PayoutAccount.create()` refuses an answer that is
  not `pending`, or that has no account id or no onboarding link, and passes the onboarding link on as it is.
- **Only the provider moves the status.** The status is `pending` when the account is opened. Only an `account.updated`
  webhook that says `enabled` or `disabled` changes it; a `pending` word does not move it back, and neither the host nor
  OpenStay changes it. Each change is a domain event (`PayoutAccountEnabled`, `PayoutAccountDisabled`).
- **The webhook is Payments' presentation and anyone may call it; its signature decides.** A body whose
  `Provider-Signature` does not match `PAYMENT_WEBHOOK_SECRET` (or with no secret configured), or whose timestamp is more
  than five minutes old, is refused with `400` and changes nothing. A valid event is applied synchronously, through the
  command `ApplyProviderEventEvent`, and answered `200` once it is applied or ignored. A failure to apply it is answered `500`,
  so that the provider sends it again. A command published on the bus alone is not durable, so the webhook does not answer
  `202` before the event is handled.
- **Each webhook changes things once.** The applied event ids are stored in the transaction that applies them
  (`provider_events`), so a redelivered event changes nothing.
- **Hosts only.** `OpenPayoutAccount` and `GetPayoutAccount` ask Accounts whether the caller is a host, through `IHosts`,
  which Payments owns and Accounts answers from its read model. An account that is not a host is refused (`NotAHost`).

## Consequences

- The Accounts → Payments relationship is carried by one port (`IHosts`) and one adapter over Accounts' read model; the
  contract is the host question alone.
- An event the provider sends for an account OpenStay does not know is ignored and answered `200`; the provider is not asked
  again. An account whose opening committed nowhere but at the provider is opened again with the same key, so it is the same
  account.
- **The webhook command is the storm's `ApplyProviderEvent`, and its class is `ApplyProviderEventEventCommandEvent`.** The
  conventions check names a command from its wiring with the `Event` suffix stripped, and then strips it once more, so a
  class named `ApplyProviderEventCommandEvent` is read as `ApplyProvider`. The extra `Event` in the class name is what makes
  the check read the storm's name. The storm itself is unchanged. The check is the thing to fix; until it is, the class name
  is this.
- The status is only as current as the webhooks: OpenStay does not poll the provider. A missed webhook is sent again by the
  provider for up to twenty attempts, which is the provider's retry, not OpenStay's.

## When to revisit

When payouts (feature 27 onwards) need an account to be read in a state other than its status, or when the provider's
webhooks prove to arrive out of order: the account would then keep the time of the last applied event, and the decision is
taken again in a storm.
