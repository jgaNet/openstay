# 30. Money becomes a context, and pricing will

## Context

Twenty-five more requests (26 to 50) were decided with the product's owner, before any of them was written: payments through a provider the tests play, refunds, payouts, disputes, reconciliation, receipts; the storage moved to PostgreSQL; pricing that keeps growing (extra guests, last-minute prices, promotion codes, prices for many nights); a traveller's export, and closing an account. Each comes with its storm, in `conventions/storms/`.

## Decision

- **Payments is a context of its own** (supporting): payments, refunds, payouts, the ledger, disputes, reconciliation and receipts. It believes the provider, and only the provider, and keeps it behind a port it owns. A direct payment the host declares stays in it, as a payment that never went through the provider.
- **Booking and Payments speak by integration events, both ways.** Booking says a booking was confirmed, cancelled or lapsed, with the amounts; Payments says a booking was paid. Booking keeps "paid" as its own fact, so that the lapse is its rule. A booking shows its payment through a port Booking owns.
- **Each webhook changes things once,** recorded by its event id in the transaction that applies it, and a payment, a refund or a payout only moves forward.
- **Work nobody asks for** (lapses, payouts, retries) runs as scheduled sweeps, every `JOBS_INTERVAL_SECONDS`, each a command with the time as a parameter.
- **Administrators** are Accounts' to decide, from `ADMIN_EMAILS`.
- **PostgreSQL** (feature 40): one database, one schema per context.
- **Pricing is declared now, empty,** and becomes a context at feature 41: the prices move there from Listings, as that feature's architecture task.
- **The new relationships are declared `planned`** in the domain map, with their reasons.

## Consequences

Two contexts are declared before any code needs them, so that each storm can name them. A planned relationship nothing carries yet is allowed until its feature carries it.

## When to revisit

When Pricing's move at feature 41 shows the split was not worth its cost: the record of J4 measures it.
