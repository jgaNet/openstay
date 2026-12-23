# What the write lock holds

Every write transaction takes one advisory lock, 7101 (`BEGIN_WITH_WRITE_LOCK`, ADR 44), so writes run one at a time. This is the
inventory of the rules that hold today **only** because of it, written before anything replaces it
([ADR 214](../adr/0214-the-write-locks-invariants-are-listed-and-measured-before-it-goes.md)). A rule a constraint of the database
holds, or the version of the one aggregate it is about (`UPDATE … WHERE version = ?`, CONC-OPTIMISTIC), keeps holding without the
lock; a rule that reads one row or aggregate and writes another does not.

Read from the tree on 22 December 2026 (paths under `src/`). A new check-then-write across aggregates adds a line here, or a
constraint that makes the line unnecessary.

## A. Held only by the write lock

Each needs a lock on the resource it is about, a constraint, or a version it bumps, before the write lock goes.

| id  | rule | checked | written | constraint today |
| --- | ---- | ------- | ------- | ---------------- |
| I1 | A traveller holds at most 3 running stays, a group counted as one. | `Contexts/Booking/Domain/Hold/HoldingLimit.ts` (a `COUNT` in `PostgresHolds.ts`), from `HoldNights` and `HoldNightsTogether` | new `holds` rows | none. Its comment and ADR 23 call the race accepted; the lock closes it today. **Held by the lock `stays-of:<traveller>` since ADR 217.** |
| I2 | A booking whose payout is opened, owed, asked or paid is not refunded (ADR 140). | `RefundBookingCommandHandler.ts` asks `payouts.hasLivePayout` | `payments`, `payment_refunds` | none: the payout sweep does not bump the Payment's version |
| I3 | A payout's amount is the payment as it stands: its refunds and a dispute's hold (`hostPayoutOn`). | `RequestOwedPayoutsCommandHandler.ts` reads the payments, never saves them | `payouts`, `payout_bookings` | `payout_bookings_one_live` stops a second live payout, not a stale amount |
| I4 | A weekly host has one live payout per currency and day. | `RequestOwedPayoutsCommandHandler.ts` (`findByHostOn`) | `payouts` | none (`payouts_by_host_day` is not unique); also the leader lock 7102 |
| I5 | No payout is opened while payouts are paused (ADR 98). | `RequestOwedPayoutsCommandHandler.ts`, whose comment names the lock | the pause's row (`PostgresPayoutPause.ts`) | none between the pause and the sweep |
| I6 | A credit note never credits more than what is left of its invoice. | `CorrectInvoiceCommandHandler.ts` (a `SUM` in `PostgresInvoices.ts`); `RefundSucceededHandler.ts` adds a note without saving the invoice | `invoices` | `invoices_one_per_refund`, `invoices_one_per_stay` stop duplicates, not over-crediting |
| I7 | Every refund made before an invoice is requested gets its credit note. | `RequestInvoiceCommandHandler.ts` loops over `payment.refunds`; `RefundSucceededHandler.ts` returns early with no invoice | `invoices` | none for a note missing |
| I8 | An invoice requested before the host declares their invoicing details is issued when they declare. | `RequestInvoiceCommandHandler.ts` reads the details; `InvoicingDetailsDeclaredHandler.ts` finds the invoices awaiting | `invoices` | none: one can stay `awaiting-host` for good |
| I9 | Invoice and receipt numbers follow the order of their dates. | `PostgresInvoiceNumbers.ts`, `PostgresReceiptNumbers.ts` (its comment names the lock); the time is read before the counter row is locked | `invoices.number`, `receipts.number` | the counter rows keep the numbers unique and without gaps; their order follows the dates only under the lock |
| I10 | A booking's dates do not change while its payment is under way, and a payment starts at the booking's current total (ADR 32, ADR 156). | `Booking/Application/DateChange.ts` reads Payments; `PayBookingCommandHandler.ts` reads the total | `bookings`, `listing_calendars`; `payments` | none across the two contexts |
| I11 | A listing's currency does not change once it has a booking or a valid quote (ADR 86). | `SetListingCurrencyCommandHandler.ts` (`isCommitted`, read from Booking) | `listings` | none |
| I12 | Checks that read one aggregate and write another without bumping the first's version. | `CloseAccount` (`hasStayToCome`) against a booking; `BookStay` and `HoldNights` (`isSuspended`) against `AccountSuspendedIntegrationEventHandler`, which cancels the stays to come; `StartActingAs` (one open session per administrator); `SetSeasonalPriceInListings` (one currency, read from Listings); `managesListing` in `RefundBooking`, `WaiveDeposit`; `MoveListingToOrganisation`; `PublishTerms` (`findInForce`) | each handler's save | none (`acting_sessions` has a non-unique index) |
| I13 | Every first message and every cancellation of a traveller is noted on their watch, and the sixth host (the fourth cancellation) flags the account (ADR 71). | `ConversationStartedIntegrationEventHandler.ts`, `BookingCancelledIntegrationEventHandler.ts`: three attempts at a conflict | `moderation_account_watches` | the watch's version refuses a stale save; eight facts at once outnumber three attempts, and the ones refused are never noted. Found by `suspicious-accounts.e2e` (hardening PR 18) |

