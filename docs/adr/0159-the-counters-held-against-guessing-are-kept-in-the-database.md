# 159. The counters held against guessing and the requests' limits are kept in the database, written outside the request's transaction

Date: 2026-12-16. **Accepted**, as part of the fixes of the security audit of December 2026. Amends ADR 137 and ADR 155 (where the
failed sign-ins are counted), ADR 156 (the wrong promotion codes and the bank-details password) and ADR 158 (the rate limits'
counters); changes the building blocks (`PostgresDatabase.autonomous()`).

## Context

The fixes of ADR 155, 156 and 158 left four counters in each process's memory:

- the HTTP rate limits of `@fastify/rate-limit` (ADR 158), in the library's local store;
- the failed sign-ins of an email (`SignInAttempts`, ADR 137 and 155), shared by the API's sign-in, the authorization server's page
  and the password Payments asks before bank details change (ADR 156, `WrongPassword`);
- the wrong promotion codes of a day (`InMemoryPromotionCodeMisses`, ADR 156, `TooManyPromotionCodeTries`).

They were kept in memory because a refused command rolls back its transaction, and the count of a refusal must outlive it. But a
restart or a deploy forgot them all — a guesser could wait for the next deploy, or provoke one — and a second replica would have
doubled every limit. The other counters of ADR 155 (the wrong proofs and the email codes of an account) were already stored with the
account and saved before their refusal is answered (`KeptRefusal`): they are unchanged. The other maps found in memory hold no count
against guessing: the long waits of `wait_for_approval` in flight (a bound on held connections, not on guesses), the OAuth sign-ins
waiting for their second factor (a password held a few minutes), Distribution's last telling failures (ADR 151): they stay.

## Decision

- **The building blocks write a statement outside the write turn and any transaction.** `PostgresDatabase.autonomous(sql, …params)`
  runs one statement on a second connection of the database's own, opened at its first statement with the declared schemas on its
  search path, and committed at once: it neither joins the transaction another request has open on the shared connection nor waits
  for its write turn, and a rollback of that transaction does not undo it. Its statements run one after the other. It takes no write
  lock, so it is kept for tables nothing writes in a transaction, each statement atomic on its own (`INSERT … ON CONFLICT … DO UPDATE
  … RETURNING`). This is an architecture change: the outbox's guarantees (EVENT-AFTER-COMMIT) are untouched, since nothing an
  aggregate decides is written this way.
- **The rate limits are counted in `transport.rate_limits`** (key, count, window end in milliseconds of the application's clock), by
  `PostgresRateLimits`, whose `store()` is the store `@fastify/rate-limit` builds (`incr`, `read`, `decr`, `child`). A fixed window per
  key, opened by its first request; the upsert opens a new one when the stored one has passed, or ends further than its length from
  now (the clock was moved back). The jobs' tick forgets the passed windows (`forgetPast()`). `RATE_LIMITS=off` still turns the limits
  off, for the tests.
- **The failed sign-ins are counted in `accounts.sign_in_failures`** (the email, the instants of the failures still counted, the last
  one), behind a port Accounts owns, `ISignInFailures`, answered by `PostgresSignInFailures`. `SignInAttempts` takes the port and the
  application's clock (it read `Date.now` before) and is asynchronous; its rule is unchanged. A failure is added and the failures
  older than the window dropped in one statement (the last seventeen at most: past the limit plus twelve the delay is the window
  already); an email whose last failure is older than the window is forgotten as a failure is added.
- **The wrong promotion codes are counted in `booking.promotion_code_misses`** (listing, guesser — the account, or none for every caller
  not signed in —, day, count), by `PostgresPromotionCodeMisses` behind Booking's existing port `IPromotionCodeMisses`; the days before
  the one counted are forgotten as a miss is added. The in-memory adapter stays for the unit tests.
- Every window is read on the application's clock (DOMAIN-ONE-CLOCK).

## Consequences

- A restart, a deploy or a second replica forgets no count and multiplies no limit: every instance counts in the same rows.
- Each process holds a second connection to PostgreSQL, opened at the first request counted (two per process at most).
- Every request limited costs one statement on that connection; a request is answered 500 if the database cannot count it, as it
  would be for any read.
- A counter is written even when the request's own command is refused and rolled back, which is the point; nothing else may be
  written with `autonomous()` without a decision of its own.
