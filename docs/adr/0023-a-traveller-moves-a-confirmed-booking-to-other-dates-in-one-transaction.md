# 23. A traveller moves a confirmed booking to other dates in one transaction, priced as a quote for them would be

## Context

Feature 19 (`conventions/storms/change-dates.yaml`) lets the traveller of a confirmed booking give new check-in and check-out
dates instead of cancelling and booking again. The storm decided two hot spots: the change is one transaction, as a booking is
(ADR 7), with the calendar releasing the old nights and taking the new ones; and the host is not told again, since the booking is
the same booking, so no integration event is published for it.

No new context and no new relationship: Booking already holds the calendar, the quotes and the bookings, and reads the listing's
terms through the `ListingTerms` link from Listings (ADR 4, 5, 6, 15, 16, 18, 19, 20, 21, 22). The storm owed only the command and
the event on the Booking side.

## Decision

- **Command `ChangeBookingDates`** answers 202 on `POST /v1/bookings/:id/change-dates`, with `{ checkIn, checkOut }`. The body is
  refused by the transport for its shape only (API-BODY-SHAPE); the dates are the domain's to refuse behind the 202.
- **Only the traveller of the booking changes it, and only while it is confirmed.** Anyone else is told the booking is not found
  (ADR 7). The aggregate refuses the host with `NotTheTravellerOfBooking` and a booking that is not confirmed with
  `BookingNotConfirmed`, and changes nothing.
- **The nights the booking held are its own.** The handler releases them from the calendar before it prices the new stay, so
  the new stay may keep some of them. The nights it leaves are free for others at once.
- **The new stay is priced by `Quote.create`**, the same rules a quote for those dates applies: the booking's guests, the
  listing's terms of today, its booking window, its arrival days, its stay limits, and the nights the calendar gives at the
  handler's time. Every refusal of such a quote is the change's refusal, by the same name.
- **The quote is not saved and its event is not published.** It is the price the booking takes, not a quote the traveller was
  given: the booking keeps the lines and total it was made with its own; `BookingDatesChanged` is the fact that is recorded.
- **The booking replaces its stay, lines and total** (`checkIn`, `checkOut`, `nights`, `lines`, `total`). Its cancellation
  policy, house rules and the quote it was made from stay its own (ADR 15, ADR 9).
- **One transaction.** The calendar takes the new nights with `holdUntil` null, and the booking and the calendar are saved in
  the handler's transaction. The calendar's version refuses a concurrent taker, and the base handler re-reads and re-decides,
  up to three attempts (CONC-OPTIMISTIC).
- **The record.** `Booking.changeDates` records `BookingDatesChanged` (its stay, its total) and keeps a `changed` step in the
  history, by the traveller, when the change was made (ADR 10). `HistoryStatus` is the status a step may show: a booking status,
  or `changed`. The booking's own status stays `confirmed`.
- **The host is not notified.** `BookingDatesChanged` has no integration event and no subscriber: Notifications hears nothing.
- **The store writes the stay.** The booking's `UPDATE` writes its dates, nights, lines and total with its status; before this
  it wrote the status alone.

## Consequences

- A booking that moves onto nights another booking holds, or a stay the listing refuses, keeps its dates and its history: the
  change is refused as a whole, and nothing is saved.
- A quote made before the change is not affected: it keeps the lines it was given with (ADR 15, ADR 19).
- The `quoteId` of a booking still names the quote it was made from; the changed dates are read from the booking itself.

## When to revisit

When a change must be paid again, or the host must approve it, the change is a request of its own and its storm is written
first. When a change must keep the traveller's original quote as a record, the quote the change priced is saved and its
`StayQuoted` event published, as a quote is.
