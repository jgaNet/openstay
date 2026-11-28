# 86. Money has a currency in the shared kernel, and every amount of a stay stays in its listing's
> Amended by ADR 88: the statement and the earnings take a `currency` and count the one asked, the euro by default, rather than the euros only.


Date: 2026-11-12. Feature 87 (currencies). The storm (`conventions/storms/currencies.yaml`) decided the hot spots before the run:
a Money value in the shared kernel, made by this feature as an architecture task; and changing a listing's currency is Listings'
command, refused once the listing has a booking or a quote still valid.

## Context

A host in London prices in pounds, one in Zurich in francs, one in Kyoto in yen. Until now every amount in OpenStay was an integer
number of euro cents, in every context: Listings' prices, Booking's quotes and bookings, Pricing's seasons, Payments' payments,
refunds, payouts, statements and ledgers, Support's claims, Sustainability's transparency. The traveller pays in the listing's
currency, and every amount that follows from the stay stays in it. Two amounts in different currencies are never added nor compared.

## Decisions

- **The shared kernel holds `Currency` and `Money`** (`src/SharedKernel/Domain/Money.ts`). `Currency` is one of `CHF`, `EUR`,
  `GBP`, `JPY`, in capitals; any other is refused with `InvalidCurrency`. `Currency.default()` is the euro. `Money` is an integer
  amount in the currency's minor unit (cents, pence, centimes; yen for `JPY`, which has none smaller) with its currency; adding two
  of different currencies is a programming error. Every rule written in cents holds unchanged in the minor unit: the same numbers.
- **Amounts stay integers, and each context keeps the currency beside them.** No stored amount changes shape: a column `currency`
  (`TEXT NOT NULL DEFAULT 'EUR'`) is added to listings, quotes, bookings, payments, payouts and provider fees, so every row made before
  this feature reads in euros. Read models gain `currency` beside the amounts they answer.
- **Listings owns a listing's currency.** `Listing` carries it, `EUR` until set; `DraftListing` takes an optional `currency`, and
  `SetListingCurrency` (`PUT /listings/{id}/currency`, its host or a manager of its organisation) sets it and records
  `ListingCurrencySet`. The listing refuses the change with `ListingCurrencyIsCommitted` when it has a booking in any status, or a
  quote whose validity has not ended at the clock's now. Listings asks that of Booking through a port it owns,
  `IListingCommitments`, answered by `BookingCommitments` over Booking's read models (`IBookingQueries.findByListing`,
  `IQuoteQueries.hasValidForListing`). The domain map declares the relationship Booking → Listings over an owned port.
- **Booking follows the listing.** `ListingTerms` carries the listing's currency; a quote freezes it, and a booking takes its
  quote's. A change of dates keeps it. Booking's facts (`BookingConfirmed`, `BookingRequested`, `BookingAccepted`) carry it, and
  the published payload gains an optional `currency`: a fact told before this feature has none and reads as euros.
- **Payments pays in the booking's currency.** A payment is opened in the currency its booking announces; its fee, its refunds and
  its claim refunds are in it. The provider port takes `currency` on every payment, refund and payout, and OpenStay always sends it;
  donations stay in euros. A payout is in one currency: a weekly payout groups a host's bookings by currency, one payout per
  currency, and a weekly payout in another currency than the euro has its own reference.
- **Adding up never mixes currencies.** The tourist tax is one line per city and currency; the host's statement and earnings count
  euro amounts only; reconciliation matches by type, reference and currency; payment costs count the currency asked (`EUR` by
  default); transparency counts the fees in euros in `providerFees` and `costPerBooking`, and the others in `otherProviderFees`.
- **Search never compares two currencies.** A search may ask a `currency`; `maxPrice` is in the search's currency (`EUR` when none
  is asked) and keeps only listings in it. The listings come by currency code, then in the order request 3 states.
- **Pricing refuses a bulk season across currencies.** `IListingHosts` answers each listing's currency, and setting one season on
  several listings is refused with `ListingsInSeveralCurrencies` unless they share one.

## Consequences

- `Money` is in the shared kernel, but the contexts keep their amounts as integers with a currency beside them rather than as
  `Money` values in every aggregate: the change keeps every stored amount and every existing rule as they were. A context that
  adds or compares amounts across rows uses `Money` or groups by currency.
- The order of an unfiltered search changes only when listings of several currencies are found; a search that finds only euros
  answers exactly as before.
- Revisit if a host must change the currency of a listing that has bookings: the bookings would keep theirs, and every sum by
  listing would have to group by currency.
