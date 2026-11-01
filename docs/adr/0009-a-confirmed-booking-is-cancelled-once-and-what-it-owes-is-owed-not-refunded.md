# 9. A confirmed booking is cancelled once, by its traveller or its host; the booking decides what is owed back, the calendar frees its nights, and a refund stays owed until payments exist

## Context

Feature 8 (cancel a booking) is stormed in `conventions/storms/cancel-a-booking.yaml`. A traveller or a listing's host
cancels a confirmed booking, once. The cancellation says what is refundable: the tourist tax in full, always; the rest
of the total (the host's lines) in full when the host cancels, and when the traveller cancels by the booking's own
policy and the days before check-in. Nothing has been paid through OpenStay yet, so what is owed and what was refunded
are two things, and only the first is recorded here. The map needs no new context and no new relationship: Booking
already owns the bookings, the calendar and the policy each booking was made with, and Booking → Notifications stays
`planned`, as the storm does not carry it.

## Decision

- **The booking decides what is refundable.** `refundableOf` (`Domain/Booking/Refund.ts`) is a pure function of the
  booking's own policy, its lines, who cancels, the check-in and the moment, given as a parameter. The tourist tax (the
  `external` lines) is refunded in full. A host's cancellation refunds the rest too. A traveller's refunds it by the policy
  counted in whole UTC days from the UTC day of the cancellation to the check-in: `flexible` all from 1 day before; `moderate`
  all from 5, half from 1 to 4; `strict` half from 7; nothing on the day of check-in or after it. A half is rounded down to
  the cent. A policy the booking does not know is corrupted state, and throws.
- **The policy is the one the booking was made under.** A booking keeps its quote's policy and lines (ADR 7); a host's
  later change to the listing does not reach it.
- **Cancelling is `Booking.cancel`.** Only the booking's traveller or its host may cancel (`NotABookingParty` for anyone
  else), and only a `confirmed` booking (`BookingNotConfirmed` otherwise, which covers a second cancellation and a request
  still waiting). It moves the booking to `cancelled`, stores who cancelled it, when, and the refundable amount, and records
  `BookingCancelled`. The refund is not a state of its own in storage: a cancelled booking reads as `refund: { amount,
  status: 'owed' }`, and `refunded` is not a status there is yet.
- **The nights are freed in the same transaction.** `ListingCalendar.release(bookingId, { kept: true })` frees every night a
  cancelled booking took, held or kept, and records `NightsReleased` only when a night was freed. The default `release`
  still frees only holds (ADR 8): declining and expiring never free a confirmed night. A cancellation is the one case where
  a taken night is released, as ADR 7 said it would be.
- **Storage.** The bookings table gains `cancelled_by`, `cancelled_at` and `refundable`, added by a guarded migration like
  the status columns before them; a booking made before them has none and is not cancelled.
- **HTTP follows the convention of commands:** `POST /bookings/{id}/cancel` answers `202 { operationId }`, and the outcome is
  followed at `GET /operations/{operationId}`. The read model adds `cancellation` and `refund` only to a cancelled booking.

## Consequences

- A cancelled booking's refund is a number the booking owes, and nothing moves money. A later payments context reads
  `refundable` and records `refunded` against it; until then `owed` is the only status.
- The refund rule is the product's, and it lives once, in `refundableOf`. A change to the table is a change there and in
  its table test, not in the handler or the screen.
- Days are counted in UTC, as the product states. A traveller in a timezone ahead of UTC who cancels just after local
  midnight may be counted a day later than they expect; that is the product's rule, and it is stated here so that it is
  visible.
- The platform's lines are not the host's lines and are not named in the table. They are zero today, and are refunded
  under the same policy as the host's lines (every line that is not tourist tax). If the platform takes a share, the table
  must say whether that share is refundable.

## When to revisit

- Payments exist: a refund is paid and reads as `refunded`, and `refundable` is what it is paid from.
- A notice to the other party (Booking → Notifications) is built: it reacts to `BookingCancelled`.
- The platform takes a share of a booking: its refund rule is decided before the share is.
