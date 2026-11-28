# 39. A host reads a statement of the money the provider confirmed, one line per fact, and the balance up to the range's end

## Context

Feature 35 (the storm `host-statement`) asks where a host's money went: every movement of money of their bookings over a range of days,
the oldest first. A charge brings money in, the provider's fee for it takes some out, a refund and a payout take money out again. A
movement counts when the provider has confirmed it: a refund or a payout still `pending`, or `failed`, is not on the statement. Each line
is dated by when the provider said it happened (the webhook), not when OpenStay asked for it, so a payment's charge comes before its fee.

The storm decides the hot spot "From where?": a ledger read model in Payments, written by each fact the provider confirmed. It declares
the query `GetMyStatement` (a signed-in host, `GET /hosts/me/statement`) and no new event, policy or relationship, so the context map is
unchanged.

The state of the money is already in Payments: a payment keeps its amount and its fee, its refunds keep their amounts and statuses, a
payout keeps its amount and its status. None of it keeps when the provider said each thing happened: `receiveSucceeded`, `receivePaid`
and the refund's status stamp the time at which OpenStay applied the webhook, not the one the provider gave.

## Decision

- **The ledger is a read model, written with the change it confirms.** A `statement_lines` table holds one line per confirmed movement:
  a charge and a fee when a payment is confirmed paid, a refund when the provider confirms it, a payout when the provider confirms it
  paid. The three provider-event handlers write the lines through the `IStatementLedger` port, after they save the aggregate, on the same
  connection and so in the same transaction (ADR 29): a rolled-back webhook leaves no line, and a line is never written for a change that
  did not happen.
- **A line is written only where the aggregate changes.** A payment is recorded when it moves from anything other than `paid` to `paid`; a
  payout when it moves from `pending` to `paid`; a refund when its status reads `refunded` after the webhook. A webhook that says what is
  already known writes nothing.
- **Each fact has one line.** Every line carries the provider's fact it is about (`charge:{paymentId}`, `fee:{paymentId}`,
  `refund:{refundId}`, `payout:{payoutId}`), and the table's `fact` column is unique: a fact the provider sends again, under a new event id,
  is still one line.
- **The time is the provider's.** A line's `at` is the webhook's `created`, as an ISO instant. The aggregates keep their own times, which
  this does not change except for a payout's `paidAt`, now the provider's moment too. A webhook with no usable `created` is taken as applied
  now, the one moment OpenStay has.
- **Signs and amounts.** Money to the host is positive: the charge is the payment's amount. Money leaving it is negative: the fee, the
  refund and the payout are written as minus their amounts in cents. A fee of zero is no line, and a payment with no host or no provider
  id has no line.
- **A range is days, `from` inclusive and `to` exclusive.** `from` and `to` are real calendar days written YYYY-MM-DD, and `to` is later
  than `from`; the lines are those whose `at` falls from the first UTC midnight up to the last. The balance is the sum of every line whose
  `at` is before the range's end: what OpenStay holds for the host at that point, whatever happened before the range began.
- **Who reads.** A host reads their own statement. A caller who is not a host is refused with 403, as for payouts (ADR 37); a range that
  makes no sense is refused with 400 and its reason, from the domain (`StatementRange`), not the transport schema.

## Consequences

- A database created before this decision holds no lines for the payments, refunds and payouts confirmed before it: the table is new and
  there is no backfill. A payment's own row holds no time of its confirmation, so the history cannot be dated from the stored data. The
  statement covers the facts the provider confirms from this feature on, and says nothing of earlier ones.
- The balance counts money OpenStay holds, not money the provider has paid out: a payout still pending is not yet a line, so it stays in
  the balance until the provider says it was paid.
- The times of a statement are UTC. A host in another time zone reads their days in UTC, as the stays of the booking are read.
- Disputes (request 39) are not on the statement yet: their lines will be written the same way when that feature decides them.

## When to revisit

When a host's statement must show history from before this decision (a backfill would need the times the provider gave, which OpenStay
does not keep), when the statement must follow the host's own time zone, or when a movement the provider confirms is not carried by a
fact the aggregates record (a refund the provider made without OpenStay asking for it, for instance).
