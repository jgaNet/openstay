# 50. A host reads their earnings by month from the statement ledger, and a lost dispute counts with the refunds

## Context

Feature 48 (the storm `earnings-by-month`) lets a host look at their year month by month. The storm decided one hot spot before the code:
the figures come from the ledger, as the statement does (ADR 39). The product asks, for each month in which something happened, what was
charged for the host's bookings, the provider's fees, what was refunded and what was paid out to them, each by when the provider said it
happened, as on the statement.

The storm does not say which movements are "refunded", nor how a month is cut. The ledger already has five kinds of line (ADR 39, ADR 43):
a charge, a fee, a refund, a payout and a dispute the provider said was lost. A lost dispute is money the bank takes back from a payment
the traveller made, which is what a refund is for the host, though the traveller did not ask for it.

No context and no relationship is new: the query reads Payments' own ledger, and the host is asked of Accounts through the port Payments
already has (ADR 31). The map is unchanged.

## Decision

- **The figures are the ledger's.** Each month is summed from the statement's lines (ADR 39), so the earnings and the statement can never
  disagree about a movement. Nothing is read from payments or payouts themselves.
- **A month is the UTC month of the instant the provider said a line happened.** The statement's range is cut the same way (ADR 39), so a
  line lands in the same month in both. The year runs from its first instant, inclusive, to the next year's, exclusive.
- **Four amounts, each a magnitude in cents.** `charged` is the charge lines. `fees`, `refunded` and `paidOut` are the negated sums of
  their lines: the ledger keeps money leaving the host as negative, and the product asks for amounts that are positive.
- **A lost dispute is counted with the refunds.** `refunded` is the refund lines and the dispute lines together. The product names four
  columns and no fifth, so the dispute takes the column of what the bank took back. This keeps `charged − fees − refunded − paidOut` equal to
  the month's movement in the ledger, which the statement's balance also reads.
- **Only months with a line, in order.** A month with no line is absent. A kind with nothing in a month is 0, so every field is a number;
  the amount of a kind that happened is positive.
- **The year.** `year` is four digits, from 1000 to 9998 (the next year must also be written with four). Anything else is refused with 400,
  with the reason the domain gave. The domain decides the year; the transport checks only that the parameter is present.
- **Who.** A host, for their own bookings. A caller who is not a host is 403, as the statement and the payouts are (ADR 37, ADR 39).

## Consequences

- A host's earnings for a month can differ from the sum of their bookings' prices: an unpaid booking, a payment not yet confirmed, or a
  payment the provider has not yet said succeeded does not appear, because the ledger does not hold it yet. This is the statement's rule,
  kept on purpose.
- The month is UTC. A payment confirmed at 23:30 on the last day of a month in a timezone east of UTC lands in the next month. The host's
  timezone is not kept, as ADR 39 does not keep it either.
- A dispute is shown as a refund. A host who needs to tell a chargeback from a refund reads the statement, which keeps the line's type.
- The query sums the whole year on each read. The ledger grows with the host's bookings, which is the pilot's scale; an index on
  `(host_id, at)` already serves the range.

## When to revisit

When a host needs the figures in a currency or a timezone of their own, or a chargeback needs a column of its own: a storm of its own, and
this decision taken again.
