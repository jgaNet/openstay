# 39. Reconciliation: administrators decided by Accounts, a day compared by pair

## Context

Feature 37 (`conventions/storms/reconciliation.yaml`) lets an administrator check, for a day, that what the provider says moved matches
what OpenStay believes moved. The storm's hot spots were decided before the run: who an administrator is (Accounts decides from
`ADMIN_EMAILS`; Payments asks through a port it owns, U6), and what is compared (the ledger and the provider's transactions, through the
provider port). The relationship Accounts → Payments was declared `planned` in the J4 session (ADR 27); this feature makes it real, and
its contract grows by the Administrators port.

## Decision

- **Administrators are Accounts' decision, from `ADMIN_EMAILS`.** `ADMIN_EMAILS` is a comma-separated list of emails, compared without case
  and without the spaces around them. Accounts answers `isAdministrator(accountId)` from the account's email and the list, read when it is
  asked, so a server started without it starts and nobody is an administrator until it is set. Nothing is stored: changing the list changes
  the answer at once. The value is `Administrators` in Accounts' Domain; the answer is the read-model port `IAccountAdministrators`.
- **Payments asks through its own port.** `IAdministrators` is Payments' port, answered by an adapter over Accounts' read model
  (`AccountsAdministrators`), as Hosts is. An unknown or anonymous caller is not an administrator.
- **The provider's day is read through the provider port.** `IPaymentProvider.transactions({ date })` gets `GET /transactions?date=`,
  answering `{ id, type, amount, reference, at }` with money in positive and out negative. It reads; it changes nothing, and a provider that
  does not answer is a failed result (503).
- **Two sides, compared by pair.** OpenStay's side is the statement's ledger, every host's lines of the day, summed by type and by booking.
  A pair is its `type` and its `reference`, which is the booking, since every movement OpenStay asks the provider for carries the booking as
  its reference. The amounts of each pair are added up on each side. A pair both sides have with the same amount is matched; any other pair
  is a mismatch with the amount of each side (`null` where it has none). The comparison is a pure function in Payments' Domain
  (`compare`), and mismatches come sorted by type, then reference.
- **The answer for everyone else is a refusal.** Anyone who is not an administrator, signed in or not, is answered `403`, as the API
  says. A day that is not one is `400`. The provider's refusal is `503`.

## Consequences

- No migration and no new table: the ledger already holds one line per fact, and the day is a sum over it.
- The contract the link carries is read from the code: `Administrators` joins `Hosts` on the Accounts → Payments link, and the link is no
  longer `planned`.
- The provider's `type` words are taken as the ledger's own (`charge`, `fee`, `refund`, `payout`); a provider that names them otherwise
  would show every pair as a mismatch, which is what a reconciliation is for, and is fixed in the adapter, not in the comparison.
- The Tracker's `Role.ADMIN` is not granted by sign-in and is not used here: administrators are decided by `ADMIN_EMAILS`, as the product says.

## When to revisit

When administrators need to be managed in the application rather than by the list, or when a reconciliation must be kept per day rather
than asked again. Either would store a fact of its own; the comparison would not change.
