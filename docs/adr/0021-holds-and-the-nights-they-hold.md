# 21. Holds and the nights they hold: a hold is an aggregate of Booking, its nights are the calendar's, and a traveller's own hold is theirs to book

## Context

Feature 20 of the second series (holds, decided in `conventions/storms/holds.yaml` before any code) lets a signed-in
traveller hold the nights of a listing for a while, while they decide. Nobody else may quote, book, hold or block them
meanwhile; a search does not find the listing for them; the calendar shows them taken. The traveller who holds them
quotes and books them as usual. A hold ends when it is released, when it is used by a booking of its traveller, or when
its time passes. A traveller holds at most three stays at a time.

The storm decided three hot spots: a hold is its own aggregate, `Hold`, whose nights are taken in the `ListingCalendar`
like a request's, with an expiry; a hold past its time is free with nobody acting, the time read as a parameter; and the
limit of three is a repository count in a domain service, checked and then written, with the window of two simultaneous
holds that both pass accepted. The storm links Booking to Listings through `ListingTerms` only, and no context or
relationship is new.

Two things the storm did not settle are decided here.

## Decision

- **A hold is `Hold`, an aggregate of Booking.** `Hold.place()` generates its Id, takes the stay, the guests and the
  time it runs for, and records `NightsHeld`. It is named for what the traveller does, as `Booking.confirm()` and
  `Booking.request()` are: a factory named `create` would be read by the inventory as the factory of every aggregate in the
  context (its name-based reading of `X.create(` calls attributes each one's events to every handler that makes one). `release()` records `HoldReleased`; `use(bookingId)` records `HoldUsed`.
  Both refuse a hold that is no longer running, as a named refusal (`HoldNotRunning`, 409). A hold is `held`, `released`
  or `used`; "running" is `held` and its time not yet passed, read at a moment.
- **The nights are the calendar's, with a holder.** A night a hold takes is a taking whose booking id is the hold's id,
  whose end is the hold's expiry, and whose `holderId` is the traveller (`holdNights`). The taking keeps the same rules a
  request's taking has: a host's block refuses it, another taking refuses it while it runs, and it is free at its end
  with nobody acting. The calendar records `NightsTaken` for it.
- **A hold refuses everything a quote refuses, and more.** `HoldNights` reads the terms of the stay as a quote does and
  checks them with the same `priceStay` a quote uses, so the same stays are refused for the same reasons. A night held by
  anyone, including a hold of the same traveller, refuses a new hold: a traveller's own holds never overlap, so a hold
  always names one holder for each of its nights.
- **The holder books their own nights.** A booking of a traveller takes the nights its own holds hold (`takeNights` with
  `by`): a night held by a hold of that traveller does not refuse the stay, and is taken from the hold. Nights held by
  another traveller, or by a request, still refuse it, with `NightTaken`. A quote given to the holder exempts their own
  holds in the same way (`blockedNights` with `by`), so a quote for held nights is given to the holder and refused to
  everyone else.
- **A hold is used up by a booking that shares a night with it.** `BookStay` loads the traveller's running holds that
  share a night with the stay, records `HoldUsed` on each, and frees the nights of each hold the stay does not keep
  (`releaseNights`, which records `NightsReleased`), in the same transaction as the booking. The stay's nights are the
  booking's, so a hold used up leaves nothing behind it.
- **Release is the traveller's, and only while the hold runs.** `ReleaseHold` answers 404 for a hold the caller does not
  own, and a refusal (`HoldNotRunning`, 409) for a hold already released, used or past its time. The calendar frees its
  nights in the same transaction as the decision, as a declined request does.
- **The limit is a domain service.** `HoldLimit.check(travellerId, at)` counts the traveller's running holds in the
  repository and refuses a fourth (`HoldLimitReached`, 409). It is checked and then written, not locked, as the storm
  accepted: two simultaneous holds may both pass the count. The limit is three, a named constant in the service.
- **The time a hold runs is read from the environment at start.** `HOLD_TTL_SECONDS` is a whole number of seconds, at
  least 1, 900 when it is not set; a value that is not one stops the application at start, as `QUOTE_TTL_SECONDS` and
  `BOOKING_REQUEST_TTL_SECONDS` do (`Bootstrap/Fastify/holdTtl.ts`).
- **Holds are read as they stand at a moment.** `GET /v1/holds/mine` lists the traveller's holds still running at the
  moment asked, soonest to end first. A search and the calendar show held nights taken whoever asks, as they show a
  request's.

## Consequences

- **No context is added and the context map does not change.** Booking holds the nights; Listings is read through the
  port Booking already owns (`ListingTerms`), as ADR 3 and ADR 5 say.
- **The public API** gains `POST /v1/holds` (201 with `{ id }`; 404 for a listing the caller does not see; 403 for a
  caller who is not a traveller or the host of the listing; 409 for the fourth hold; 422 for a stay a quote would refuse),
  `POST /v1/holds/{id}/release` (204; 404 for another traveller's hold; 409 for a hold no longer running) and
  `GET /v1/holds/mine`.
- **Persistence.** A new table `holds` (one row a hold, versioned), and a column `holder_id` on `taken_nights`.
  `CREATE TABLE IF NOT EXISTS` does not add a column to a table that already exists, so a database made before this
  feature must be created again; the pilot has no migration step yet, as ADR 4, ADR 6 and ADR 7 said.
- **Cost.** A quote and a booking read the holders of a calendar's taken nights with one comparison each, and the limit
  is one count over the traveller's holds, answered by an index on `(traveller_id, status, expires_at)`.
- **Changing dates is not a hold's business.** A booking moved to nights its own holder holds is refused as any taken
  night is: the holder's exemption is for booking a stay, not for moving a booking. It is a rule of its own, to decide in
  a storm if the product wants it.

## When to revisit

When the product wants a holder to move a booking onto their own held nights: the exemption moves into `changeNights`. When
the limit must be exact under simultaneous holds: the count and the write move into one transaction with a lock, and the
window the storm accepted closes. When the pilot gains migrations, `holds` and `taken_nights.holder_id` are the first to add
to an existing database.
