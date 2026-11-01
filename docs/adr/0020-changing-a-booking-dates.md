# 0020. Changing a booking's dates: one write moves the nights, a quote's rules price the new stay, and the host is not told again

## Context

Plans move by a day or two. A traveller who holds a confirmed booking used to have to cancel it and book again, which
gives up the booking's terms, its history and its place in the listing's calendar. The change must keep "never the same
night twice" and the booking's own policy and house rules, and must price the new stay as a quote for it would be.

## Decision

- **Where it lives.** The command `ChangeBookingDates` belongs to Booking. It moves the booking's stay and lines
  (`Booking.changeDates`) and the listing's nights (`ListingCalendar.changeNights`); the calendar and the booking are
  written in one transaction, as a booking is (docs/adr/0006-booking-and-the-nights-it-takes.md). No new context and no
  new relationship: Booking already reads the listing's terms through `ListingTerms` (docs/adr/0003).
- **Only the traveller who made a confirmed booking moves it.** The host is refused as not the traveller (403); anyone
  else does not see the booking (404). A booking that is not confirmed (a request waiting for its host, a cancelled one)
  is refused as not changeable (409), whatever its dates.
- **The new stay is refused and priced by the rules of a quote.** The checks and the lines moved out of `Quote.create`
  into `priceStay` (`Domain/Quote/Quote.ts`), so a quote and a change read one set of rules: the listing is published,
  the guests fit, the stay starts within the booking window and on an allowed day, its length is allowed, and no night is
  unavailable. The terms are read as the quote reads them, at the listing's terms of today (`termsOfStay`), with the
  booking's own guests.
- **The booking's own nights do not count against it.** A change may overlap the stay it moves from. The calendar names
  the nights unavailable to the new stay as those blocked by the host or held by another booking
  (`ListingCalendar.unavailableFor`).
- **The calendar moves only the nights that change.** `changeNights` frees the nights the booking held and the new stay
  does not keep (`NightsReleased`, naming only them), and takes the new nights it did not hold (`NightsTaken`, naming only
  them). A new night the host blocked, or another booking holds, refuses the whole change, named by its first such night,
  and nothing is changed.
- **The booking keeps its policy and rules.** Its cancellation policy and house rules stay as they were booked; its
  lines and total are replaced by those of the new stay.
- **The history and the event.** The change is a `changed` step of the booking's history, made by its traveller, and the
  booking stays `confirmed`, so it can still be cancelled. It records `BookingDatesChanged`, which carries the new and the
  previous dates. `BookingDatesChanged` is no integration event: Notifications hears nothing, so the host is not told
  again, since the booking is the same booking (request 10).
- **Concurrency.** The calendar's version and the booking's version are checked by their writes. A second writer on the
  same nights is refused by the calendar, and the base handler re-decides the change on a fresh read.

## Why

Moving a booking is one fact about the booking and its nights, so one transaction keeps the calendar and the booking
agreeing, and the calendar is the single place where a night is taken. Pricing the new stay with the quote's own rules
keeps a changed booking and a new quote from disagreeing about what a stay costs or which stays are allowed. The
booking's policy and rules are not re-read, because the traveller agreed to them when the booking was made.

## Consequences

- The `booking_history` table takes a new status, `changed`, which is not a state of the booking; the history schema of
  the API lists it.
- A booking's stored dates, lines and total are now written by its update as well as its creation, and its version still
  guards every write.
- The glossary term `Conditions` (versions of what a booking was accepted under, one more with each change of its dates)
  in `conventions/domain.yaml` has no code behind it yet: this feature records the change as a history step and does not
  keep the versions of conditions. That is a decision for a later feature, when the conditions must be read back.

## When to revisit

When a change must be refused after check-in, or must notify the host, the storm and the event change with it. When the
conditions of a booking must be kept as versions, which the glossary already names, the history of the booking gains a
second record of what was accepted.
