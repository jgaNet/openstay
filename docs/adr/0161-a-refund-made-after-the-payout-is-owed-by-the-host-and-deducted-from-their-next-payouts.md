# 161. A refund made after the payout is owed by the host, and deducted from their next payouts

Date: 2026-12-16. **Accepted**, as part of the fixes of the security audit of December 2026, closing what ADR 156 left open. Amends
ADR 37 (a host is paid once per booking), ADR 38 (a failed payout gives way to a new one), ADR 39 (the host's statement) and ADR 75
(a claim decided for the traveller is refunded); leaves ADR 140 unchanged.

## Context

A payout pays a booking what `Payment.hostPayoutOn` computed when the sweep opened it: what was paid, less the provider's fee and every
refund owed so far (ADR 37). ADR 140 refuses the host's own refund once a payout is live (`RefundAfterPayout`), and ADR 118 holds the
payout while a claim opened from the check-in day is undecided. But a claim can be opened up to 14 days after the check-out, long after
the arrival is settled and the host paid; decided for the traveller with an amount, it is refunded all the same (ADR 75), through the
provider, from Akoste's balance. ADR 156 recorded the gap: the platform paid the refund, and nothing recovered it from the host.

Two ways were open:

- **A transfer reversal at the provider**: ask the provider to take the money back from the host's connected account. The payment
  provider port (`IPaymentProvider`) has no such operation, nor has its fake, nor the HTTP provider; Stripe's transfer reversals work
  only on the transfer of the charge, fail when the connected account's balance is short, and say nothing for a provider without
  connected accounts. Nothing of it is half-built.
- **A ledger of what a host owes Akoste**, repaid from their next payouts: it works with every provider, moves no money of its own, and
  is decided entirely in Payments' domain.

## Decision

- **What a host owes is a `HostDebt` aggregate in Payments**, one per host and currency (a payout never mixes two, ADR 86), kept as
  movements: `incurred`, `deducted`, `restored`, `cancelled`. What was owed and what was deducted are two values, kept apart; the
  balance is read from them and never goes below zero.
- **A refund owed on a booking whose payout is live** (owed, asked of the provider or paid: its amount is fixed) **is incurred by the
  host**, up to what that payout paid for the booking, refunds after it counted together; the same refund heard twice counts once. The
  claim's reaction (`ClaimRefundDecided`) reads the booking's live payout in the transaction that owes the refund, so a payout opened
  after the refund, which already pays the booking less it, makes the host owe nothing. Records `HostDebtIncurred`.
- **The sweep deducts what is owed from the next payout it opens for the host in that currency**, as it opens it, in the same
  transaction: up to all the payout's bookings earned, the rest carried over to the next. The payout keeps what each booking earned and
  carries what it deducted (`deducted`); the provider is asked for the rest. A payout the debt takes whole moves no money: it is not asked
  of the provider, reads `paid` at once and records `PayoutPaid` for no amount. Records `HostDebtDeducted`.
- **A payout the provider says failed** gives back what it deducted (`restored`), and no longer counts what refunds made after it was
  opened made the host owe (`cancelled`), since the payout that gives way to it pays the booking less every refund already (ADR 38).
  Records `HostDebtRestored`.
- **The host's statement** reads what was paid: a payout's lines are its bookings less what it deducted, in their order (ADR 39); a
  payout taken whole has no line, since no money moved.
- **The host sees it**: `GET /hosts/me/payouts` (and `get_my_payouts`) answers `{ items, debts }` — each payout with what it
  `deducted`, and per currency what the host `owed` with its movements, the most recent first. The site's payouts page says what is
  owed when something is, and beside each payout what it deducted, in French and English. The list was an array; it is now under
  `items`, the shape the assistant already read.
- **The host is told once per refund**: Payments publishes `HostDebtIncurred` (`movementId`, `hostId`, `bookingId`, `amount`,
  `currency`, `owed`, `incurredAt`), a new contract of the existing Payments → Notifications relationship; Notifications owes the host
  one notice, by email and in the inbox, in their language, not switched off by a preference.
- The host's own refund after the payout stays refused (ADR 140): this ledger could now carry it, which is a decision of its own.

## Consequences

- A host who is never paid again keeps owing: the debt is shown, never collected by other means. Recovering it otherwise (a reversal, a
  request to pay) is left to the operator.
- A refund incurred against a payout that later fails, after the debt was already deducted from another payout, is cancelled only up to
  what is still owed: the host may then repay it twice, once through the other payout and once through the replacement's lower amount.
  It needs a payout to fail after a refund and after another payout, and is accepted; the movements show it.
- A dispute lost after the payout (ADR 43) is not yet carried by the ledger: its money is still the platform's loss, as before.
- `GET /hosts/me/payouts` changed shape (an array became `{ items, debts }`): the site, the assistant's tool and the tests follow.
- One integration event, one notice kind, a table of debts and its movements, one column on payouts (`deducted`).
