# 8. Cancelling a booking: where the refund is worked out, and how it stays owed

## Context

Feature 8 of the pilot (cancelling a booking, decided in `conventions/storms/cancel-a-booking.yaml`) lets the traveller who
made a confirmed booking, or the host of its listing, cancel it, once. The cancellation says what is owed back, under the
policy the booking was made with; nothing has been paid through OpenStay yet, so nothing is refunded. The storm decided two
hot spots before any code: who computes what is refundable is the booking, from its own policy, its lines, who cancels and
today's date, given as a parameter; and the refund is not a payment yet, it is a state of the booking (`owed`), kept apart
from `refunded`, which only payments will reach.

## Decision

- **The booking computes what is owed, and nothing else does.** `Booking.cancel(by, at)` is the one rule: only a confirmed
  booking is cancelled, only once (`BookingNotCancellable`, 409 otherwise), and it records `BookingCancelled` with who
  cancelled it and what is owed. The amount is a pure function, `refundableAmount` (in `Domain/Booking/Refund.ts`), of the
  booking's own lines, its own policy, its check-in, who cancels and the moment, all passed in as values. The moment is a
  parameter with a default (`new Date()`), as `accept()` and `decline()` take theirs.
- **The rule, as the product states it.** The tourist tax (the `external` line) is refunded in full always. A host's
  cancellation refunds everything. A traveller's refunds the tax and the host's lines (`host`) under the policy, by the
  whole days from today (UTC) to the check-in: `flexible` gives all of them one day or more before and nothing on the day;
  `moderate` gives all five or more days before, half from one to four, and nothing on the day; `strict` gives half seven or
  more days before and nothing after. A half is `Math.floor` of the host's lines in cents. The policy is the one stored on
  the booking when it was confirmed, so a later change by the host does not reach it.
- **The cancellation is a state of the booking.** The status becomes `cancelled` (a new `BookingStatus`), and the booking
  keeps `cancelled_by`, `cancelled_at` and `refundable` in its own row, written at the version it was read at as the other
  changes are. The read says `cancellation: { by, at, refundable }` and `refund: { amount, status: 'owed' }`; the refund's
  status is `owed` whenever the booking is cancelled, and there is no code path that sets `refunded`. That is what a later
  payment feature will move.
- **The nights are released in the same transaction.** `CancelBookingCommandHandler` loads the booking for either party
  (`loadBookingParty`: 404 to anyone else, since a stranger does not see the booking), cancels it, releases its nights with
  `ListingCalendar.releaseNights` (`NightsReleased`), and saves the calendar and the booking in the base handler's
  transaction, as declining does. A second writer on either re-reads and re-decides, so the calendar and the booking agree.
- **Who cancelled is the caller's party.** The traveller who made the booking is recorded as `traveller`; the host of its
  listing is recorded as `host`. A host cannot book their own listing (`QuoteOwnListing`), so the two parties are always
  different accounts and the record is never ambiguous.

## Consequences

- **No context is added and the context map does not change.** The feature needs only what Booking already holds: its
  bookings, its calendar, and the policy and lines it was made with. The refund is not a relationship with Payments, which
  does not exist yet; the domain already named refundable in Booking's language (`conventions/domain.yaml`).
- **The public API** gains `POST /v1/bookings/{id}/cancel` (204; 403 is not used since a stranger is told the booking does not
  exist, 404; 409 for a booking that is not confirmed or already cancelled; 401 for a caller not signed in). A booking's
  `status` may be `cancelled`, with `cancellation` and `refund` present on it.
- **Persistence.** The `bookings` table gains three nullable columns (`cancelled_by`, `cancelled_at`, `refundable`). As in
  ADR 7, `CREATE TABLE IF NOT EXISTS` does not add a column to a table that already exists, so a database made before this
  feature must be created again; the pilot still has no migration step.
- **A refund is never refunded here.** Nothing reads `refund.status` other than to report `owed`. Payments will need the
  refund to be a fact of its own with its own state, and that is when `refunded` will be written.
- **Cost.** A cancellation is one read of the booking, one of its calendar, and two writes at versions, as a decline is.

## When to revisit

When payments arrive: the refund becomes a fact that can move from `owed` to `refunded`, recorded in the same transaction as
the payment, and it may need a relationship with a payments context, declared in the context map before it is built. When
the host must hear of a cancellation at once: the planned relationship Booking → Notifications carries it, as an integration
event, decided in a storm. When a stay that has begun can no longer be cancelled, or cancelled only in part, the product
must say so; today a traveller's cancellation after check-in refunds nothing but the tourist tax, as the table says.
