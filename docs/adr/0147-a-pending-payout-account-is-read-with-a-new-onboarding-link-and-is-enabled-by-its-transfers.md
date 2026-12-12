# 147. A pending payout account is read with a new onboarding link, and is enabled once it may receive transfers
> Amended by ADR 152: a Stripe account is opened with `card_payments` requested beside `transfers`, since Stripe opens transfers alone only for a platform it approved; it is still enabled by its transfers and payouts, never by `charges_enabled`.

Date: 2026-12-11. **Accepted**, by the maintainer, when a host asked to be paid through Stripe. Amends ADR 31 (one payout account
per host, which only the provider moves).

## Context

Two things kept a host from ever being paid through Stripe Connect.

- **The onboarding link was stored once and answered forever.** `OpenPayoutAccount` kept the link Stripe gave when the account was
  opened, and every later open or read answered it. A Stripe Account Link serves once and lives a few minutes ("a single-use Stripe
  URL"; an expired or visited one sends the person to `refresh_url`). A host who did not finish at once could not finish at all from
  OpenStay.
- **An account was enabled only once `charges_enabled` was true.** OpenStay opens the account with the `transfers` capability
  alone, since the host never takes a payment there: the platform takes it and transfers the host's share (ADR 37). Such an account
  cannot process charges, so `charges_enabled` stays false, and the account would have stayed `pending`, never paid out.

## Decision

- **A pending account is answered with a new onboarding link, asked of the provider each time** it is opened again
  (`OpenPayoutAccount`) or read (`GetPayoutAccount`), through a port Payments owns, `IPaymentProvider.onboardingLink`: Stripe answers
  a new Account Link of the account; the provider over HTTP answers the account opened under the same key again, with its link. The
  link stored at opening stays the aggregate's, as `create()` checks it (ADR 31), and is no longer what a host is sent to. An enabled
  or disabled account has nothing to complete and is answered as stored, without asking the provider. A provider that cannot give a
  link is the read's refusal: a dead link would only send the host to an error page.
- **Stripe's word `enabled` is the `transfers` capability `active` with payouts enabled** (`capabilities.transfers === 'active'` and
  `payouts_enabled`), read from `account.updated` as before; `charges_enabled` is no longer read. `disabled` is unchanged (a
  `requirements.disabled_reason` that says the account was rejected).

## Consequences

- A host who comes back days later reads a link that works.
- Each read of a pending account asks the provider: a read is no longer answered from storage alone while the account is pending.
- `refresh_url` still sends the host to the site's home: a page that asks a new link and sends the host on to it is the site's next
  step, with the onboarding embedded in OpenStay's own pages.
