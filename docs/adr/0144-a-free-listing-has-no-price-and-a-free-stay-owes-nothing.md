# 144. A free listing has no price, and a free stay owes nothing

Date: 2026-12-10. **Accepted**, by the owner, in the free-hosting storm (`conventions/storms/free-hosting.yaml`).

## Context

The owner asked for couch surfing: a host offers a sofa or a room for nothing, a traveller asks with a word about themselves, the
host accepts or declines, and no money is asked, taken or owed. The storm decided that it is a listing its host makes free, not a
context of its own: a free listing keeps the calendar, the search, the requests, the reviews and the conversations of every
listing, so no night is ever given twice. What it left to the code is how "nothing" reaches each context that speaks of money.

## Decision

- **Listings decides that a listing is free** (`SetFreeHosting`, `PUT /listings/{id}/free-hosting`, `FreeHostingSet`): the longest
  stay it takes, 1 to 14 nights, 3 when none is said (`InvalidFreeStayLength`). A listing's nightly price may be absent: it is drafted
  without one; a paid listing is not published without one, nor made paid again, nor described without one once published
  (`NightlyPriceMissing`). A free listing is on request, and stays so (`FreeListingIsOnRequest`), and asks no registration number.
- **The other contexts read `free` through the ports they own already**, so the context map does not change: Booking's `ListingTerms`
  and Pricing's `ListingFacts` gain the flag, and the nightly price reads 0 for them.
- **Pricing refuses every price of a free listing** (`ListingIsFree`): its nights, its seasons, its discounts, its extra guests, its
  last-minute discount and its promotion codes. Clearing seasons is still accepted: it sets no price.
- **Booking asks Pricing nothing for a free stay.** Its quote, its price read by anyone and its change of dates have four lines at 0
  (the nights, the cleaning fee, the tourist tax, the platform's share), every night at 0, no promotion code and no card fee. A stay
  longer than its host takes is refused when it is quoted (`FreeStayTooLong`).
- **A free stay is asked for with an introduction** (`introduction` on `POST /bookings`, trimmed, 1 to 2,000 characters:
  `IntroductionMissing`, `IntroductionTooLong`), kept on the booking and shown to both parties.
- **The host of a free listing may ask for a traveller's card verified, never charged** (`cardRequired` on
  `PUT /listings/{id}/free-hosting`, off unless they say so; the listing answers `freeCardRequired`, and a search does too), the
  owner deciding on 10 December 2026 that a verified email does not always keep out the accounts made to waste a host's nights, and
  that it is the host's to ask. A free stay there is refused to a traveller without one (`CardNotVerified`). Payments keeps the check: a
  `CardCheck` per account, started on the provider's page (`VerifyCard`, `POST /travellers/me/card-check`, which takes the path to
  send the traveller back to), verified when the provider's webhook says so (`ApplyCardCheckEvent`), and verified for good; a page
  left to expire ends the attempt, and a new one is asked under a key of its own. With Stripe it is a Checkout Session in setup mode:
  the card is verified, with 3-D Secure where its bank asks, and no amount is taken or held. Booking asks through a port it owns
  (`TravellerCards`), answered from Payments' read model, as it asks for a booking's payment. A host needs no card, and a server with
  no provider refuses the check, and so a free stay whose host asks for one, as it refuses whatever needs the provider.
- **A stay that owes nothing is settled.** A booking whose total is 0 has no payment deadline, is never lapsed (`BookingIsPaid`), and
  its arrival instructions, its arrival and the host's contact follow as for a paid stay. The `bookings` table keeps `owes_nothing`
  beside `paid_at`, so the sweeps read it without reading the lines. Payments already opens no payment for a total of 0.
- **A free stay's nights count towards no city's night cap**: the calendar marks them (`uncapped`), and neither takes nor keeps one
  refused by a cap, nor counts one for a later let.
- **A host who asks for money anyway is reported for it**: `asked-for-money` joins the reasons a listing is reported for.

## Consequences

- A search finds free listings with the others, says which are free (`free`, `freeMaxNights`), and only them with `free=true`
  (`InvalidFreeFilter` for any other value).
- A stay accepted under one mode keeps it: a listing made paid or free changes the stays asked after, never the lines of one made.
- A stay that costs 0 for another reason (a promotion code of 100 %, were there one) is settled the same way: what decides is what is
  owed, not why.
