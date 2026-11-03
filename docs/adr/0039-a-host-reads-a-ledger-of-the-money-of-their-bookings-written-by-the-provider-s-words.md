# 39. A host reads a ledger of the money of their bookings, written by the provider's confirmed words

## Context

A host wants to see where the money went: each payment and the provider's fee for it, each refund, each payout, and the balance OpenStay
holds for them (feature 35, `conventions/storms/host-statement.yaml`). The product's owner decided the question before any code: the
statement is a ledger read model in Payments, written by each fact the provider confirmed. The storm declares no new context and no new
relationship, so the statement lives where the money lives: Payments already holds the payments (with their host and fee, ADR 37), the
refunds (ADR 34, ADR 36) and the payouts (ADR 37, ADR 38), and every one of them is confirmed by the provider's word.

Payments does not keep a history of its money: a payment's fee is a field, a refund's status moves, a payout's status moves. A statement
needs each movement with the day the provider said it happened, which the state alone does not keep.

## Decision

- **Each movement is a line, written by the provider's word that makes it.** `ledger_lines` holds one row per movement: a `charge` when a
  payment is paid (`payment.succeeded`), a `fee` for the provider's fee when it is not zero (the same word), a `refund` when a refund is
  refunded (`refund.succeeded`), and a `payout` when a payout is paid (`payout.paid`). The sign is the host's: money coming to the host is
  positive; a fee, a refund and a payout are negative. A word that changes nothing writes no line: a payment that is already paid, or a
  refund not `requested`, adds none.
- **The line is written in the transaction that applies the word.** The handlers that already apply the provider's words write the lines
  after the aggregate is saved, through the same connection, so a rolled-back word leaves no line, as it leaves no event id (ADR 31). A
  line is named by its provider event and its type, and the table keeps one line per pair, so a second write of the same pair is ignored and a word applied twice writes
  its lines once.
- **A line's time is the provider's.** Its `at` is the webhook's `created`, as an ISO time in UTC. A payment's charge and its fee share that
  time, and the charge is listed first by the row order.
- **A pending or failed movement is not on the statement.** A refund still `requested` and a payout still `pending` or `failed` write no line;
  they are on it once the provider says so.
- **The statement is a query over a range of days.** `GET /v1/hosts/me/statement?from=&to=` answers the signed-in host's lines whose day
  is from `from` up to the day before `to`, oldest first, and `balance`: the sum of every line of the host before `to`, from the first one
  kept. The range follows request 4's rules (real days, at least one, at most 365), and a range that breaks them is refused with a 400
  whose message names the rule. A host reads only their own lines.
- **A payment stored before its host was kept makes no line.** ADR 37 says such a payment is never paid out; it has no host to show it to,
  so it is on no statement either. Nothing is backfilled, as ADR 37 did not backfill.

## Consequences

- Payments gains a table (`ledger_lines`), a port written by the payment and payout words, a read port for the statement, a query, a
  route, and a value object for the range. No context and no relationship is new. Booking's contracts are not touched.
- The statement is derived from the words as they were applied; the lines are never edited. A line's mistake is a provider's word to
  correct, not a row to fix.
- The range's rules are a second copy of request 4's in Payments, which may not import Booking's day helper. They are the same few lines;
  a shared kernel helper would be the place for them if a third context needed them.
- The dispute (`dispute`, request 39) is not written yet: its line will be written by the dispute's word, when that feature is made.
- The balance sums every line of the host up to the range's end, so it scans the host's lines with the day index; the index is on
  `(host_id, at)`.

## When to revisit

When a statement is read over more than a year of lines, the balance becomes a stored running total per host, updated by the same words in
the same transaction. When a line needs a reason shown to the host (a refund's reason, a dispute's), the line carries it.
