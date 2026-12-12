# 152. A Stripe payout account asks card payments beside transfers, and still never takes a payment itself

Date: 2026-12-12. **Accepted**, by the maintainer, when Stripe refused the first live payout account. Amends ADR 147 (an account
opened with the `transfers` capability alone).

## Context

OpenStay opened each host's Express account with the `transfers` capability alone: the platform takes the traveller's payment and
transfers the host's share (ADR 37), so the host's account never charges a card. In live mode Stripe refused the first account:
"Your platform needs approval for accounts to have requested the `transfers` capability without the `card_payments` capability."
An account with transfers alone is opened only for a platform Stripe has approved for it, on a request to its support, answered in
its own time.

## Decision

- **An account is opened with `card_payments` requested beside `transfers`** (`StripePaymentProvider.openAccount`), the pair
  Stripe opens for any Connect platform without asking.
- **Nothing else changes.** The traveller still pays the platform through Checkout, and the host is still paid by a transfer
  (ADR 37, ADR 118): OpenStay never makes a charge on a host's account. An account is still `enabled` once its `transfers`
  capability is active and its payouts are enabled (ADR 147), whether `card_payments` is active, pending or `charges_enabled` true.

## Consequences

- A host can be given a payout account now, without waiting for Stripe's approval.
- Stripe's onboarding asks the host what an account that may take card payments needs (the business, its activity, its
  statement descriptor), more than an account that only receives transfers; the embedded onboarding (ADR 148) asks it.
- An account with `card_payments` is opened under Stripe's full service agreement, so a host must be in a country where the
  platform may open such accounts; the recipient agreement, for hosts elsewhere, needs transfers alone.
- Going back to transfers alone, once Stripe approves the platform for it, is this one parameter: the accounts already opened keep
  the capabilities they have.