## B. What goes wrong in a new way without it

- **Deadlocks.** The batches save several aggregates in the order the request lists them (`HoldNightsTogether`,
  `BlockNightsInListings`, `SetSeasonalPriceInListings`, `BookStay` with the holds it uses, `ReleaseHold` of a group,
  `CorrectInvoice`, the payout with its debt, the sweeps `LapseUnpaid`, `ExpireBookingRequests`, the suspension's cancellations).
  Two in opposite orders deadlock once the rows are locked one by one; nothing answers PostgreSQL's 40P01. Per-resource locks are
  taken in the order of their ids.
- **A duplicate answered as a crash.** Some rules a unique constraint holds let the duplicate's 23505 escape as an exception instead
  of the rule's refusal: one account per email (`SignUp`, `ChangeEmail`; `accounts.email`), one standing link per issuer and subject
  (`LinkSubject`), one agent access per account and client (`UseAgentAccess`, `ConsentAgentAccess`); and a provider event received
  twice at the same instant (`provider_events`, checked then inserted). Under the lock the second always sees the first.
- **The double booking.** It is held by the `ListingCalendar`'s version, not by the key of `booked_nights`: `save()` deleted a
  listing's nights and inserted them all again (F03); since ADR 215 it writes only what changed, which changes how much is
  written, not who may write. Blocked and booked nights are two tables with no constraint between them.
- **The outbox's order.** `seq` follows the commit order only while commits are one at a time; the relays already reorder (ADR 184).
- **The comments that name the lock** become wrong: `RequestOwedPayoutsCommandHandler.ts`, `PostgresReceiptNumbers.ts`, ADR 98, ADR
  182 (commands re-decide under the write lock), and `HoldingLimit.ts` with ADR 23 the other way round.

## C. Held without it

- **By a constraint**, the duplicate turned into a conflict or the rule's refusal: one conversation per traveller and listing, one
  team conversation per account, a promotion code per listing, a setting proposal per key, a host page's name and one per owner,
  one undecided claim per booking, one standing invoice per stay, one moderation case per subject and one open report per listing,
  one connection per establishment and one live per hotel code, a booking per idempotency key, an outside stay per imported event,
  a terms version's name, one review set per stay, one host debt per host and currency, one notice per kind and booking; and every
  one-row-per-owner found or created (calendars, prices, passports, favourites, agendas, preferences, inboxes, watches, payments and
  deposits per booking, card checks, payout accounts, bank and invoicing details, donations, running costs, city rules, units).
- **By numbering in the database**: the invoice numbers per host and year (an upsert `… + 1 RETURNING`), the receipt numbers (one
  `UPDATE … + 1 RETURNING`, one hot row), a payout's attempt (its reference is the bookings', under `payout_bookings_one_live`). No
  `MAX(…) + 1` anywhere.
- **By the inbox and the ledgers**: the inbox `(subscriber, message_id)` and the approval runs with `ON CONFLICT DO NOTHING`; the
  statement, donation, fee, failure, direct payment, debt movement and tourist tax lines with `ON CONFLICT`; the provider requests'
  upsert on their key; the outbox claimed `FOR UPDATE SKIP LOCKED`.
- **By an aggregate's version**: refunds never above what was paid, a trip's members and visits, a promotion code's uses, a host
  debt's balance, holds and their expiry (saved with the calendar), the outside calendars and the channel's closures (saved through
  the calendar), the city's cap on nights (counted in the calendar). The batches are all-or-nothing by their transaction, each
  aggregate by its version.

## D. The baseline

`tools/write-benchmark/run.ts` measures what the lock costs, and is run again, the same way, after each step that replaces it.
Three runs of `yarn bench:writes 16 8` on 22 December 2026: this environment's PostgreSQL 16 (4 CPUs, 128 MB of shared buffers),
one API process, 16 clients at once, 8 stays each (128 bookings per load, each a quote then a booking). A range is the three runs';
the percentiles of the lock come from the API's histograms and are as fine as their buckets. The second run's report is
[`write-benchmark-baseline.json`](write-benchmark-baseline.json).

| measure | apart | together |
| --- | --- | --- |
| operations per second | 8.8–9 | 15.7–20 |
| client time p50 / p95 / p99 (ms) | 1681.9–1822 / 1897.5–2465 / 1900.1–2469.6 | 763–942.2 / 828.3–1436.3 / 834.5–1440.8 |
| write transactions per operation | 6 | 2.3 |
| lock wait mean / p95 / p99 (ms) | 1 / 4.5–4.6 / 4.9 | 0.7–0.9 / 3.7–4.4 / 4.9 |
| lock held mean / p95 / p99 (ms) | 14.2–14.5 / 47.4–49.1 / 82.5–88.4 | 17.8–23.1 / 48.2–49.6 / 52–91.5 |
| share of the time the lock is held | 0.77 | 0.8–0.82 |
| rows inserted / updated / deleted per operation | 29.4–32.1 / 130.8–143.1 / 11.7–11.8 | 7.3–9.9 / 6.4–14.4 / 2.5–2.9 |
| outcomes | 128 SUCCESS | 8 SUCCESS, 120 `NightsNotAvailable` |

