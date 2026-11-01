# 9. A confirmed booking is cancelled by its traveller or its host, once; the booking says what is owed back under the policy it was made with, and nothing is refunded yet

## Context

Feature 6 (ADR 7) confirms a booking at once and takes its nights in the calendar; feature 7 (ADR 8) lets a host make a
request that waits for them. A booking that is confirmed can now be cancelled (`conventions/storms/cancel-a-booking.yaml`).
Its cancellation says what is refundable: the tourist tax in full, always; the host's lines in full when the host cancels; and,
when the traveller cancels, the host's lines by the booking's cancellation policy and the days from today to check-in, in UTC.
Nothing has been paid through OpenStay, so what is owed and what was refunded are two different things, and they stay apart.

The storm decided two hot spots before the code: the refund is computed by the Booking, from its own policy, its lines, who
cancels and today's date, given as a parameter; and the refund is not a payment yet, it is a state of the booking (owed), kept
apart from refunded, which only payments will reach. The storm adds no context and no relationship: `links` is empty, and
the one fact a cancellation needs from elsewhere, the nights it frees, is the calendar's own `release`, which ADR 8 already
names as the way a cancelled booking frees its nights.

## Decision

- **A booking is cancelled by its traveller or its host, and only a confirmed booking, and only once.** `Booking.cancel`
  takes the caller as `actorId` and says `traveller` or `host` from the booking's own two ids; anyone else is refused
  `NotPartyToBooking`, and the handler answers them as it answers a booking that is not theirs: not found (ADR 7). A booking
  that is not confirmed (a request still waiting, a declined or an expired one, or one already cancelled) is refused
  `BookingNotConfirmed`, so a cancellation happens once.
- **The refund is decided by the aggregate, from the facts it holds, as a pure function.** `refundableOf` (in
  `Domain/Booking/Refund.ts`) gives the amount in cents from the booking's lines, its policy, who cancels, its check-in and the
  time; the time is a parameter with a default, as it is for accepting and declining. The tourist tax (`external`) is always
  refundable in full. The host's lines (`host`) are refundable in full when the host cancels. When the traveller cancels they
  follow the policy: `flexible` all of them one day or more before check-in; `moderate` all of them five days or more before,
  half from one to four days before; `strict` half seven days or more before. Zero days (the day of check-in) and days after
  it give nothing of the host's lines. A half is the host's lines added together and rounded down to the cent. The platform's
  line is zero and is never refunded. The policy the booking holds is the one the quote froze (ADR 6), so a host who changes
  the listing's policy afterwards changes nothing here.
- **The booking reads as cancelled, with the refund owed, and nothing else changes.** `Booking.cancel` sets the status
  `cancelled`, the cancellation (`by`, `at`, `refundable`) and the refund's status `owed`, and records `BookingCancelled` with
  the refundable amount. The refund is owed by a flag the booking keeps (`refundOwed`), set here and nowhere else; the refund
  the booking reads is `{ amount, status: 'owed' }`, and the status is never `refunded` until a payment says so.
- **The nights are freed by the calendar, in the same transaction.** `CancelBookingCommandHandler` calls
  `ListingCalendar.release`, as declining does, and saves the booking and the calendar over the versions it read; the calendar
  records `NightsReleased` only if it held one of the booking's nights, which a confirmed booking always does.
- **The API.** `POST /v1/bookings/:id/cancel` answers `202` with an operation id, as accepting and declining do. A booking's
  read answers `status` as `cancelled`, and `cancellation: { by, at, refundable }` and `refund: { amount, status }` for a
  cancelled booking only; both are `null` otherwise.
- **The schema of the booking gains two nullable objects, and the database four columns.** `bookings` gains `cancelled_by`,
  `cancelled_at`, `refundable` and `refund_owed` (a flag); a database made before cancellations existed has none of them, and
  they are added on start. Its bookings were not cancelled, which is correct.

## Consequences

- No context and no relationship are added: the feature lives in Booking, which already holds the lines, the policy and the
  calendar. Nothing about `links` or the context map changes, and no contract between contexts is added.
- The `BookingStatus` set grows by `cancelled`, and `BookingReadModel` by `cancellation` and `refund`. Every read of a booking
  answers them, so the lists of a traveller and of a listing show them too.
- The aggregate changes only in its status and its cancellation, as ADR 8 has it: a booking was written once (ADR 7), then
  changed by its host's decision or the sweep (ADR 8), and now also by its cancellation, each save over the version it read.
- A refund is never recorded as refunded here. When payments arrive, the refund's status is changed by a payment's fact, not
  by this aggregate; until then `owed` is the only value and a test holds it.
- The rule for a stay whose check-in has passed is not in the product's words. The code gives the traveller nothing back of
  the host's lines, since no day before check-in is left, and it still allows the cancellation. Refusing a cancellation after
  check-in is a product decision that the storm does not make; it would be a new refusal, not a change to this one.

## When to revisit

When payments exist: a refund is paid, and its status moves from `owed` to `refunded` by a fact of the payment, recorded in a
storm first. When a host should hear of a cancellation: a policy on `BookingCancelled`, declared in a storm first. When a stay
that has begun or ended may no longer be cancelled: a refusal in `Booking.cancel`, decided with the product's owner. When the
policies change: `refundableOf` is the one place the table lives, so a change to it is a change to the feature's rule and its
tests together.
