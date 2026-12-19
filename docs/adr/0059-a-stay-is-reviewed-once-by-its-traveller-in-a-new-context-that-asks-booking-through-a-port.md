# 59. A stay is reviewed once by its traveller in a new context, Reviews, that asks Booking through a port; OpenStay's date is a clock every context is given

_Amended by [ADR 179](0179-a-stay-is-reviewed-from-its-check-out-day.md): the review window now opens on the check-out day._

## Context

Request 57 (`conventions/storms/reviews.yaml`): a traveller reviews a stay that took place, from the day after its check-out up to
14 days after it; the review is published when that window closes, and it is never changed. Travellers choose by what earlier guests
said, so the review is public only once the window has closed; until then only its author reads it, on the booking.

## Decision

- **A new context, Reviews, keeps the reviews** (the storm's first hot spot). Its one aggregate, `StayReviews`, is kept per booking: a
  booking has at most one review, from its traveller, and `booking_id` is unique in the store. Two writers reading no review, sent at
  the same moment, make two inserts; the second conflicts, the handler re-reads and finds the review, and the operation is refused
  (`StayAlreadyReviewed`), as Moderation's reports are (ADR 58).
- **Booking answers whether a stay took place, and who may read its booking.** Reviews asks it through the port `IStays`, which it
  owns, answered from Booking's read model by `BookingStayFacts` (`IStayFacts`, Booking's own port). A stay took place when the
  booking is `confirmed`, its check-out is before the day asked, and it is not unpaid past its payment's deadline, which counts as
  lapsed even before the sweep says so (ADR 34). Who may read the booking is what Booking's read rule says: its traveller, its host, or
  a member of the listing's organisation. The relationship Booking → Reviews is declared in the domain map as owned-port, customer-supplier
  and anti-corruption layer, carrying the contract `Stays`.
- **The window and the publication are decided in the aggregate and the read, on the day asked.** A review is written when the
  day is after the check-out and at most 14 days after it; it is published on the day after that, so the listing read keeps the
  reviews whose check-out is before the day 14 days back. Nothing runs on a timer to publish a review: the read answers from the day.
- **OpenStay's date is a clock every context is given.** `CLOCK_OFFSET_DAYS` (an integer, 0 when not set) is added to the machine's time
  by `openStayClock` in the shared kernel; handlers take a `Clock` and never read the machine's time for business dates. The clock
  is a parameter, so a test gives a fixed day.

## Consequences

- Reviews reads Booking's facts only through `IStays`; it does not read Booking's tables or Listings' or Accounts' read models.
- Reviews is the first context whose business dates all come from the clock. The other contexts still read the machine's time in
  their own handlers and domain objects; giving them the clock is a change in each of them, and until it is made the offset does
  not move their deadlines. Booking's stay check runs on the offset day asked by Reviews, so a review's window is the offset one.
- Revisit if a second reader needs the publication to be a fact of its own (a notice, an event): then the publication becomes a
  domain event recorded at the window's close, not a rule of the read.
