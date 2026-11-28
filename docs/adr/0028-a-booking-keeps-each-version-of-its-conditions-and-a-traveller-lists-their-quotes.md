# 28. A booking keeps each version of its conditions as a child entity, and a traveller lists their quotes with whether each is still valid

## Context

Feature 25 (the conditions as they were accepted) is stormed in `conventions/storms/conditions-history.yaml`. When there is a
dispute, both sides of a booking read every version of the conditions it was under, oldest first: when each began, who
brought it, the dates, the guests, the lines, the total, the cancellation policy and the house rules. A traveller also lists
their quotes, the most recently given first, each with whether it is still valid. A version, once there, never changes.

The storm decided two hot spots. The versions are child entities of the Booking aggregate, few, written with the booking,
never changed: the first when the booking is made, one more with each change of dates. A traveller's quotes are a query over
the quotes, with validity decided with the time as a parameter. The map needs no new context and no new relationship: the
versions are Booking's own facts, and the quotes are Booking's own aggregate (ADR 6).

## Decision

- **A version is `ConditionsVersion`, a child entity of `Booking`** (`Domain/Booking/ConditionsVersion.ts`). It holds the
  dates, guests, lines, cancellation policy and house rules the booking stands on, `since` an ISO instant, and `by`, the
  traveller who brought it. It is copied on the way in and out, so no reader can change what the booking holds.
- **The aggregate begins the versions.** `Booking.book` begins version 1, from the moment it is made, by the traveller who
  booked it, for a request as for a booking confirmed at once. `Booking.changeDates` begins one more, from the moment of the
  change, by the traveller who changed the dates. No other transition begins one: accepting, declining, cancelling and
  expiring change the booking's state, not its conditions. The policy and the house rules are the booking's own, so every
  version carries the same two; the guests too.
- **Storage.** A `booking_conditions` table keyed by `(booking_id, version)` is written with the booking, in the same save,
  and each version is stored once. The repository writes only the versions begun since the booking was read or made
  (`newConditions()`), as it writes the history's steps; a conflicting save writes none.
- **Bookings made before this feature.** Opening a database with no `booking_conditions` table creates it and gives each
  booking one version: the conditions it stands on now, from its last `changed` step of the history by the traveller who made
  it, or, for a booking never changed, from when it was made, by its traveller. It runs once. A booking changed before this
  feature has no version from before that change: the store kept the new dates only, not the old ones, so the list starts at
  the last change that is known.
- **Who reads the conditions.** `GET /bookings/{id}/conditions` answers `200` with every version, oldest first, from version 1,
  for the traveller who made the booking, the host of its listing and the members of its organisation (ADR 27), the same rule
  as the history (ADR 10). Anyone else, and an id that is not there, is the same `404`; a signed-out caller is a `401`.
- **A traveller's quotes.** `GET /quotes/mine` answers `200` with the caller's quotes, the most recently given first. The order is
  the order the rows were inserted in, which is the order they were given in: a quote is inserted once, when it is given, so no
  column was added. Each carries `valid`, which is `validUntil` after the time it is read at, booked or not. The rule is the
  one that refuses to book an expired quote (`Booking.book`), so the list and a booking agree on what expired means.
- **Time is a parameter with a default.** `GetMyQuotesQuery` takes `at` (default: now); `isValidAt(validUntil, at)` is the
  rule and takes the time it is decided at. The controller passes nothing, so the handler reads the clock once, as the holds
  list does.

## Consequences

- A version is only as good as the transition that begins it. A new transition that changes the dates, the guests, the lines,
  the policy or the house rules must begin a version in the same transition, or the history of conditions has a hole that no
  storage test would notice. `changeDates` is the only one today.
- The conditions of a booking changed before this feature are approximate in one place: the first known version is the one
  after the earliest change the store knows. The earlier dates and lines are not recoverable.
- Quote validity is not stored: it is computed when the list is read, so a quote read at a later time reads invalid, as it
  should, without anything written. The list grows with the traveller's quotes; a quote is never removed by this feature.
- The versions are a read model of the booking's own facts, so no context reads another for them, and Notifications does not
  hear of a version: nothing crosses a context boundary.

## When to revisit

- A payment or a refund changes what a booking owes: it is a new transition, and if it changes the conditions it begins a version.
- The quotes grow without bound for a traveller who asks often: an expiry or a clean-up of expired quotes moves to the write
  side (ADR 6 names it), and the list then shows only what is kept.
- A dispute needs the version a booking was under at a given instant rather than the list: a read by time over the same rows
  would answer it without a new table.
