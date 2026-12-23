# 218. Every rule the write lock held has a lock of its own

Date: 2026-12-23. **Accepted**, by the maintainer, who validated the production hardening plan, its phase E step E3 in two parts
(this is PR 15b, after ADR 217), and production on the global lock until the maintainer switches it.

## Context

ADR 217 lets write transactions lock the resources they touch (`WRITE_LOCKS=resources`) and held the calendar and I1 that way; the
other rules ADR 214 lists, I2 to I12, were still held by the global lock alone, so `resources` was refused without a trial's flag.

## Decision

- **The adapter that reads a rule's state locks it, where it reads it**, as ADR 217 decided: the handlers and the domain do not
  change, but for two orders. The table of locks, with the order they are taken in, is ADR 214's inventory, section E:
  - a booking's **payment** (`payment:<booking>`): every read of it in a transaction, the payout sweep's lists locked then read
    again, and Booking's read of it for a change of dates (I2, I3, I10);
  - a weekly host's **payouts of a day** (I4), the **payout pause** (I5);
  - a stay's **invoice** (I6, I7) and a host's **invoicing** (I8): its details, its invoices awaiting them, and its numbers (I9);
  - a **listing** (I11, I12), an **organisation**'s members, a host's **suspension**, an administrator's **acting session**, the
    **terms**' publication (I12).
- **Two orders change.** `RequestInvoice` reads the time once its host's invoicing is locked, so an invoice's number follows its
  date (I9). `PublishTerms` reads whether its version exists, under the terms' lock, before the version in force.
- **The receipts take no lock**: their counter's row orders their numbers as the global lock did.
- **`resources` is taken without a trial's flag.** `WRITE_LOCKS_TRIAL` is gone. The maintainer switched production to
  `WRITE_LOCKS=resources` with this change; `global` takes it back, with nothing stored differently.

## Consequences

- Each lock is held by a test of its own (`*Locks.spec.ts` beside the adapters, with `oneAfterTheOther()`): two transactions on
  the same resource run one after the other, the second reading what the first stored; on two resources, side by side.
- A rule that reads one thing and writes another adds its lock, and a line to the inventory, when it is written.
- **Not held, in either way**: closing an account with a stay to come (I12). A booking reads nothing of its accounts in its
  transaction, so a close that commits before the booking passes even under the global lock. It is a feature of its own: a booking
  that reads, under the account's lock, whether its traveller's and its host's accounts are open.
- More transactions wait on the same listing: a quote, a hold or a booking now waits for a transaction that read the listing, as it
  already waited for one that read its calendar.
