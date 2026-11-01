# 26. The conditions as they were accepted: versions kept with the booking, and a traveller's quotes

## Context

Feature 25 of the J3 session (`conventions/storms/conditions-history.yaml`) lets both sides of a booking see exactly what was
accepted, and when: the traveller, the host and anyone who may read the booking read every version of the conditions it was
under, oldest first, each with when it began (`since`) and who brought it in (`by`); a traveller lists the quotes they were
given, most recent first, each with whether it is still valid. The storm decided two hot spots before any code. The versions
are child entities of the booking, few, written with it and never changed, the first when the booking is made and one more
with each change of dates; and the quotes are a query over the quotes, with validity decided with the time as a parameter.
No context and no relationship between contexts is added: everything asked for is Booking's own, and the context map does
not change.

## Decision

- **The versions are rows, written with the booking.** `booking_conditions` holds one row per version (`booking_id`,
  `version`, `since`, `made_by`, the stay, the guests, the lines, the cancellation policy and the house rules). The aggregate
  holds them as `ConditionsVersion` values: `Booking.fromSnapshot` rebuilds them, `Booking.confirm()` and `Booking.request()`
  add the first, and `changeDates()` adds one more. The repository writes them in the same write as the state change, after
  the version check, with `INSERT OR IGNORE` at each position, so a stored version never changes and a conflict or a rolled-back
  transaction stores nothing. This is the shape of the history steps (ADR 0009).
- **Who brought each version in follows from the rule that acted.** The first version is the booking's own, brought in by its
  traveller when the booking is made, whether it was confirmed at once or requested. A change of dates is brought in by the
  traveller who changed them, at the moment of the change. The host brings in no version: a host's decision changes the status,
  not the conditions.
- **A version is the conditions as they stood at its moment.** The stay, the guests, the lines (and so the total, which is
  their sum when read), the cancellation policy and the house rules are copied at the moment; a later change of the listing
  does not reach them, and a later change of dates adds a version rather than rewriting one.
- **A booking made before the versions were kept reads as the one version its row records,** brought in by its traveller at
  its creation (`storedConditionsVersion`, in the domain), as ADR 0009 does for the history. This is an approximation and the
  only one: a booking whose dates were changed before this feature has no record of the conditions it was under before that
  change, and those are not invented. Its earlier conditions are not shown. The first save of such a booking writes the one
  version its row records, so from then on its versions are complete.
- **A quote's validity is one rule, with the time as a parameter.** `isValidAt(validUntil, at)` is valid strictly before
  `validUntil`. Booking's check that a quote may be booked uses the same function, so the list and the booking cannot disagree.
  `GET /quotes/mine` judges each quote at the moment it is read, whether or not it was booked.
- **Who reads the conditions is who reads the booking.** `GetBookingConditionsQueryHandler` uses the same standing as the
  booking and its history (`bookingStandingOf`): the traveller who booked it, the host of its listing, a manager and a viewer of
  its organisation. Anyone else is 404, an anonymous caller 401. `GET /quotes/mine` is for a signed-in traveller and lists their
  own quotes only.
- **A latent fault is fixed on the way.** The booking repository's column list did not select the house-rule columns, so a
  rehydrated booking read its house rules as undefined. The update path never wrote them, so nothing showed it; a version
  written from a rehydrated booking does, so the columns are now selected.

## Consequences

- **The public API** gains `GET /v1/bookings/{id}/conditions` (200 with `[ { version, since, by, checkIn, checkOut, guests,
  lines, total, cancellationPolicy, houseRules } ]`, `version` from 1, oldest first) and `GET /v1/quotes/mine` (200 with
  `[ { id, listingId, checkIn, checkOut, guests, total, validUntil, valid } ]`, most recent first). No existing answer changes.
- **Persistence.** One table is added, `booking_conditions`, created with `CREATE TABLE IF NOT EXISTS` on existing databases.
  The `bookings` table is unchanged. Quotes already keep the moment they were given, so `quotes_by_traveller` serves the list.
- **The context map does not change.** The storm declares no link, and none is added.
- **Cost.** A booking's read loads its versions (one query, or one reading of its row for a booking made before the versions
  were kept); a save writes its new version in the same write. Each version is a short row, and a booking has few.

## When to revisit

When a booking's conditions must be shown to someone who is not a party to it, the storm changes first. When a booking changed
before this feature must show the conditions it was under before its change, a source for them must be found: they are not in
the rows, so the change would have to be backfilled from elsewhere, or the gap accepted in writing. When the total of a version
must be kept as stored rather than summed from its lines, the table gains a column; the lines are what the quote showed, and the
sum is the same number.
