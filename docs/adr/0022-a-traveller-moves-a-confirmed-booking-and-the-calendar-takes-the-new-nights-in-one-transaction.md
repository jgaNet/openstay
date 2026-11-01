# 22. A traveller moves a confirmed booking, and the calendar releases and takes its nights in one transaction

## Context

Request 19 (changing a booking's dates, `conventions/storms/change-dates.yaml`) lets the traveller who made a confirmed
booking give new check-in and check-out dates. The new stay is priced as a quote for those dates would be, at the
listing's terms of today, and the nights the booking held count as its own: the old nights the new stay does not keep
are free again. The cancellation policy and the house rules stay the booking's. The host is not notified again.

The storm decided two hot spots: the change is one transaction, as the booking (ADR 7 and ADR 8 keep the calendar and
the booking in one), and no integration event carries it, so Notifications hears nothing. It did not say where the new
stay is priced and refused, nor how the booking's own nights are told apart from another booking's.

## Decision

- **Priced and refused as a quote is.** `ChangeBookingDatesCommandHandler` builds the new stay with the quote's own
  `QuoteStay` and `Quote.create`, from the listing's terms read through `IListingTerms` for the new span. So everything a
  quote refuses (the nights taken, the stay's length, the booking window, the arrival days, a listing not published) is
  refused by the same rule, once. The quote is built only to be priced; it is not saved and its event is never published.
- **The booking's own nights count as free.** The handler releases the calendar's nights of this booking first, in memory,
  and asks the calendar whether every new night is free. Nothing is saved unless the new stay is given and its nights are
  taken, so a refusal leaves the nights as they were.
- **The booking replaces its stay and lines, and keeps the rest.** `Booking.changeDates` is refused unless the caller is the
  traveller who made it (`NotTheBookingTraveller`) and the booking is confirmed (`BookingDatesNotChangeable`). It keeps its
  policy, house rules, guests and key, and replaces the check-in, check-out and lines with the new stay's. The new lines
  total the new total, as `GET /v1/bookings/{id}` reads them.
- **One transaction, and a version check on each side.** The calendar releases and takes its nights and the booking is
  saved in the same transaction (`CommandHandler`). The calendar's version refuses a concurrent taker of a night, and the
  booking's version refuses a concurrent change; the base handler then re-reads and re-decides, as for a booking (ADR 25).
- **The history records the change.** A `changed` step, made by the traveller, is added to the booking's history. The status
  of the booking stays `confirmed`: a change is a step of the history, not a state the booking is in. The history's status
  type is `BookingHistoryStatus`, the booking's states plus `changed`.
- **Events.** The booking records `BookingDatesChanged`; the calendar records `NightsReleased` and `NightsTaken`. None is an
  integration event, so Notifications hears nothing of the change (request 19).

## Consequences

- No context and no relationship is added. The Listings → Booking link stays the one ADR 4 declares, carried by
  `ListingTerms`; the change reads the listing's terms through it for the new span and nothing more.
- The rule that decides a stay lives once, in Booking's quote. The change does not copy the rules; it asks the quote for them.
- The HTTP shape is the one the API table gives: `POST /v1/bookings/{id}/change-dates` with `{ checkIn, checkOut }` is
  accepted at once (202) and its outcome is followed at the operation; a body without both dates is a 400 from the transport,
  and a stay the domain refuses is the operation's ERROR, named by its exception.
- A confirmed booking always has its nights taken, so the calendar it changes is the one that took them; the handler creates
  a calendar only where the storage has none, as a booking does.

## When to revisit

When the host must be told of a change, the storm is reopened: a change becomes an integration event, and Notifications
decides what it tells the host. When a change must be paid for, the difference of the lines is a fact of the payment, not of
the booking, and is decided there.
