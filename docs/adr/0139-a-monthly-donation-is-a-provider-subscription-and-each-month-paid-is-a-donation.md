# 139. A monthly donation is a subscription at the provider, each month paid is a donation, and a lapse is told to its donor

## Context

OpenStay takes no commission (docs/brief.md §2.1): what it costs to run is paid by what people choose to give (§2.3), shown month by
month beside its costs (ADR 83). A one-off donation (ADR 82) is given once; a person who wants to support OpenStay every month has to
come back every month. On 10 December 2026 the owner decided monthly donations in a session (the storm
`conventions/storms/monthly-donations.yaml`): who takes the money each month, how a month counts, what the donor may do with a
pledge, what a month the provider cannot take means, and that the donor is told when a pledge lapses.

## Decision

- **A monthly donation is Sustainability's** (`MonthlyDonation`, `POST /monthly-donations`): its donor, its amount in cents (at least
  100, as a donation's), whether it is public and its name. It is `pending` until the provider takes a first month, then `active`;
  `stopped` by its donor, `lapsed` when the provider gives up a pledge that ran, or `abandoned` when it gives up one whose first month
  was never paid, are ended, and final. Its id is born when it is pledged, and every
  later fact about it carries that id (DOMAIN-IDENTITY).
- **The provider takes each month, as a subscription.** Sustainability says `MonthlyDonationPledged`; Payments opens a
  `DonationSubscription` of its own, asked of the provider once under `monthly-donation:<id>` and the monthly donation's own
  idempotency key, and the donor pays its first month on the provider's page, read through `DonationPayments` as a donation's is.
  The provider retries a month it could not take and handles strong authentication; OpenStay schedules no charge of its own. Stripe's
  subscription is a Checkout Session in subscription mode; its invoices paid and its end are read into OpenStay's words
  (`subscription.charged`, `subscription.ended`) by the webhooks' adapter, keyed by the reference the subscription carries.
- **Each month paid is a donation.** Payments says `MonthlyDonationCharged`, with the provider's charge id, the amount and the fee,
  once per charge; Sustainability records a `Donation`, paid at once (`DonationReceived`), naming the monthly donation, which opens no
  payment of its own. Transparency, the public donors and the donor's own donations count it with nothing changed; the fee is kept in
  Payments' fee ledger as a donation's (ADR 83). A charge counts once: the monthly donation keeps the charges it received. A charge
  that arrives after a stop is still money given, and counts.
- **The donor stops it or changes its amount** (`POST /monthly-donations/{id}/stop`, `POST /monthly-donations/{id}/change-amount`).
  A stop takes no month after it and refunds none before it; Payments ends the subscription at the provider at the end of the month
  already paid. A new amount is taken from the next month on, and only of an active pledge (`MonthlyDonationNotActive`: a pledge whose
  first month is not paid is stopped and pledged again). Only the donor may do either (`MonthlyDonationNotYours`); an ended pledge
  refuses both (`MonthlyDonationEnded`).
- **A lapse is told to its donor: a new relationship Sustainability → Notifications.** When the provider gives up, Payments says
  `MonthlyDonationLapsed`; Sustainability marks the pledge lapsed and says `MonthlyDonationInterrupted` in its public words, with its
  donor and its amount; Notifications owes the donor one notice under the monthly donation's id, in their language, which cannot be
  turned off: the donor gave nothing more and did not ask for it to end.

## Consequences

- The provider port gains three requests: open a subscription, change its amount, end it. A provider without subscriptions refuses
  them, and a pledge is refused by name without a provider (`NoPaymentProvider`), as a donation is.
- A pledge whose first page is abandoned is `abandoned` once the provider's page expires (a day, at Stripe: `checkout.session.expired`
  in subscription mode is read as the subscription ended); its donor gave nothing and is not told. OpenStay runs no sweep of its own.
- Each month paid writes its charge and its fee in the donations' ledger under `monthly-donation:<id>`, and the provider's side of
  reconciliation finds that reference through the charge's invoice and its subscription (ADR 41).
- A donation's view names the monthly donation it came from (`monthlyDonationId`, null for a one-off donation).
- Notifications learns a fact of Sustainability's for the first time; it reads only the integration event, through an anti-corruption
  handler, and nothing of the donation's money.
