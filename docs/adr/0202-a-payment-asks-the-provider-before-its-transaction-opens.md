# 202. A payment asks the provider before its transaction opens

Date: 2026-12-22. **Accepted**, by the maintainer, who validated the production hardening plan (finding F08 of the audit of
21 December 2026, step C2) and asked to go on: « C'est bon. Continue ».

## Context

Every command runs in a transaction that holds the database's write lock (ADR 44): one write at a time, across every process.
Paying for a booking asked the payment provider inside that transaction, so every other write of the application — another host
changing another listing, a traveller booking elsewhere — waited for the provider's answer: ten seconds on a timeout, and the
characterization of ADR 198 measured it, 2041 ms for a provider answering in 2000. The audit found fourteen such paths; the
repository already had the shape that avoids it (`SyncOutsideCalendars` fetches before its transaction, ADR 157).

## Decision

- **`PayBooking` asks the provider before its transaction opens.** The handler reads the payment, decides as the transaction would
  (who pays, lapsed, paid, cancelled, declared, under way, a transfer being checked, a total Booking changed), and only when the
  provider must be asked, asks it, under the payment's attempt key (ADR 32) and with the parameters that key always carries
  (ADR 199).
- **The transaction decides again, on the payment read afresh**, and starts the payment with the answer only when it is still the
  one asked for: the same attempt key, the same amount, the same currency. A payment that changed in between is decided on what it
  is now: under way, it answers its page and the answer asked before is not used; at another attempt or amount, the provider is asked
  in the transaction, as before, which happens only when two requests race.
- **The answer is not used outside its operation**: it is kept for the operation's transaction, its retries after a version conflict
  included (CONC-OPTIMISTIC), and forgotten when the operation ends.
- **A stop waits for the commands under way, not only for the transactions** (ADR 200): a payment waiting for the provider holds
  no transaction, so the drain first waits for the bus to be idle — every handler running in the process, and the ones they start
  — then for the write lock, within the same ten seconds. Without it, the end-to-end test of ADR 200 saw a payment left `due` while
  the provider had opened its checkout.
- The routes, the MCP tools, their answers and the refusals are the same; the approval of a payment (ADR 112) is used before the
  provider is asked, as before.

## Consequences

- No write waits for the provider while a booking is paid: the end-to-end test of ADR 198 on F08 is an ordinary test now.
- A provider's answer may be asked for a payment the transaction then does not start (cancelled, paid or changed in between). The
  provider then holds a checkout session nobody was handed, under the payment's key: it expires unpaid within the hour (ADR 199),
  and a retry of the same attempt finds it again rather than opening another.
- The thirteen other paths of F08 (the refund, payout and deposit sweeps, the card check, the payout account, the deposits' and
  donations' reactions, and outside payments: delivery, geocoding, photos by address) follow the same shape, one change at a time;
  the sweeps first. A request recorded before it is sent, and swept when its answer was lost (step C3), comes after.
