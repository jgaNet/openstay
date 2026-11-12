# 83. Transparency is read by Sustainability from the read models of Booking, Payments and Accounts, and a month's running costs are an audit entry

## Context

Request 82 (`conventions/storms/transparency.yaml`) lets an administrator enter what running OpenStay cost in a month, and lets anyone
read, for that month, the bookings confirmed, the provider's fees, the donations paid, the running costs and what each booking cost. The
storm, decided with the product's owner before the run, placed the figures in Sustainability, the context of what people give to OpenStay,
and asks Booking, Payments and Accounts for their facts through ports Sustainability owns. No new context is needed: Sustainability already
exists (ADR 82), and its relationships with Booking and Payments are already declared for donations.

## Decision

Sustainability keeps the running costs (one amount per month, replaced when entered again) and reads the figures of a month. It asks:

- Booking, through the port `MonthlyBookings`, how many bookings were confirmed in the month: the bookings whose history has a
  `confirmed` step in it, whether made confirmed at once or accepted by their host. Answered from Booking's read model. Booking already
  carries the link (TravellerBookings, ADR 82), so the contract is added to it, not a new relationship.
- Payments, through the port `ProviderFees`, what the provider's fees were in the month, for the payments that succeeded: booking payments
  and donations alike. Answered from Payments' read model. Payments already carries the link (DonationPayments, ADR 82).
- Accounts, through the port `IAdministrators`, whether the caller is an administrator, decided from `ADMIN_EMAILS`. This is the one new
  relationship, `Accounts → Sustainability`, declared in the domain map as `owned-port`, as Regulations and Backoffice ask it.

Sustainability keeps the donations it already has: the amounts of the donations whose `paid_at` falls in the month, before the provider's
fee.

**The fee is written with OpenStay's clock, not the webhook's.** The host's statement ledger stamps a fee with the provider's `created`
time (ADR 39), which is right for a statement and wrong for a month: the feature counts a payment in the month in which OpenStay learned
it succeeded, whatever time the webhook carries. So Payments keeps a ledger of its own, `provider_fees`, one line per succeeded payment,
written in the transaction that makes the payment paid, at the clock's moment, keyed by the provider's payment id so that a repeated
webhook counts once. Both the booking's and the donation's success write it.

**Months are read in UTC** by the clock, as the donation month is (request 81); a `YYYY-MM` that is not one is refused.

**The cost per booking** is the running costs plus the provider's fees of the month, divided by the bookings, rounded half up to the cent
in integer arithmetic, and `null` when there was no booking. It is computed in Sustainability's domain, from the figures alone.

**Running costs are an audit entry.** Setting a month's running costs records `RunningCostsSet`, and Sustainability's policy on it says
`AdministratorDecided` to Backoffice, with the action `running-costs-set`, the month as the subject, no note and the clock's moment. Backoffice
writes it down once as any administrator decision (ADR 70). Only an administrator may set running costs: the command's guard refuses anyone
else with `NotAllowed`, which the route answers as `403`, as Regulations does (ADR 81).

## Consequences

- A new relationship between two contexts is declared before its code is merged: `Accounts → Sustainability` (`owned-port`, Administrators).
- Payments' `ApplyPaymentEvent` and `ApplyProviderDonationEvent` handlers take the clock and write `provider_fees`. A success applied before this
  feature has no line, so its fee counts in no month: the feature starts counting at its deployment, and no fee is invented for the past.
- The statement, the earnings and reconciliation are untouched: they keep the provider's times, and nothing reads `provider_fees` but the
  transparency figures.
- A month's running costs are a row per month, replaced by a version-checked update (CONC-OPTIMISTIC), as a city rule is (ADR 81).
