# 148. A host completes and manages the payout account in OpenStay's Payouts page, with the provider's embedded components

Date: 2026-12-11. **Accepted**, by the maintainer, in the payouts-page session (`conventions/storms/payouts-page.yaml`). Builds on
ADR 31 (one payout account per host, which only the provider moves), ADR 49 (the schedule) and ADR 147 (a new onboarding link at each
read).

## Context

A host could open a payout account and read it over the API and the assistant, and nothing more: the site had no page for it, and
the onboarding was Stripe's own page, reached by a link that expires within minutes. The maintainer asked that a host do everything on
the platform.

## Decision

- **A Payouts page on the site** (`/host/payouts/`, `/en/host/payouts/`), for a host and for themselves only, as the account is: the
  account's state; a button that opens the account, and nothing opened at the provider before the host asks; the provider's form in
  the page; the payout schedule (ADR 49); and the payouts OpenStay made, by booking (ADR 37).
- **The provider's form is Stripe Connect's embedded components**, loaded in the page with the platform's publishable key
  (`STRIPE_PUBLISHABLE_KEY`) and a short-lived Account Session of the host's account: the onboarding while the account is pending; its
  management (its bank account included), its payouts to the bank and Stripe's notices once it is enabled. Stripe asks the host to sign
  in to it, in a window of its own, where a component needs it; OpenStay neither sees nor keeps what the host gives there.
- **The session is read, not a fact** (`GetPayoutSession`, `GET /hosts/me/payout-account/session`): asked of the provider at each
  read through the port Payments owns (`IPaymentProvider.payoutSession`), kept nowhere; what the host changes, the provider says by
  `account.updated`, as before. Its client secret serves once; the page asks a new session whenever Stripe needs one.
- **The components asked are the full set, and the onboarding alone if Stripe refuses it**, so that a component Stripe does not give
  this platform's Express accounts never keeps a host from onboarding; the session says which components it gives, and the page shows
  only those.
- **Without the components**, the session is the provider's onboarding link (`kind: link`): from the provider over HTTP, and from
  Stripe without a publishable key. With no provider, opening the account is refused by name (`PaymentProviderNotConfigured`), as
  before. A refusal answered at once carries the rule's name (`error`) beside its message, for the page to say it in its words.
- **The assistant keeps the link** (ADR 147), and Stripe sends a host whose link expired, or who finished, to the Payouts page
  (`STRIPE_ONBOARDING_RETURN_URL`, by default `<first web origin>/host/payouts/`), which reads the account again.

## Consequences

- Stripe's dashboard must allow Connect embedded components, and a restricted key needs *Account Sessions* in *Write*.
- The page loads `https://connect-js.stripe.com/v1.0/connect.js`: a Content-Security-Policy added to the site later must allow it
  (`script-src` and `frame-src` `https://connect-js.stripe.com https://js.stripe.com`, `img-src https://*.stripe.com`).
- Whether Stripe gives this platform's Express accounts the management, payouts and notices components is to be seen in test mode;
  the page works with the onboarding alone either way.
