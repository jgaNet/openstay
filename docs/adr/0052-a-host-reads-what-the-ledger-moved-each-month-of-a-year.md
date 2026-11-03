# 52. A host reads what the ledger moved each month of a year, by the provider's time

## Context

A host looks at their year month by month (feature 48, `conventions/storms/earnings-by-month.yaml`): what was charged for their bookings,
the provider's fees, what was refunded and what was paid out, in each month something happened. The product's owner decided the question
before any code: the figures come from the ledger, as the statement does (ADR 39), and no new context or relationship is needed. Payments
already holds every line the figures are made of, each stamped with the day the provider said it happened.

## Decision

- **The source is the ledger, read as the statement reads it.** `GET /v1/hosts/me/earnings?year=YYYY` is a query in Payments over
  `payments.ledger_lines`, the same lines the statement lists. No table is added and no word is applied differently.
- **A month is the month the provider said the movement happened in.** A line's month is the first seven characters of its `at`, an ISO
  time in UTC, and the year is the first four. A movement is in the month of its provider's `created`, as the statement's day is.
- **The four amounts are the ledger's lines of four types, with the sign the host reads.** `charged` is the charges, `fees` the provider's
  fees, `refunded` the refunds and `paidOut` the payouts. The ledger keeps fees, refunds and payouts negative, so each is flipped to a
  positive amount in cents. A kind that did not happen in the month is `0`.
- **Only the months with a movement are answered, oldest first.** A month is listed when it has a charge, a fee, a refund or a payout. A
  month with nothing is not listed, and a year with nothing answers `[]`.
- **Disputes are not among the four amounts.** A dispute line (ADR 43) is a loss the provider decided, not a refund or a payout, and the
  request names exactly four amounts. A month holding only disputes is therefore not listed; this is the one choice that is open to the
  product's owner, and the amount is one `dispute` line away from being shown when they decide it.
- **The year is a real year, written YYYY.** `EarningsYear` refuses anything else (`InvalidEarningsYear`, a 400 whose message names the
  rule); the shape is checked by the transport only. A host reads only their own bookings, as the statement does.
- **The port is its own.** `IEarningsQueries` is a port of Payments' ledger adapter, a read model `MonthEarningsReadModel` answers it, and
  the query `GetMyEarnings` is a handler of the same Module as the statement. A query returns a read model, never an aggregate (ADR 39).

## Consequences

- Payments gains a query, a route, a value object for the year and a read port. No table, no context, no relationship and no event is new.
- Declared payments (ADR 40) write no ledger line, so they count nothing here either, as on the statement.
- The grouping scans the host's lines of the year through the existing index on `(host_id, at)`; nothing needs an index of its own.
- A line's mistake is still a provider's word to correct, not a row to fix, so the figures can be read again later and agree.

## When to revisit

When a host reads years of lines at once, the months become a stored total per host and month, written by the same words in the same
transaction, as ADR 39 says for the balance. When the product's owner decides disputes are shown, the dispute line joins the amounts as a
fifth kind and the response gains a field for it.