What it says:
- A refused booking costs fewer transactions than a booking (together: 2.3 a request, against 6). The rows counted include
  the relays' and the reactions' writes.
- **The lock is near its limit.** It is held 77 to 83 % of the time, under one process. A booking (a quote and a booking, with
  their reactions) takes 6 write transactions of about 15 ms each: one process books about 9 stays a second, whatever listings
  they are for. Two copies of the API (PR 16) share the same lock, so they add no write throughput.
- **It is not yet a queue.** A transaction waits about 1 ms for it on average, 5 ms at the 99th percentile: one process's writes
  rarely overlap. The clients' 2 seconds are spent elsewhere than waiting for the lock; this benchmark does not split them further.
- **The conflicts are refusals.** Sixteen clients asking for the same nights at once: one booking per round, every other one
  refused with `NightsNotAvailable` (a 202 then `ERROR`), none lost, none doubled; no concurrency conflict reached a client.
- **The target** is set from this, in E2 and E3: the writes of listings that share nothing run side by side (apart's throughput
  grows with the clients), the lock's share stays well under 1 with two processes, and together's outcomes stay exactly these.

## E. With locks on resources (ADR 217)

[ADR 217](../adr/0217-write-transactions-lock-the-resources-they-touch.md) lets write transactions run side by side
(`WRITE_LOCKS=resources`), each locking the resources it reads a rule from (`PostgresDatabase.lock()`). What it holds so far:

- **The calendar**: loading a listing's calendar in a transaction locks `calendar:<listing>` until the commit; who books, holds or
  blocks its nights reads what the first one wrote. The double booking is held by this lock and by the calendar's version.
- **I1**: counting a traveller's running stays locks `stays-of:<traveller>`.
- **Section B's deadlocks** (40P01) and serialization failures (40001) are answered as a `ConcurrencyConflictException`: the command,
  or the reaction, is run again from a fresh read, three times at most (CONC-OPTIMISTIC).
- **Section B's duplicates** (23505 escaping) are answered the same way: run again, the rule reads the row the other one wrote and
  refuses with its own name. An adapter that answers a unique key itself still reads the code.

Since [ADR 218](../adr/0218-every-rule-the-write-lock-held-has-a-lock-of-its-own.md), I2 to I12 too, and I13 since hardening PR 18: the adapter that reads a rule's
state locks it, always in the order below, and `*Locks.spec.ts` beside each holds it with two transactions (`oneAfterTheOther()`).

| id | lock | taken in |
| --- | --- | --- |
| I2, I3, I10 | `payment:<booking>` | `PostgresPayments` (every read in a transaction, the sweep's lists locked then read again, `save`), `PostgresPaymentQueries.findByBooking` |
| I4 | `payouts-of:<host>:<day>` | `PostgresPayouts.findByHostOn` |
| I5 | `payout-pause` | `PostgresPayoutPause.current`, `save` |
| I6, I7 | `invoices-of:<booking>` | `PostgresInvoices.findInvoiceByBooking` |
| I8, I9 | `invoicing-of:<host>` | `findInvoiceByBooking` (then read again), `findAwaitingByHost`, `PostgresInvoicingDetails.findByHost`, `save`; `RequestInvoice` reads the time after it |
| I11, I12 | `listing:<listing>` | `PostgresListings.findById`, `PostgresListingQueries.findView` |
| I12 | `organisation:<organisation>` | `PostgresOrganisationQueries.findRecord`, `findPermission`, `PostgresOrganisations.findById` |
| I12 | `account-open:<account>` | `AccountsOpenAccounts.areOpen` (a booking's traveller and host, ADR 224), `PostgresBookingQueries.hasStayToCome` |
| I12 | `suspension-of:<host>` | `PostgresSuspendedHosts.isSuspended`, `suspend`, `reinstate` |
| I12 | `acting-of:<administrator>` | `PostgresActingSessions.findOpenOf` |
| I12 | `terms` | `PostgresTerms.findByVersion`, read first by `PublishTerms` only |
| I13 | `account-watch:<account>` | `PostgresAccountWatches.findByAccount` |

The order: a listing, then its organisation, then its suspension, then its accounts, then its calendar; a payment, then a stay's invoice, then its host's
invoicing, then its counter. An order broken is a deadlock, answered as a conflict and run again.

The receipts (I9) need no lock: their counter's row, held by its `UPDATE` until the commit, orders the numbers as the global lock did;
their dates are the provider's, which the numbers never followed when its messages came out of order.

Closing an account with a stay to come (I12, `CloseAccount`) was held in neither way: a booking read nothing of its accounts. Since
ADR 224 a booking reads its traveller and its host open, under the lock the closing takes.
