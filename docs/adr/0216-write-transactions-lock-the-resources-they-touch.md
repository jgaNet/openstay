# 216. Write transactions lock the resources they touch

Date: 2026-12-22. **Accepted**, by the maintainer, who validated the production hardening plan: its phase E, step E3 (PR 15), split
in two (15a: the mechanism, the calendar and I1; 15b: I2 to I12), and production on the global lock until the maintainer switches it.

## Context

Every write transaction takes the advisory lock 7101 (ADR 44), and the process's write turn before it: one write at a time, for
every process on the database. ADR 214 listed what that lock alone holds (twelve rules, I1 to I12), what breaks in a new way
without it (deadlocks nothing answers, duplicates escaping as crashes) and measured its cost: the lock busy close to 80 % of the
time, nine bookings a second on separate listings. Two copies of the API (PR 16) would only wait for each other on it.

## Decision

- **Two ways, one setting.** `PostgresDatabase.open(url, { writeLocks })`, from `WRITE_LOCKS`:
  - `global` (the default): as before, the write turn and 7101;
  - `resources`: no turn and no 7101; a write transaction locks what it reads a rule from, with `lock(...resources)`, a
    transaction-scoped advisory lock of the class 7103 on each name, taken in the order of the names. Outside a transaction it
    does nothing; under `global` it is taken too, so the code is the same in both ways.
- **Who locks what.** The adapter that reads the rule's state locks it, where it reads it: `PostgresListingCalendars.findByListing`
  locks `calendar:<listing>`, `PostgresHolds.countRunningStaysByTraveller` locks `stays-of:<traveller>` (I1). The domain and the
  handlers do not change.
- **A race lost is a conflict.** Within a transaction, PostgreSQL's deadlock (40P01), serialization failure (40001) and unique
  violation (23505) are thrown as a `ConcurrencyConflictException`, the code kept on it for the adapters that answer a unique key
  themselves. The command handler runs the command again from a fresh read (CONC-OPTIMISTIC, three attempts); a reaction is run
  again the same way. The rerun re-decides: a duplicate email is then refused by the rule that names it.
- **A trial until the rest is held.** `WRITE_LOCKS=resources` is refused at the start without `WRITE_LOCKS_TRIAL=true` while
  I2 to I12 are held by the global lock alone (ADR 214, section E); a test, or the benchmark, passes the setting itself. Once they are
  held (PR 15b), the maintainer switches production, and switches it back with the same setting.

## Consequences

- Measured with `yarn bench:writes 16 8 <out> 300`, the same run in each way:
  - separate listings: 7.6 → 30 bookings a second; the clients' p50 2 s → 0.4 s, p95 2.5 s → 1 s;
  - one listing, sixteen at once: the same outcomes in both ways, one booking a round and fifteen `NightsNotAvailable`.
- Tests hold it: two transactions on two resources overlap and on one do not; four increments under one lock make four; a deadlock
  and a unique key lost are conflicts; six holds of one traveller at once give three and three `TooManyHolds` (six pass without
  the lock); six travellers on the same nights give one hold.
- A rule that reads one thing and writes another needs its lock: ADR 214's inventory is the list, and a new check-then-write adds
  a line there. The schema's steps (`migrate()`) still run one process at a time, under the turn and 7101.
- The write metrics (ADR 211) measure each transaction from its start in both ways; the lock's share of the time is then above 1,
  the number of transactions running at once.
