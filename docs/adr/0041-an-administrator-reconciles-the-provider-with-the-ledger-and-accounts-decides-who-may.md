# 41. An administrator reconciles a day of the provider's transactions with the ledger, and Accounts decides who an administrator is

## Context

Feature 37 (the storm `reconciliation`) asks that every day someone checks that what the provider says moved matches what OpenStay believes
moved. Only an administrator reconciles, and the product fixes what the answer shows: how many movements match, and each pair that does not,
with its type, its reference and both amounts (`null` on the side that has none).

The storm decides two hot spots before the code. Who is an administrator is Accounts' decision, made from `ADMIN_EMAILS`, and Payments asks it
through a port it owns. What is compared is the ledger (the money OpenStay saw the provider confirm, ADR 39) and the provider's transactions of
the day, through the provider port.

The relationship Accounts → Payments already exists, carried by `IHosts` (ADR 31). Reconciliation adds a second question on it, so the link
carries one more contract, `IAdministrators`. No context is added.

## Decision

- **Accounts decides who an administrator is.** `ADMIN_EMAILS` is read once, at the composition root, and given to Accounts as a list
  (`Administrators`). The account read model answers `isAdministrator(id)`: an account is an administrator when its email is in the list,
  compared case-insensitively. Accounts' own roles do not change; an administrator is not a role.
- **Payments asks, through a port it owns.** `IAdministrators` is Payments' port, answered by `AccountsAdministrators`, an adapter over
  Accounts' read model. It is read when the query runs, as a host's role is (ADR 31).
- **The comparison is a pure rule in Payments' Domain.** `reconcile(date, provider, ledger)` adds the amounts of each pair on each side, a
  pair being a type and a booking. A pair agrees when both sides have it and their sums are equal; every other pair is a mismatch, ordered by
  type, then by booking. The matched count is the number of agreeing pairs.
- **A booking is the reference.** Every movement OpenStay sends the provider is under its booking's id (ADR 32, ADR 35, ADR 37), so the
  ledger's booking is the reference the provider's transaction carries. A dispute the provider lists, which the ledger does not keep, is a
  mismatch the provider has.
- **The provider's transactions come through the provider port.** `IPaymentProvider.transactions(date)` asks `GET /transactions?date=`; a
  refusal, a silence or an answer that is not a list of transactions is a failed Result, and nothing is compared.
- **The ledger is read for the day's instants.** The day runs from its midnight to the next, UTC, as the statement's range does (ADR 39).
- **The answer.** `GET /admin/reconciliation?date=` answers `200 { date, matched, mismatches }`. Anonymous is `401`; a signed-in account that
  is not an administrator is `403`; a day that is not a day of the calendar is `400`, before the provider is asked; a provider that cannot
  answer is `502` and a server with no provider is `503`, each with the domain's reason.

## Consequences

- Reconciliation is read, never written: it does not change the ledger, the payments or the payouts, and a mismatch is reported, not repaired.
- An administrator is whoever `ADMIN_EMAILS` names, and changing the list changes who may reconcile at the next start. Nothing else in the
  application treats an administrator differently yet: the Tracker's administrator guard is untouched.
- A movement is matched by its booking, so two movements under one booking and type are one pair. A provider transaction whose reference is
  not a booking of OpenStay is a mismatch the provider has.
- The ledger keeps lines by fact, so a movement the provider sends twice is one line on OpenStay's side, and two on the provider's; that is a
  mismatch an administrator sees.

## When to revisit

When the administrator is a role an account holds, or a permission of its own, rather than a list of emails (then Accounts' decision changes,
and this port with it). When a mismatch must be settled by OpenStay, which would be a command and a rule of its own. When the ledger must keep
the provider's reference itself rather than the booking, which is a fact the ledger would hold.
