# 102. A stay's price is read by anyone; a quote is a signed-in traveller's intention

Date: 2026-11-28. Decided by the maintainer for the MCP-first brief's `calculate_total_price` (its §5.1); the storm is
`conventions/storms/indicative-stay-price.yaml`.

## Context

The brief's first tool of the booking journey, `calculate_total_price`, answers what a stay costs before anyone commits:
the traveller compares accommodations on their full price, fees and taxes included, from an assistant, signed in or not.
OpenStay had one way to that figure: `QuoteStay`, a command of a signed-in traveller that creates a quote — an intention,
identified, holding its terms for thirty minutes, from which a booking is made (ADR 100 builds the approval on it). Phase 1
exposed it as the tool, so an anonymous session got the contract's `401` and no price.

## Decision

- **A new query of Booking, `GetStayPrice`, `GET /listings/{id}/price`, for anyone.** It answers the figures a quote would
  carry at that moment — Pricing's lines, the cleaning fee, the tourist tax, the platform's share (zero), the card fee
  where the country passes it on (feature 90), in the listing's currency, with the nightly prices, the cancellation policy
  and the house rules — and the instant it was read at. It keeps nothing, records nothing, and expires nothing.
- **It is not a quote without a traveller.** A quote holds its terms and a booking is made from it; it needs the traveller
  it is given to. The price is a read of the same figures through the same ports (the listing's terms, Pricing, the
  calendar for the nights, the suspended hosts), and the domain says once what they are: `stayLines()` composes the lines
  for the quote and for the price, and `priceStay()` applies the quote's rules without a traveller.
- **The quote's rules apply, except the traveller's own.** The listing published, the guests within its capacity, the stay
  within the booking window, on the arrival days and within the lengths the listing takes, the nights free (read without a
  holder, so a night a traveller's own hold keeps is not free for the price): each refused by its name, as a quote refuses it.
  A host may read the price of their own listing; a host may still not quote it.
- **On the MCP channel,** `calculate_total_price` is `GetStayPrice` (L0, anyone, read-only) and `create_booking_quote` is
  `QuoteStay` (L2, signed-in), the two tools the brief names; a resource `openstay://accommodations/{id}/price{?…}` reads
  the same.

## Consequences

- An assistant compares accommodations on their full price without an account, which is what the journey's first step
  needs; the quote stays the step that commits terms, and the approval of ADR 100 still binds to it.
- The price can differ from the quote taken a moment later: seasons, rates, taxes and codes are those in force when each
  is read. The answer says when it was read; a client that wants held terms asks for a quote.
- One domain function more, and one branch less in `Quote.create`; no new port, no new relationship in the map.

## When to revisit

- If the price must be held for a time without a traveller (a cart for an anonymous visitor): that is a quote given to
  a session, a change to what a quote is, not to this read.
- If a listing's visibility ever depends on who reads it: the price then follows the search's rule for an anonymous
  reader, through the same port.
