# 36. Failed payouts give way to a new payout; a disabled account holds what is due

## Context

Feature 34. The provider can say a payout failed (`payout.failed`): a closed bank account, a mistyped number. ADR 35 made the payout
owed again, as a new attempt of the same aggregate, and the host read it pending. The storm (`conventions/storms/failed-payouts.yaml`)
decided otherwise: a failed payout reads `failed`, and gives way to a new one at the next sweep; a failed payout and its replacement never
both read paid. While the host's account is `disabled` nothing is paid to it. No context or relationship is new.

## Decision

- **`failed` is a final status of `Payout`, and `PayoutFailed` is recorded.** Only a pending payout the provider names fails. A failed
  payout never becomes paid: a late `payout.paid` for it changes nothing.
- **A booking has one live payout, not one payout.** The unique key is the booking among the payouts not failed (a partial unique index),
  so two openings still conflict, but a failed payout stays, as history the host reads, beside its replacement.
- **The sweep opens the replacement.** A paid booking with no live payout, whose account is enabled and whose amount is due, gets a new
  payout, carrying as `attempts` the number of payouts of the booking that failed. The idempotency key stays `payout:<booking>:<attempts>`,
  so asking the provider again for the same payout pays once, and a replacement is a different request.
- **A disabled account holds what is due.** The sweep asks an owed payout only while its host's account is enabled; the payout waits owed
  and is asked once the provider enables the account again. Nothing is opened for a disabled account either.
- **Reads.** `GET /hosts/me/payouts` may answer `failed`.

## Consequences

- The host may read a `failed` and a `pending` payout for the same booking; only one of them can ever be paid.
- The database's table changed (no migrations in the pilot): a database made before this feature is made again.
- A failed payout is replaced without a limit, as a refund is asked again.

## When to revisit

When the product wants the host told of a failed payout, or a limit to the replacements.
