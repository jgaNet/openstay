# 225. Every payment path asks the provider before its transaction opens

Date: 2026-12-23. **Accepted**, by the maintainer, who chose the remaining payment paths of finding F08 for the hardening plan's
PR 19 (« Paiements restants (F08) »).

## Context

A command or a reaction runs in a write transaction, and under the global lock (ADR 44) that transaction holds every write of every
process. ADR 202 moved PayBooking's call to the payment provider before its transaction; ADR 205 gave every handler the hook for it
(`ask()` before the transaction, `answerOf()` in `execute()`) and moved the outside systems that were not payments. The payment
paths still asked the provider in their transaction:

- the sweeps: refunds owed (`RequestOwedRefunds`), payouts owed (`RequestOwedPayouts`), deposits to hold (`HoldDeposits`) and to
  release or pay to their host (`ReleaseDeposits`);
- the commands: a card check (`VerifyCard`), a payout account and its onboarding link (`OpenPayoutAccount`), a deposit's hold asked
  again (`RetryDepositHold`);
- the reactions: a cancelled or lapsed booking's deposit released, a damage decided taken from the deposit and paid to the host, a
  donation's payment, a monthly donation's subscription opened, changed and ended.

## Decision

- **Each of them asks in `ask()` and decides in `execute()`**, as ADR 205 says: `ask()` reads what it needs to know whether to ask,
  asks under the key the thing waits for, and `execute()` reads again in its transaction, decides again, and uses an answer only for
  the thing still in the state it was asked about, under the same key, for the same amount.
- **What no longer fits is decided on what it is now.** A sweep leaves it for its next run, which asks again under the same key, so
  the provider answers what it did; a command or a reaction answers a `ConcurrencyConflictException`, and its client, or the outbox,
  asks again.
- **A payout opened by a sweep is asked by the next one.** What `open()` decides (the payout's amount is the payment as it stands, one
  live payout per host, currency and day, none while paused: I3 to I5) is decided in the transaction as before; only payouts already
  opened and committed are asked, their amount, account and key fixed. A payout is therefore `pending` one sweep later than it was.
- **What the global lock kept from racing is closed where it now could.** A hold the provider made for a deposit let go of while it was
  asked is nobody's: the sweep releases it, in its transaction, a race's path only, as ADR 202 does for a payment that changed. A hold
  the provider released while a damage was declared against its deposit is gone all the same: the deposit is let go of, and the damage
  decided later takes nothing, rather than failing at a hold that does not exist.
- The routes, the MCP tools, their answers and the refusals are unchanged.

## Consequences

- No write waits for the payment provider any more, except on the race paths above. The queries that read the provider (a payout
  session, the reconciliation) run in no write transaction and are unchanged.
- An answer asked and then not used leaves something at the provider under its key: a refund, a payout or a hold a later asking finds
  again rather than doubles. A payout asked while payouts were being paused is recorded only after they resume; a provider's message
  about it before then finds no payout by its id, as after a crash between the call and the commit (ADR 206 holds those requests).
- The tests: for each path, the provider asked while no transaction is open (the fakes ask every unit of work, a reaction's own
  included), once across a conflict, and no stale answer to what changed meanwhile (`DepositHolds.spec`, `DonationProviderHandlers.spec`,
  and a spec beside each command), and the two races above, each failing without its fix.
