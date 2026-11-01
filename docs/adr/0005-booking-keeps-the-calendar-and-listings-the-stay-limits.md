# 5. Booking keeps each listing's calendar of blocked nights, and the stay limits are a term of the listing that Booking reads

## Context

Feature 4 (the host's calendar) is stormed in `conventions/storms/host-calendar.yaml`. A host blocks and frees nights,
sets the shortest and the longest stay a listing takes, and anyone reads the calendar of a listing. Search keeps to
both: a listing is not found for a stay with a blocked night, or a stay shorter or longer than it takes.

Decision 4 left search with a placeholder, `OpenCalendars`, which said every night of every listing was free, and
declared that the calendar feature would replace it with the aggregate that keeps the nights. The relationship
Listings → Booking already carries `ListingTerms` (ADR 4), so this feature needs no new context and no new
relationship: the map is unchanged.

## Decision

- **The blocked nights are Booking's, in one `ListingCalendar` per listing** (`Domain/Calendar`), beside the nights that
  requests and bookings will take, so that the rule against a night booked twice is one rule. The calendar holds its
  listing, the host it was made for, and the nights blocked. A night is a `YYYY-MM-DD` day; a range is `NightRange`, one
  night at least and 365 at most.
- **The host is read from the listing's terms, once, when the calendar is made.** `BlockNights` and `UnblockNights` ask
  Listings' terms for the listing (`IListingTerms.findById`), and the calendar refuses a block or a free by anyone who
  is not the host it was made for. A listing keeps its host for good, so the calendar's host does not go stale.
- **Blocking a blocked night, or freeing a free one, changes nothing and records nothing.** A block or a free records
  `NightsBlocked` or `NightsUnblocked` only when at least one night changed; its payload is the range asked for.
- **The stay limits are Listings' term, in the `Listing` aggregate** (`StayLimits`: whole nights from 1 to 365, the
  shortest not above the longest; 1 and 365 until set). `SetStayLimits` is the host's command; `StayLimitsSet` is its
  fact. The listing's view carries them, so `GET /v1/listings/{id}` shows them.
- **Booking reads the stay limits through `ListingTerms`,** which gains `minNights`, `maxNights` and `findById`. The port is
  still Booking's: its words, its adapter (`ListingsTerms`) over Listings' read model. The contract is widened, not moved.
- **Search answers from the calendars.** `OpenCalendars` is replaced by `CalendarsOfListings`, which asks the calendar
  repository; a listing with no calendar has no night blocked. The search also skips a listing whose limits do not take
  the stay's nights. Its order and its port are unchanged.
- **A calendar read (`GET /listings/{id}/calendar`) is `GetCalendar`,** answering one entry per night in date order. A
  listing is seen as Listings sees it: a published listing by anyone, any other one by its host alone, and to anyone
  else it does not exist (404), the same as an id that is not there.
- **Storage:** two tables, `listing_calendars` (one row per listing, its version) and `blocked_nights` (one row per blocked
  night). Concurrency is the version check of ADR 8; two first blocks of one listing race on the unique row, and the loser
  is a conflict that is re-decided on the winner's calendar.

## Consequences

- Booking now keeps state. A later request or booking adds its holds to the same calendar aggregate, and the search
  does not change, as ADR 4 said.
- The rule that a night a booking or a request took cannot be blocked is not yet in the code: no booking holds a night
  yet. The calendar's `block` is written to take that check when it arrives.
- The listings table gains two columns, `min_nights` (default 1) and `max_nights` (default 365). The schema is created
  with `CREATE TABLE IF NOT EXISTS`, so a database made before this feature is migrated by `SqliteListings`, once, with
  `ALTER TABLE` guarded by `PRAGMA table_info`. This is the first migration in the application; the next one follows it.
- `ListingTerms` and `ListingView` are the contracts this link carries: a change to either is a change to what Booking
  reads, and is stated in the port's file.

## When to revisit

When bookings and requests arrive, their holds are read by the calendar (the same aggregate, or a port it owns), and
the block refuses a booked night. When a listing's blocked nights grow large, the calendar keeps ranges rather than one
row a night. When the schema needs a second migration, the migration moves to a versioned step rather than a guard.
