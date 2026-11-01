# 0019. The arrival days: the listing states the weekdays a stay may start on and end on, and the quote and the search read them

## Context

Some places turn over on Saturdays only: a guest arrives on a Saturday and leaves on a Saturday. Until now a quote took
any check-in and check-out day the calendar and the stay limits allowed, and nothing let a host say on which weekdays a
stay may start or end.

## Decision

- **The days are a term of the listing.** An `ArrivalDays` value object holds two lists, `checkInDays` and
  `checkOutDays`, each a non-empty set of `monday` … `sunday`, kept once and in the order of the week. Every day is
  allowed until the host sets them. The listing holds it as an invariant of its own, set by `SetArrivalDays` and
  recorded as `ArrivalDaysSet`, stored as two JSON text columns of the listing and saved with it. Only its host sets them.
- **Booking reads the days through its ListingTerms port**, as it reads the booking window and the stay limits
  (docs/adr/0003-search-reads-listings-through-a-port.md). No new context and no new relationship: the Listings → Booking
  link already carries `ListingTerms`.
- **The weekday is that of the date, in UTC.** A stay's check-in is `stay.from`; its check-out is `stay.to`, the day
  after its last night. Each is read as a date, so the same day always has the same weekday, whatever the time of day.
  No clock is read: the answer depends only on the days named and the listing's terms.
- **A quote on another day is refused** as a failed Result: `CheckInDayNotAllowed` for a check-in, `CheckOutDayNotAllowed`
  for a check-out. The checks come after the booking window and before the stay's length, so a stay on the wrong day
  keeps its own name.
- **A search for such dates does not find the listing.** With a stay, a listing is found only when its check-in day and
  its check-out day are among its days, as it is only when the stay's length, its window and its nights are allowed.
  Without a stay the days do not apply.
- **A quote keeps what it was given.** The days are copied into the terms the quote reads; a later change by the host
  does not alter a quote or a booking already made.
- **The domain refuses what the schema cannot.** The request schema keeps `type` and `required` only. A day outside the
  seven, a day written in another case, or an empty list is refused by `ArrivalDays.from` as `ArrivalDaysInvalid`, with a name
  the client can act on, behind the 422.

## Why

The days are a term of the listing for the same reason as the booking window: one place says on which days a stay at it
may begin and end, beside the stay limits and the window. Whether a given date is one of those days is a rule of a stay,
so it is checked where the stay is quoted and searched. The weekday is a pure function of the date, so the rule needs no
clock beyond the dates the stay already names.

## Consequences

- `CREATE TABLE IF NOT EXISTS` does not add columns to a `listings` table that already exists. A database made before this
  feature needs recreating (or a migration) before the days can be stored; the pilot has no migrations yet.
- Every existing listing takes every day in and out until its host sets them, so no quote or search that passed before
  is refused by this feature.
- Booking keeps its own copy of the weekday names (`Booking/Domain/ArrivalDays.ts`), as it keeps its own shape of every
  term: the two contexts agree on the words through the port, not through a shared class.

## When to revisit

When the days must depend on the season, on the stay's length, or on the traveller, which would make them a per-quote rule
and not a term of the listing; or when a hotel-style rule (a day of the week per season) makes the days a calendar
rather than a set.
