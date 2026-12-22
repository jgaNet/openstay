# 198. Each hardening finding is held by a failing test before its fix

Date: 2026-12-21. **Accepted**, by the maintainer, who validated the production hardening plan (the audit of 21 December 2026)
and asked for its second pull request: characterization tests before any fix.

## Context

The audit of 21 December 2026 found, by reading the code, defects no test showed. Four of them change money, a person's approval or
every write of the application, and each fix will change code many tests rely on:

- **F01.** The process has one PostgreSQL connection. A read made beside an open transaction runs on that transaction's connection:
  it sees what the transaction has not committed, and a statement that fails there aborts it, so that its commit fails and what it
  wrote is lost.
- **F08.** Paying for a booking asks the provider inside the command's transaction, under the database's write lock (ADR 44): every
  write of every process waits for the provider's answer, ten seconds or more.
- **F09.** `StripeApi` walks to the key's next attempt (`key:2`…) whenever Stripe replays a refusal, a 5xx included: what Stripe did
  under the first key is unknown, so the walk may refund, pay out or hold twice. And a checkout session is asked with an
  `expires_at` read from the machine's time at each attempt, so a retry under the same key carries other parameters, Stripe answers
  `idempotency_error`, and the walk opens a second session.
- **F06.** An approval used by an operation whose process stopped before the operation's command committed is neither settled nor
  given back; `retry()` does not clear its use, so it is refused as `ApprovalAlreadyUsed` until it expires (a day at most).

A fix written before a test that shows the defect cannot show that it fixed it.

## Decision

- **Each finding is shown by a test first**, in the suite and the file the fix will change, stating what should hold, in the words of
  the invariant, never of the defect. It is marked `it.failing`: Jest passes it while its assertion fails and fails it the day the
  assertion holds, so the change that fixes the finding cannot land without turning it into an ordinary test (`it`), and nothing can
  silently fix or break it in between.
- **What sets the scene is asserted outside the failing test** wherever it can fail for another reason (the end-to-end suite measures
  in an ordinary test and asserts the bound in the failing one), so that a broken setup fails the suite instead of passing as "still
  failing".
- **Before each test was marked, it was run unmarked**, and failed with the expected assertion; the table below records that.

| Finding | Test (marked `failing`) | Unmarked, it fails with | Fixed by (plan) |
|---|---|---|---|
| F01 | `isolation.spec.ts`: runs a transaction and the reads beside it on two connections | the same `pg_backend_pid` | B, a connection per unit of work: **fixed, ADR 204** |
| F01 | `isolation.spec.ts`: never shows a read beside a transaction what it has not committed | the read counts 1 row, not 0 | B: **fixed, ADR 204** |
| F01 | `isolation.spec.ts`: keeps what a transaction commits when a statement beside it fails | the commit fails: "current transaction is aborted" | B: **fixed, ADR 204** |
| F08 | `provider-under-lock.e2e.spec.ts`: answers the command about the other listing without waiting for the provider | 2041 ms, for a provider answering in 2000 ms (bound: 500 ms) | C2, the provider asked outside the transaction: **fixed for PayBooking, ADR 202** |
| F08 | `asking.spec.ts`: lets an independent write commit at once while a command waits on the other system | — (written with the fix) | the channel manager, the geocoder and the photo addresses asked outside the transaction: **fixed, ADR 205** |
| F09 | `StripePaymentProvider.spec.ts`: never sends a key Stripe never saw after a server error it replays | `refund:1:2` is sent | C1, Stripe's answers classified: **fixed, ADR 199** |
| F09 | `StripePaymentProvider.spec.ts`: asks for one checkout session however often the same payment is asked under its key | a second session, `cs_2` | C1, one `expires_at` per key: **fixed, ADR 199** |
| F09 | `PostgresProviderRequests.spec.ts`: holds a request with no certain answer once 23 hours have passed | — (written with the fix) | C3, the requests journaled and held past 23 hours: **fixed, ADR 206** |
| F06 | `Approval.spec.ts`: is used again once the person tries again, before it expires | `ApprovalAlreadyUsed` | D, approvals recovered: **fixed, ADR 203** |

## Consequences

- The suites stay green while the findings stand, and say so: each marked test names its finding and the plan's step that fixes it.
- The fix of a finding removes the mark from its tests, in the same change; a fix that needs a test reworded (the API it calls
  changed) keeps the invariant it states.
- The fake provider and the fake Stripe stay the only providers the tests talk to: no request reaches Stripe.
- F07 (an approval used by another client of the same account): the maintainer answered that `use()` checks the client, fixed with
  its test in ADR 203; F02, F03, F04, F05 and F10 to F12 are a measure or a configuration, not a behaviour a unit test shows. F13
  (the DDL run at every start) is fixed by ADR 207, with its tests in `migrations.spec.ts`.
