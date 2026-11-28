# 69. A stay the platform cancelled owes its traveller one notice, and Notifications keeps one notice per kind for a booking

## Context

Request 66 (`conventions/storms/suspending-accounts.yaml`): a host is suspended, and each stay of the host to come is cancelled by the
platform. Each traveller whose stay was cancelled this way gets a notice: `POST {NOTIFY_URL}` with `{ id, kind: "booking-cancelled", accountId,
bookingId }`, sent again until accepted, and never more than one notice for the cancellation. ADR 12 kept one notice per booking, keyed
by `booking_id` alone. A booking that is confirmed already owes its host a notice (`booking-confirmed`), so a second notice about the same
booking, of a different kind, would be refused under ADR 12's uniqueness.

## Decision

- **Booking says the cancellation in its public words.** The integration event `BookingCancelled` (SharedKernel, `BookingIntegrationEvents.ts`)
  carries the booking's id, the traveller's account id, who cancelled it (`traveller`, `host` or `platform`) and what is refundable. Booking
  owns the cancellation; Notifications reads it.
- **Notifications owes a notice only for a stay the platform cancelled.** The notice for `BookingCancelled` is owed when `by` is `platform`,
  and only then; the body is `{ id, kind: "booking-cancelled", accountId: travellerId, bookingId }`, `accountId` the traveller's.
- **One notice per kind for a booking.** Notifications' notices are unique on the pair of `booking_id` and `kind`, not on `booking_id` alone.
  A confirmed booking's notice to its host and its cancellation notice to its traveller are two notices with two kinds, each sent once and
  retried until accepted (ADR 12's retry is unchanged). This supersedes the uniqueness wording of ADR 12, which said one notice per booking.
- **Once, whatever happens.** The notice's id is the notice's own, made once when the fact is handled and stored with it, so a server killed
  and started again sends the same notice under the same id, and the unique pair keeps a second one from being owed.

## Consequences

- ADR 12's retry, its two-second deadline and its back-off apply to the cancellation notice as they do to the booking notice; nothing
  about delivery changes.
- A traveller whose cancelled stay is refunded hears of it once, and a host's notice of the confirmation is untouched.
- A future kind of notice about a booking is a new kind, not a second copy of an existing one.
