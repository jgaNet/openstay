# 29. A booking keeps every version of its conditions as its own rows, written in its save; a traveller lists their quotes by a query that decides validity at a time

## Context

Feature 25 (`conventions/storms/conditions-history.yaml`) lets both sides of a booking read the conditions it was under, oldest first:
the first version when the booking is made, and one more with each change of dates (ADR 23), each with when it began (`since`) and who
brought it (`by`). A traveller also lists their quotes, the most recently given first, each with whether it is still valid. Nothing
already stored is rewritten. The storm decided two hot spots: the versions are child entities of the booking, few, written with it and
never changed; and a traveller's quotes are a query over the quotes, with validity decided with the time as a parameter.

The storm declares no new context and no new relationship: both queries live in Booking, and nothing crosses a context.

## Decision

- **A version is a child of the booking, kept by the booking's save.** `Booking` records a `ConditionsVersion` (the stay, the guests,
  the lines, the total, the policy, the house rules, `since`, `by`) when it is booked, whether at once or as a request, and when its
  dates are changed (`changeDates`). The aggregate hands the versions made since it was read to the store once (`pullConditionsVersions`),
  the same way it hands its changes of state (ADR 10). A refused decision records nothing.
- **The store numbers the versions.** The adapter writes the new versions in the transaction of the save that makes them, numbered after
  the versions the booking already holds (`MAX(version) + 1`). The primary key `(booking_id, version)` makes a number once. A save refused
  by the version check writes none, since the save that is refused writes nothing at all.
- **The first version is the booking's own.** `by` is the traveller who booked, `since` the time the booking was made. A change of dates
  is brought by the traveller who made it, at the time it was made. The host is not told of a version; it reads them.
- **Bookings made before this was kept get their versions at start-up, once.** A booking with no version has its first one from the quote
  it was booked from, as the quote was given, when the database still holds the quote; a booking whose quote is gone, or that nobody changed,
  has its own row. A booking changed before this was kept has, as its latest version, the stay it was changed to, given when its last change
  was made. The stays between its first and its last change are not recoverable, and the versions do not show them.
- **Who may read the versions is the booking's read rule**: its traveller, its host and a member who may read its listing's bookings (ADR 28),
  as the history is (ADR 10). Anyone else is told the booking is not found. `GET /v1/bookings/{id}/conditions` answers them oldest first,
  `version` from 1.
- **A traveller's quotes are a query over the quotes.** `GET /v1/quotes/mine` lists the quotes the caller was given, the most recently given
  first (`rowid` order, as the bookings are). Each reads `valid` from the time it is asked at, through `quoteValidAt`: a quote is valid
  while that time is before its `validUntil`, whether it was booked or not. `quoteValidAt` is also the rule a booking refuses an expired
  quote by, so the two cannot disagree.

## Consequences

- A booking reads its conditions as they were under each change, and a change adds a row; no row changes, so the history of the conditions
  is append-only, like the history of its state.
- The aggregate gains a list of versions it hands over, and no snapshot field: its versions are read from their own table, not loaded with
  the booking, so a booking's read and save do not grow with its history.
- The first version of a booking and its quote carry the same figures, so the quote a booking was made from is still the source of its first
  version after a restart; the quote is kept for that.
- Validity of a quote is a time-dependent read: two reads a moment apart may differ, which is the point. Nothing is written when a quote
  expires.

## When to revisit

When a version must be read in the same request as the booking's decision for many bookings at once, the reads become a batch. When a
version must carry more than the conditions named here (a deposit, a discount reason), the row gets the field and a migration with its
default, and this decision is revisited with the product's owner. When a booking's conditions must be read after its quote is removed,
the quote's first version is kept in the booking's rows rather than read back from the quote.
