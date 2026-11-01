# 5. A quote is Booking's own aggregate; Booking asks Accounts who is a traveller

## Context

Feature 5 (a quote) makes a traveller ask what a stay would cost, every euro named, OpenStay's share
at zero. The storm decided four hot spots: a quote is its own aggregate in Booking, not part of a
booking; the tourist tax is a term of the listing, declared in Listings and read through ListingTerms;
`QUOTE_TTL_SECONDS` says how long a quote is valid; and Booking asks Accounts whether the caller is a
traveller, through a port it owns (Travellers). The context map declared Accounts → Booking `planned`;
this is the first code that carries it.

## Decision

- **Quote is an aggregate of Booking** (`Booking/Domain/Quote`). `Quote.give()` decides every refusal
  (not published, too many guests, check-in before today, a night the calendar cannot give, a stay the
  listing does not take, the traveller is the host) and records `StayQuoted`. It copies the lines and
  the cancellation policy into itself, so a later change of the listing's terms leaves it as it was
  given. It has no behaviour that changes it; its repository refuses a second save.
- **The lines are always four, in this order:** the nights (`host`), the cleaning fee (`host`), the
  tourist tax, guests × nights × the tax (`external`), and the platform fee, 0 (`platform`). The total
  is their sum. Amounts are cents, as every price of a listing is.
- **The time is a parameter** of `give()`; the handler receives the validity in seconds from the wiring,
  which reads `QUOTE_TTL_SECONDS` (1800 when it is unset or not a positive number), and a clock it may be
  given in tests. The quote stores `validUntil`.
- **The domain service `StayQuoting`** asks the three ports the rule needs — Travellers (Accounts),
  ListingTerms (Listings) and the calendars (Booking's own read side) — then calls `Quote.give()`.
- **The Travellers port is Booking's**: `ITravellers.isTraveller(accountId)`, in
  `Booking/Domain/Quote/Ports`. The adapter `AccountsTravellers`, in Booking's Infrastructure, reads
  Accounts' read model (`IAccountQueries`, exported by Accounts' wiring as `accountQueries`), exactly as
  `AccountsHosts` does for Listings (ADR 3). An account that is not a traveller is refused with
  `NotATraveller`.
- **The tourist tax** is a value object of the Listing (`TouristTax`, whole cents, 0 or more, 0 until
  declared), declared by its host with `DeclareTouristTax`, recorded as `TouristTaxDeclared`, shown on
  the listing as `touristTax` and passed on by ListingTerms.
- **Only the traveller who asked reads a quote**; to anyone else `GET /quotes/{id}` answers 404, as a
  listing one may not see does.
- Accounts → Booking is no longer `planned` in `conventions/domain.yaml`.

## Consequences

- Booking now depends on the shape of Accounts' `MyAccount` read model in two places' worth of
  reasoning, but in one adapter only: a change to it breaks `AccountsTravellers` and `AccountsHosts`.
- A quote whose `validUntil` has passed is still read; whether it may still be booked is the booking's
  rule, written with the booking.
- Nothing holds the nights a quote names: two travellers may hold quotes for the same nights, and the
  calendar decides at booking time.
