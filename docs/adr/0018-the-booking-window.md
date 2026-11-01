# 0018. The booking window: the listing states how soon and how far ahead a stay may start, and the quote and the search read today

## Context

Some hosts need notice before a guest arrives, and none wants a booking three years out. Until now a quote took any
check-in from today on, as far as the calendar, the stay limits and the price allowed; nothing let a host say how much
notice a stay needs or how far ahead it may start.

## Decision

- **The window is a term of the listing.** A `BookingWindow` value object holds the notice (`minNoticeDays`, 0 to 30,
  0 until set) and the advance (`maxAdvanceDays`, 1 to 730, 365 until set), both whole days, the notice never longer than
  the advance. The listing holds it as an invariant of its own, set by `SetBookingWindow` and recorded as
  `BookingWindowSet`, stored as two columns of the listing and saved with it. Only its host sets it.
- **Booking reads the window through its ListingTerms port**, the same port that carries the nightly price, the
  discounts and the stay limits (docs/adr/0003-search-reads-listings-through-a-port.md). No new context and no new
  relationship: the Listings → Booking link already carries `ListingTerms`.
- **Days are counted from today's date to the check-in date, in UTC.** The notice of a stay is the number of days from
  the day it is asked on to its check-in day: zero for a stay starting today, negative for one already past.
- **Time is a parameter with a default** (DOMAIN-NON-DETERMINISM). The quote's handler does not read the clock itself:
  `Quote.create` takes the moment it is given (`at`, the clock by default), and the search takes the moment it is made in
  the same way. The rule is the same for the same day.
- **A quote for a stay outside the window is refused**, with `StayOutsideBookingWindow` naming the notice and the window,
  as a failed Result. It is checked after the stay must not start in the past (`CheckInInPast`), so a past check-in keeps
  its own name.
- **A search for such dates does not find the listing.** With a stay, a listing is found only when the stay starts within
  its window, as it is only when the stay's length and its nights are allowed. Without a stay the window does not apply.
- **A quote keeps what it was given.** The window is copied into the terms the quote reads, and a later change by the host
  does not alter a quote or a booking already made.

## Why

The host states the window because it is a term of its listing: one place that answers how soon and how far ahead a stay
at it may start, like the stay limits beside it. Whether a given day is inside it is a rule of a stay, so it is checked
where the stay is quoted and searched, against the day it is asked on. Reading the clock inside the aggregate would make
the listing answer a question about a particular day, which is not a fact of the listing; reading it in the handler as a
parameter keeps the decision the same for the same state and the same day.

## Consequences

- `CREATE TABLE IF NOT EXISTS` does not add columns to a `listings` table that already exists. A database made before
  this feature needs recreating (or a migration) before the window can be stored; the pilot has no migrations yet.
- The default advance of 365 days means a stay more than a year out is refused until the host widens the window. The
  end-to-end fixtures that booked stays in 2030 now book them within the window (`fixtureDays.ts`).
- A search with a check-in in the past no longer finds listings, as a quote for it is refused.

## When to revisit

When a window must depend on the traveller (a returning guest, a verified account), on the season, or on the stay's length,
which would make it a per-quote rule and not a term of the listing; or when a booking, rather than a quote, must answer
for the window it was made in.
