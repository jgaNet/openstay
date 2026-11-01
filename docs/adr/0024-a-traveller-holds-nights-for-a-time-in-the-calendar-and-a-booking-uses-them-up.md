# 24. A traveller holds nights for a time in the calendar, and a booking of theirs uses the hold up

## Context

Feature 20 (`conventions/storms/holds.yaml`) lets a traveller who is still deciding hold the nights of a stay for a little while, so
that nobody takes them meanwhile. The storm decided three hot spots, which this decision keeps: a hold is its own aggregate, `Hold`,
whose nights are taken in the listing's calendar like a request's, with an expiry, and a booking of its traveller that shares a night
with it uses it up (`HoldUsed`); a hold past its time is free to the calendar without any sweep, and the traveller's list shows only
the holds still running; a traveller holds at most three stays at a time, a count in a domain service, checked then written, with the
window in which two simultaneous holds both pass accepted.

No new context and no new relationship: Booking already holds the calendar, the quotes and the bookings, and reads the listing's terms
through the `ListingTerms` link from Listings (ADR 4, 5, 7, 8). The storm owed the two commands, the query and the events on the
Booking side, and the code carries them.

## Decision

- **A hold is an aggregate, `Hold`.** It holds the nights of one stay of one traveller, for `guests`, until `expiresAt`, which is
  `HOLD_TTL_SECONDS` after it was made (900 when it is not set, read by the composition root). `Hold.start` (the factory of a new hold) records `NightsHeld`.
- **The calendar takes the nights under the hold's id**, like a booking takes them under its own (ADR 7), with `holdUntil` the hold's
  expiry. `ListingCalendar.takeNights` refuses a night that is blocked or held by a booking or a hold whose time has not passed, and
  records `NightsTaken`. The rule that spans the hold and its calendar is a domain service, `HoldOnCalendar`, which places a hold's
  nights and unplaces them, so the command handler does not touch the calendar's behaviours itself.
- **A hold is refused for everything a quote would refuse.** The handler gives the rules of a quote to `Quote.refusalOf`, the same
  rules `Quote.create` applies, which is why they were moved out of `create` into one place. The calendar's answer is asked with the
  traveller's own holds exempt, so the traveller's own nights do not refuse them; another traveller's hold refuses them, as a booking does.
- **The traveller's own holds are free to them.** A quote asks the calendar with the traveller's running holds exempt
  (`ListingCalendar.free` with `ownHoldIds`). A search and the calendar view ask without exemption: the held nights are taken for
  whoever asks, and a search does not find the listing. A block by the host is refused, as a booking's nights are.
- **A booking of the traveller uses up the holds it shares a night with.** Its handler releases each of the traveller's running holds
  that overlaps the stay from the calendar, marks it used (`HoldUsed`), and takes the stay's nights, all in one transaction. The
  nights of a used hold outside the stay are free at once.
- **A release is the traveller's, while the hold runs.** `ReleaseHold` answers anyone else with "not found", as cancellation does
  (ADR 9). A hold that is over, released, used or past its time, is refused with `HoldNotRunning`, and the nights it took are freed
  (`NightsReleased`) with the hold's `HoldReleased`.
- **Three at most.** `HoldLimit.check` refuses a fourth running hold with `TooManyHolds`; the handler counts the traveller's running
  holds through `IHolds` and writes the new hold only if the count allows it. Two simultaneous holds may both pass the count before
  either is saved: that window is accepted, as decided with the product's owner.
- **Ends without a sweep.** A hold past its time is not running: the calendar treats its nights as free by the time it is asked
  (ADR 8), and the traveller's list (`GET /v1/holds/mine`) shows only the holds running at that time. Nothing is written when a hold
  expires.
- **The calendar's methods are named for what they do:** `takeNights` and `releaseNights`, where they were `take` and `release`.

## Consequences

- A hold is one more way to hold nights, so the calendar's answers and its concurrency (ADR 8) stay the same: a hold and a booking
  are saved over the calendar's version, and a lost race is re-run from a fresh read.
- A quote made before a hold is refused for the held nights by anyone who is not the holder, as any quote for taken nights is; the
  holder's own quote made before the hold is not affected.
- `ChangeBookingDates` does not use a traveller's holds: a change of dates that lands on the traveller's own held nights is refused
  as taken, until the hold is released or used up by a booking.
- The inventory of the Booking context lists `BookStay` with the events of a hold it uses up, because the hold is part of the booking.

## When to revisit

When the window in which two holds both pass the limit of three is no longer accepted, the count and the save are made in one
transaction over a per-traveller row, as the calendar's version is. When a hold must reach a listing's host, or be shown on the
calendar as held by a named traveller, the storm of that change is written first. When the holds of many travellers grow large,
expiry is swept as requests are (ADR 8), so the list and the table stay short.
