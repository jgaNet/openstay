# 43. The extra-guest fee: Pricing's first rule, and what it takes from the other contexts

## Context

A place for two that takes four costs the host more: more sheets, more water. A host wants to charge a fee per guest
above the guests the price includes, per night, and a traveller must see that line before they commit. Until now the
price of a stay was the nights, the discount, the cleaning fee, the tourist tax and the platform's share; nothing in
the application priced a guest.

The J4 session declared Pricing as a context, empty, and decided that the prices would move there from Listings at
feature 41 (docs/adr/0027-the-j4-session-payments-and-pricing.md). Feature 41's storm
(`conventions/storms/extra-guest-fee.yaml`) decided the relationships it needs: Pricing asks Listings whose listing it
is (ListingHosts), and Booking asks Pricing for a stay's price lines through a port it owns (StayPrices).

## Decision

- **The fee is Pricing's.** Pricing owns `ListingPrices`, one per listing, which holds its extra-guest fee: the guests
  the price includes (`fromGuests`, from 1 to 20) and the fee per extra guest per night, in cents (0 or more). None
  until its host sets it. `SetExtraGuestFee` is refused as a failed Result unless the caller is the listing's host or a
  manager of its organisation. `ExtraGuestFeeSet` is the domain event the aggregate records.
- **A quote asks Pricing for the stay's price lines.** Booking owns the `StayPrices` port; its adapter reads Pricing's
  read side (`IStayPriceQueries`), which answers the line of the extra guests, `for` the host, named `Extra guests`,
  when the stay has more guests than `fromGuests` and the fee is above zero. The line is the extra guests times the
  nights times the fee. It is not discounted: the discount line is computed on the nights alone, as before.
  Quotes, holds and date changes read the lines when they are priced; a quote already given keeps its lines.
- **Listings shows the fee.** Pricing publishes `ExtraGuestFeeSet` in the published language, from a domain event
  handler, through the outbox like every other fact. Listings consumes it in a reaction of its own and keeps a copy in
  its own table, which its read side joins into `GET /listings/{id}` as `extraGuests` (`null` until set). Listings does
  not import Pricing: the copy is its own read model.
- **Pricing reads the listing and the organisation through ports it owns.** `ListingHosts` answers the host and the
  organisation of a listing, from Listings' read side. `Collaborators` answers whether an account owns or manages an
  organisation, from Accounts' read model. Both adapters translate into Pricing's own words in its Infrastructure.

### The relationships, as the domain map now declares them

| From | To | Mechanism | Carries | Status |
| --- | --- | --- | --- | --- |
| Listings | Pricing | owned port | `ListingHosts` | active (was planned) |
| Pricing | Booking | owned port | `StayPrices` | active (was planned) |
| Accounts | Pricing | owned port | `Collaborators` | new in this feature |
| Pricing | Listings | integration event | `ExtraGuestFeeSet` | new in this feature |

The two new relationships are the architecture task this feature needed beyond the storm's list: Accounts' organisation
managers must reach Pricing, and Listings' page must show a fee Pricing owns. Each is declared in
`conventions/domain.yaml` with its reason.

## What is not done here: the seasons, the discounts and the bulk prices

The storm's first hot spot says that seasons, discounts, last-minute prices, extra guests, codes and bulk prices move
from Listings to Pricing in this feature. In this change only the extra-guest fee is Pricing's. The seasons
(docs/adr/0016-seasonal-prices-on-the-listing.md), the discounts (docs/adr/0017-discounts-on-the-listing-and-the-quote-decides.md)
and the bulk seasonal prices still live on the listing: moving them touches the listing aggregate, its schema, the
routes that set them, the listing's page and Booking's terms port, and their existing specs. Last-minute prices and
promotion codes are not yet built, so there is nothing to move for them. The move is a later step and is recorded here
so that it is not forgotten; `conventions/domain.yaml` says the same.

## Why

The fee is a term of a listing's price, so it is decided once, by one context, and the rule that decides who may set it
(the host, or a manager of the organisation) stays with it. A quote reads the fee the way it reads the nights: through
a port Booking owns, so the traveller sees the price as it was when the quote was given, and a later change never
rewrites it. Listings' page needs the fee for display only, so it keeps a copy fed by the published language rather
than reaching into Pricing, which keeps the dependency pointing one way at each boundary.

## Consequences

- Pricing has its first command, event, port and table; its wiring imports Listings' and Accounts' wiring, which
  export the ports Pricing asks.
- Listings gains one table, one reaction and one column in its read side; its aggregate is unchanged.
- Booking's quote gains a line only when a fee applies, so every quote without one is priced as before.
- The domain map gains two relationships and loses the `planned` mark of two.

## When to revisit

When the seasons and discounts move to Pricing, which will need the listing's page to read them from Pricing's
published events the same way it reads the fee, or when a second price per guest (for children, for a pet) needs the
same line.
