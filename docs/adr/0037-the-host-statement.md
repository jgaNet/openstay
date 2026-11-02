# 37. The host statement: a ledger written by each fact the provider confirmed

## Context

Feature 35. A host wants to see where the money of its bookings went: each payment, the provider's fee for it, each refund and
each payout, the oldest first, and the balance they add up to. The storm (`conventions/storms/host-statement.yaml`) decided the one
hot spot: a ledger read model in Payments, written by each fact the provider confirmed. No context or relationship is new: the money
is Payments' own, and the host is the one the payment already names.

## Decision

- **A ledger, written by the facts, in Payments.** `statement_lines` holds one line per confirmed fact, in the application's database.
  It is written by three reactions to the domain events the aggregates already record: `PaymentSucceeded` (a charge and, when it is
  above zero, the fee), `RefundSucceeded` (a refund, as money leaving) and `PayoutPaid` (a payout, as money leaving). A refund or a payout
  still pending, or failed, is not written: only the provider's word that it succeeded or was paid writes it.
- **One line per fact.** The line's id is the fact it comes from: `charge:<payment>`, `fee:<payment>`, `refund:<refund>`,
  `payout:<payout>`. The id is the primary key, so a fact is one line and no other; the reactions do not check for a line they wrote
  before, the bus delivers each message once (ADR 31 and the outbox).
- **The moment is the provider's.** The success events carry the host and the moment the provider said the fact happened: the webhook's
  `created`, in unix seconds, as an ISO time. A word without one is taken as heard now. The aggregates take that moment as a parameter
  (`providerSucceeded`, `refundSucceeded`, `paid`), so the statement is ordered by when the provider said so, not by when it was asked for.
- **The sign.** Money to the host is positive: a charge. A fee, a refund and a payout are negative. A fee of zero is no line.
- **Reads.** `GET /hosts/me/statement?from=&to=` answers `{ lines, balance }` for the signed-in account. The range runs from `from` up to
  the day before `to`, each a day of the calendar written YYYY-MM-DD, in UTC, with `to` after `from`; a range that is not one, or a day
  that is not, is a 400 with its name. Lines are ordered by their moment, then by the order they were written, so a payment's charge comes
  before its fee. The balance is the sum of every line of the host dated before `to`: what OpenStay holds for the host at the end of the range.
  An account that hosts nothing reads no lines and a balance of zero; an anonymous call is a 401.

## Consequences

- A payment, refund or payout made before this feature has no line: the ledger is written from now on. The pilot's database has no
  migrations and no backfill, so a statement shows what the provider confirmed since the feature was deployed.
- A dispute lost (request 39) is a line of its own when that request is made; this feature does not write it.
- The statement lags its fact by the outbox's relay, a moment after the commit, as every reaction does.
- A payout paid after a refund was made reads as a payout and then a refund: the balance may be negative. That is what OpenStay holds.

## When to revisit

When the product wants a statement across hosts or per listing (the lines carry the booking, so a listing would be a join), or when a
dispute, a currency or a correction adds a kind of line.
