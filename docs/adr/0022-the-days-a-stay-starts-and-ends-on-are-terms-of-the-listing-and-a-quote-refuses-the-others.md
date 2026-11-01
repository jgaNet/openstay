# 22. The days a stay starts and ends on are terms of the listing, and a quote and a search refuse the others

## Context

Feature 18 (`conventions/storms/arrival-days.yaml`) lets a host say on which days of the week a stay may start and on
which it may end: each a non-empty list of `monday` … `sunday`, every day until set. A quote whose check-in or check-out
falls on another day is refused, judged by the weekday of the date in UTC, and a search for such dates does not find the
listing. Only the host sets them.

The storm decided where the days live (on the Listing, as a term, like the discounts, the seasons and the booking window)
and who reads them (Booking, through `ListingTerms`). No new context and no new relationship: the Listings → Booking link
already carries `ListingTerms` (ADR 4, 5, 6, 15, 16, 18, 19, 20, 21), so the storm owes only the command and the event on
the Listings side.

## Decision

- **The days are a value of the listing.** `ArrivalDays` (Listings' Domain) holds `checkInDays` and `checkOutDays`, each a
  non-empty set of the seven weekday names. A repeated day is kept once, and each list is kept in the order monday … sunday,
  whatever order it was given in. A day outside the seven and an empty list are refused (`UnknownArrivalDay`,
  `NoArrivalDays`), judged by the aggregate's factory, not by the transport. The `Listing` aggregate keeps them;
  `Listing.setArrivalDays` is the host's alone (`NotTheHost`), refused on an archived listing, and records `ArrivalDaysSet`.
- **Command `SetArrivalDays`** answers 202 on `PUT /v1/listings/:id/arrival-days`. The body is refused by the transport for
  its shape only (API-BODY-SHAPE): two arrays of strings. Which names are days is the domain's to refuse, behind the 202.
  `GET /v1/listings/:id` gains `arrivalDays: { checkInDays, checkOutDays }`, each in the order monday … sunday.
- **`ListingTerms` carries the days.** `ITermsOfListings.findTerms` and `IPublishedListings.findPublished` answer
  `arrivalDays`; Booking's `ListingTerms` and `FoundListing` carry it through `ListingsAsTerms`, and the quote's
  `QuotedTerms` takes it as the other terms it freezes.
- **The quote decides, in UTC.** `Quote.create` takes the weekday of the check-in from the listing's `checkInDays` and the
  weekday of the check-out from its `checkOutDays`, refusing with `CheckInDayNotAllowed` or `CheckOutDayNotAllowed`, after
  the notice and the advance of the booking window. The weekday is a function of the dates alone, so it needs no time.
  A quote given before keeps the days it was given with.
- **The search refuses such dates.** `SearchListingsQueryHandler` keeps a listing for a stay only when both its check-in
  and its check-out are on days the listing takes. A search without dates is not filtered by the days: they are about a stay.

## Consequences

- Every listing starts with every day allowed, so existing stays and searches are unchanged until a host sets days.
- A stay whose dates fall on a refused weekday is not quoted and not found; a booking made from an earlier quote keeps the
  days it was given with (ADR 15, ADR 19).

## When to revisit

When the days must differ per room or per season, they become a season-like value of the listing and their storm is written
first. When a host must refuse a stay by its length on certain days, that is a stay-limit rule and a new storm.
