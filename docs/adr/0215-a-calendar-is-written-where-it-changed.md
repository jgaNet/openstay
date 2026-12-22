# 215. A calendar is written where it changed

Date: 2026-12-22. **Accepted**, by the maintainer, who validated the production hardening plan: its phase E, step E2 (PR 14),
the calendar written by difference, before any lock is taken per listing (ADR 214).

## Context

`PostgresListingCalendars.save()` wrote a calendar whole: after its version check, it deleted every row of the listing in seven
tables (blocked, booked and elsewhere nights, the outside calendars' events, the conflicts, the channel's closed nights, the
restrictions) and inserted them all again, one statement per row (finding F03). A booking of two nights in a calendar of a year
wrote and deleted some 300 rows, under the write lock (ADR 44), and held it the longer: on full calendars the benchmark of ADR 214
measured 2.7 to 3 bookings a second, the lock held 52 to 58 ms on average and close to half a second at the 99th percentile.

The rows were rewritten for safety, not by necessity: the version check already makes the save the only writer of its calendar,
and the row it updates stays locked until the commit.

## Decision

- After the version check, each table is brought to what the calendar says in **two statements**, whatever the number of rows:
  - a `DELETE` of the listing's rows whose key is not in the calendar;
  - an `INSERT … SELECT FROM unnest(…) ON CONFLICT (key) DO UPDATE … WHERE (columns) IS DISTINCT FROM (new columns)`: a new row
    is inserted, a changed one updated in place, an unchanged one not written.
- The keys stay the tables' primary keys (`(listing_id, night)` and the others); the domain and the snapshot do not change: the
  adapter compares what is stored with what the calendar says, so a calendar built in any way is written right.
- The outside calendars (upserted by position) and the announced conflicts (written once, never changed) keep their writes.
- A test holds it: a night nobody touched keeps its row (the transaction that wrote it, `xmin`, does not change), a changed one is
  updated, a removed one deleted; a calendar reads back as saved; one no longer at its version writes none of its nights.

## Consequences

- Measured with `yarn bench:writes 16 8 <out> 300` (calendars of 300 blocked nights), before and after, two runs each:
  - bookings a second: 2.7–3 → 7.7–8.3; the clients' p95: 6.4–8.3 s → 2.5–2.7 s;
  - the lock held: 52–58 ms → 16–17 ms on average, ~488 ms → ~90 ms at p99; its share of the time: 0.93 → 0.77;
  - rows per booking: 330 inserted and 312 deleted → 23 and 5;
  - under contention, the same outcomes: one booking per round, every other request refused with `NightsNotAvailable`.
  On the baseline's small calendars the gain is small (8.8–9 → 9.3–10.2 a second; p99 held 82–88 → 49–52 ms).
- What the calendar holds is still all of its nights, past ones included: loading a calendar reads them all. Bounding it is not
  decided here.
- The double booking is still held by the calendar's version (ADR 214, section B): writing by difference changes how much is
  written, not who may write. The locks per listing are E3 (PR 15).
