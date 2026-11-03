# 41. An administrator reconciles a day of the provider's movements with the ledger, and Accounts decides who the administrators are

## Context

Every day someone must check that what the provider says moved matches what OpenStay believes moved: each payment, fee, refund and
payout. The product's owner decided the feature before any code (feature 37, `conventions/storms/reconciliation.yaml`): only
administrators reconcile, a reconciliation is for one day, and its hot spots were settled with the owner: who is an administrator is
Accounts' fact, decided from `ADMIN_EMAILS`, and the two sides compared are the ledger and the provider's transactions, through the provider port.

The storm declares no new context. Payments already holds the ledger (ADR 39) and the provider port (ADR 31), and already asks Accounts
whether an account is a host through a port it owns (ADR 31). Administrators are the same kind of fact, so the relationship
Accounts → Payments carries one more contract, `Administrators`, and the code holds it.

## Decision

- **Accounts decides who an administrator is.** Accounts gains a read port, `IAccountAdministrators`, answered from `ADMIN_EMAILS`: an
  account is an administrator when its email is in the comma-separated list, compared without regard to case or surrounding spaces. The
  list is read each time it is asked, so a change of configuration applies to the next question and a test can set it.
- **Payments asks in its own words.** Payments owns `IAdministrators`, answered by an adapter over Accounts' read port, read when the
  query runs and never cached. It is the contract `Administrators` the Accounts → Payments link carries.
- **The provider's day is a port call, never stored.** `IPaymentProvider` gains `transactionsOn({ day })`, which asks the provider for
  `GET /transactions?date=` with the key as a bearer token. A refusal or an unreachable provider is a failed Result, answered 503. The
  provider's answer is not kept: a reconciliation is asked for again.
- **OpenStay's side is its ledger, read for one day, across every host.** `ILedgerMovements.movementsOn(day)` reads the lines whose UTC day
  is the requested day. Only administrators read it, through this query; a host's statement still sees only the host's own lines (ADR 39).
- **Movements are matched by type and reference, and each pair is added up.** The pure function `compareMovements` sums the movements of
  each `type` and `reference` on each side, signed as the provider signs them (money in positive, out negative). A pair agrees when both
  sides hold it and the sums are equal; `matched` counts those pairs. A pair one side lacks, or whose sums differ, is a mismatch with each
  side's amount, `null` on the side that has none. Mismatches are ordered by type, then reference.
- **Refusals name their cause.** No signed-in account is `401`; a signed-in account that is not an administrator is `403` with
  `Only administrators reconcile`; a date that is not a real day `YYYY-MM-DD` is `400` and is refused before the provider is asked.

## Consequences

- Payments gains a query, `Reconcile`, its route `GET /v1/admin/reconciliation`, two ports (`IAdministrators`, `ILedgerMovements`), a
  provider call (`transactionsOn`), and a domain module (`Domain/Reconciliation`). Accounts gains a port, its adapter, and an export
  of the module's wiring. The Accounts → Payments link carries `Administrators` as well as `Hosts`.
- **A provider dispute shows as a mismatch.** The ledger holds no dispute line (ADR 39), so a `dispute` transaction the provider reports
  is a movement "the provider has and OpenStay does not". This is the spec's rule applied as written; whether disputes belong on the
  ledger is a product question for the owner, and the answer would be a new decision, not a change to this comparison.
- The day is the provider's and OpenStay's UTC day. A provider that counts days in another zone would show as mismatches near midnight.
- `ADMIN_EMAILS` unset means no one is an administrator, and every reconciliation is refused with `403`; nothing else changes.

## When to revisit

When disputes are to be reconciled as money OpenStay holds, the ledger gets a dispute line in Payments, and this comparison needs no change.
When a day must be reconciled in a zone other than UTC, the day becomes a parameter of the provider's answer, decided with the owner.
