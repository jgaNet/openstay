# 25. A host blocks the nights, or sets the season, of several listings in one transaction, all or nothing

## Context

Request 22 (changing several calendars at once, `conventions/storms/bulk-calendar.yaml`) lets a host with many places block
the same range of nights in several of their listings, or set the same seasonal price on them, in one request. Either every
listing named changes or none does, and a booking made at the same moment on the same nights ends with one of the two.

The rule so far is one aggregate per transaction: each `ListingCalendar` and each `Listing` is loaded, decided and saved on
its own. A bulk change therefore has two honest shapes. A saga changes each listing in its own transaction and undoes the
ones already changed when a later one refuses, so a client sees a half-blocked state while it runs and a compensation can
itself fail. One transaction over every listing named changes them whole, or not at all.

The storm decided the second, on 2026-11-01: the rule of one aggregate per transaction is broken on purpose for this
request, and the storm's hot spot records why.

## Decision

- **One transaction, several aggregates.** `BlockNightsInListingsCommandHandler` and `SetSeasonalPriceInListingsCommandHandler`
  load every listing named, ask each one to decide (the calendar's `block`, the listing's `setSeasonalPrice`), and only then
  save them all. A listing refused by any of them returns a failed Result before the first save, so nothing is written. The
  base handler runs the whole `execute()` in one unit of work, as `ChangeBookingDates` already does for a calendar and a
  booking (ADR 22).
- **Each aggregate keeps its version check.** Each save stores version + 1 only if the row is still at the version it was read
  at (ADR 7's calendar, and the listing's own row). A booking that takes a night of one of these calendars at the same moment
  is refused by that calendar's version; the base handler re-reads and re-decides, so the booking finds the night blocked and
  is refused, or the block finds it taken and is refused. One of the two wins, never both.
- **Named once, and a named list.** A listing named twice is decided once. An empty list is refused with `NoListingNamed` in
  each context: a change to no listing is a request to be refused, not one to be done.
- **Each refusal is a rule's own.** A listing that does not exist answers the `NotFound` of its context; one that is not the
  caller's answers the aggregate's own refusal (`NotTheListingHost` in Booking, `NotYourListing` in Listings); a listing archived
  for a season answers `ListingIsArchived`. The operation's ERROR names the first of them, as one listing does.
- **No new context and no new relationship.** Booking reads the listings it blocks through `IListingTerms`, the link
  Listings → Booking that ADR 4 declares; Listings changes its own aggregates. Nothing crosses a context.
- **Events.** Each calendar records `NightsBlocked` and each listing records `SeasonalPriceSet`, published from the same
  transaction as the rest of the command (the outbox), once per aggregate changed. No integration event is added.

## Consequences

- A bulk change holds one transaction across every listing it names, so a long list holds it longer. The list is not limited
  here: a host with a very large portfolio is the case to revisit, not a limit set by guesswork.
- A conflict re-runs the whole batch from fresh reads, up to the three attempts of the base handler, and the third conflict is
  the operation's refusal. That re-decides every listing, which is the cost of not undoing anything by hand.
- The rule that a stay may not take a blocked night lives once, in the calendar; the bulk request does not copy it.
- The HTTP shape is the one the API table gives: `POST /v1/hosts/me/block` and `POST /v1/hosts/me/seasonal-prices` are
  accepted at once (202) and their outcome is followed at the operation; a body without the listing ids, the dates or the
  price is a 400 from the transport, and a value the domain refuses is the operation's ERROR, named by its exception.

## When to revisit

When a host needs part of a bulk change to stand while another part is refused, the storm is reopened: that is a partial
result, decided by the product, and it would be a saga with a compensation, not one transaction. When a portfolio is large
enough that one transaction over all its listings is too slow or holds the calendars too long, the change is split by
listing, and the all-or-nothing promise moves to the request, decided there.
