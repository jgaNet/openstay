# 199. A request to Stripe is made again under its key, unless Stripe is certain it did nothing

Date: 2026-12-21. **Accepted**, by the maintainer, who validated the production hardening plan (finding F09 of the audit of
21 December 2026, step C1) and asked for it after the characterization of ADR 198: « Oui, enchaîne sur la PR 3 ».

## Context

Every request that creates something at Stripe carries an idempotency key, made of the thing's id and its attempt and kept with it
(ADR 31, 32, 34): made again under the same key, a request Stripe already did is answered with what it did, never done twice.
`StripeApi` walks to the key's next attempt (`key:2`, `key:3`…) when Stripe replays a refusal, so that a refusal Stripe keeps for a
day under the key (a payout account asked before the platform was verified) does not refuse every retry; and when Stripe holds the
key for other parameters (`idempotency_error`, ADR 152).

The two tests of ADR 198 showed where the walk makes a request twice:

- **A replayed 5xx was walked past.** Stripe replays a 500 under its key as it replays a 400, but a 500 does not say Stripe did
  nothing: the request may have refunded, paid out or held before it failed. The next key is a request Stripe never saw, and it does
  it again.
- **A checkout session was asked with a new expiry at each attempt.** Its `expires_at` was read from the machine's time each time
  (ADR 34), so a retry under the same key, after a crash, a timeout or a version conflict, carried other parameters; Stripe answered
  `idempotency_error`, and the walk opened a second session.

And nothing told apart a refusal from an answer that leaves unknown what Stripe did: everything was `PaymentProviderUnavailable`.

## Decision

- **Each answer that is not a success says what Stripe is known to have done** (`outcome` on `PaymentProviderUnavailable`, in its
  context): `refused` for a 4xx (Stripe did nothing, and says so again under the key); `unreachable` for a 429 or a 409 (a request
  under the same key still in progress: Stripe did nothing yet); `ambiguous` for a 5xx, no answer (a timeout, a lost connection) and
  an answer that cannot be read. The refusal's name does not change: the REST and MCP answers are the same.
- **Only a `refused` answer replayed under the key, or an `idempotency_error`, is walked past.** An `unreachable` or `ambiguous` answer
  is answered as it is, and the request is made again, later, by whoever retries it, under the same key, which Stripe answers with
  what it did.
- **A checkout session is asked with one expiry per key**: chosen at its first asking, given again at every asking under the key while
  that session is open. Once it has expired, nobody can pay on it, and the key is asked with a new expiry: Stripe's `idempotency_error`
  is walked past to a new session, the only one open. The provider keeps the expiries in memory, for as long as Stripe keeps a key
  (a day).

## Consequences

- No request made again after a 5xx, a 429 or a timeout reaches Stripe under a key it never saw: a refund, a payout, a deposit or a
  card check is never made twice by the walk. The walk's ten keys now only follow certain refusals.
- A request Stripe answers with a 5xx it keeps replaying stays refused under that key for a day, where the walk made a new one: the
  operation's `PaymentProviderUnavailable` says so (`ambiguous`), and the reconciliation (ADR 41) and the steps C2 and C3 of the plan
  (requests recorded before they are sent, swept and reconciled) are where it is resolved. This is the price of never doing it twice.
- After a restart, a checkout session asked again under its key while the first is still open gets a new expiry, an
  `idempotency_error`, and a second session: the first was never handed out (its answer did not reach the payment), and it expires
  unpaid within the hour. Step C2, which records the request's parameters with it before it is sent, closes this.
- The two tests of ADR 198 on F09 are ordinary tests now.
