# 49. Earnings by month: the statement's lines, summed per month of the year

## Context

Feature 48. A host looks at its year month by month: what was charged for its bookings, the provider's fees, what was refunded and
what was paid out, each by when the provider said it happened. The storm (`conventions/storms/earnings-by-month.yaml`) decided the one
hot spot: the figures come from the ledger, as the statement shows them (docs/adr/0037-the-host-statement.md). No context or
relationship is new: the money is Payments' own, and the host is the one the payment already names.

## Decision

- **A query of Payments, read from the statement's committed lines.** `GetMyEarnings` (`GET /hosts/me/earnings?year=YYYY`) reads
  `statement_lines`; it writes nothing and adds no table. A declared payment is on no line, so it counts nothing.
- **Per month, by the provider's moment.** A line's month is the first seven characters of its moment (`YYYY-MM`, UTC), the same moment
  the statement orders by. The year is the days from its first day up to the first day of the next, as the tourist tax's month is.
- **Four figures, sizes never negative.** `charged` is the sum of the charges, `fees`, `refunded` and `paidOut` the sums of their lines
  with the sign turned round (the ledger stores money out as negative). A kind that did not happen in a month is `0` in it.
- **Only months with something.** A month is answered when at least one of its lines of those four kinds exists; the answer is in
  order, oldest month first. A dispute's line (request 39) is not one of the four, so a month with only a dispute is not answered.
- **Who.** The signed-in account reads the bookings of the listings it hosts, as the statement does. An anonymous call is a 401; a year
  that is not written `YYYY` is a 400 with its name (`EarningsYearInvalid`). The transport checks the shape only.

## Consequences

- The figures are what the statement shows: a payout or a refund still pending is on no line and counts nothing, and a payment, refund or
  payout made before the statement was written has no line, as ADR 37 says.
- A month can show a `paidOut` with a `charged` of zero when its bookings were paid in an earlier month: the figures are by the day each
  fact happened, not by the booking's month.
- The sum of a year's months is the statement's movement over that year; this feature does not add a figure the statement lacks.

## When to revisit

When the product wants earnings per listing or per booking (the lines carry the booking, so a listing would be a join), or when a
dispute, a currency or a correction should appear among the four figures.
