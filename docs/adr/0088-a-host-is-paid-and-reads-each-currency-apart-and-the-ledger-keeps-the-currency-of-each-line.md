# 88. A host is paid and reads each currency apart, and the ledger keeps the currency of each line

Date: 2026-11-13. Feature 89 (payouts per currency). The storm (`conventions/storms/payouts-per-currency.yaml`) decided its hot spots
before the run: Payments' weekly payout groups by currency, each payout carrying one; and nothing is added to the wall, the feature being
rules on the existing payouts, statement and earnings. So no context and no relationship is new: the context map is unchanged.

## Context

ADR 86 made every amount a currency's and kept the statement and the earnings to the euro: their queries summed only the lines whose
payment or payout was in euros, and answered no currency. A host with a flat in Paris and one in London is paid in euros for the first
and in pounds for the second, and wants each currency's money on its own. ADR 49 grouped a weekly payout by currency, but its guard
against a second weekly payout the same day counted the host's payouts in every currency: a live euro payout held back a pound payout
that became payable later that day.

## Decision

- **A weekly payout is one per currency, and a live payout holds only its own currency.** The sweep groups a weekly host's payable
  payments by currency (ADR 86). A currency's payout is opened only while none of that host's live payouts in that currency is on the
  day. Another currency's live payout holds nothing back. A daily host's payment is one payout in its own currency, as before.
- **The provider's answers carry the payout's currency.** The provider answer to a payout must be in the currency owed (a refusal
  otherwise, and the payout stays owed). A `payout.paid` webhook that names a currency other than the payout's is refused. A payout is
  never paid in a currency it was not owed in.
- **The ledger keeps the currency of each line.** A line's currency is its payment's or its payout's: `StatementEntry` carries it, and
  the `statement_lines` table has a `currency` column (`TEXT NOT NULL DEFAULT 'EUR'`). The statement and the earnings sum only the lines
  of the currency asked; two currencies are never added (ADR 86).
- **The statement and the earnings take a `currency`.** `GET /hosts/me/statement?from=&to=&currency=` answers `{ currency, lines, balance }`,
  the balance being what OpenStay holds for the host in that currency. `GET /hosts/me/earnings?year=&currency=` answers each month in
  that currency with `currency` beside its four amounts. Without `currency` both count the euros, as before. A currency that is not one
  of `CHF`, `EUR`, `GBP`, `JPY` is refused with 400 (`InvalidCurrency`), the same as a currency asked of payment costs.
- **The day of a sweep is OpenStay's clock's.** `RequestOwedPayoutsCommandHandler` takes the clock from the wiring: the day it pays on, the
  weekday it reads and the moment the provider's acceptance is recorded are the clock's, not the machine's (CLAUDE.md, OpenStay's now).
  `Payout.requestPayout` and `Payout.receivePaid` take their moment as a parameter, with no default.

## Consequences

- ADR 86's rule that the statement and the earnings count euros is replaced: they count the currency asked, the euro by default. ADR 49's
  guard is amended to one live payout per currency on the day.
- A ledger written before this decision has no currency column; its lines read as euros, as ADR 86 said of every row made before
  currencies. A database that holds non-euro ledger lines written before this decision must be backfilled from `payments.currency` before
  it is read, as ADR 49 asked of its own rebuild. The migration is not done here: the schema is `CREATE TABLE IF NOT EXISTS` plus an
  `ADD COLUMN IF NOT EXISTS`, as the other Payments tables are.
- A weekly payout that the provider accepted and that fails gives way to a new payout in the same currency, as ADR 49 says.

## When to revisit

When a host must see the statement across currencies in one total (a conversion would be a decision of its own, with rates and a date), or
when a payout must be split across currencies rather than grouped by them.
