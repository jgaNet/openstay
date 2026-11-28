# 87. Indicative prices: Pricing holds the exchange rates, Booking reads them through a port, and an administrator sets them

Date: 2026-11-13. Feature 88 (indicative prices). The storm (`conventions/storms/indicative-prices.yaml`) decided the hot spots
before the run: the rates are Pricing's, which already shows prices, and Booking's search and quote ask for them through a port
they own; and Pricing publishes AdministratorDecided on RatesSet, so that Backoffice writes the audit entry (V5).

## Context

A traveller from London wants to know roughly what a stay in Paris costs in pounds. The stay is still booked and paid in the
listing's currency (ADR 86); what is new is an amount shown beside it, in another currency, marked as indicative. The rates that
convert it are set by an administrator, and nothing else changes: the search finds the same listings in the same order, and the
quote keeps its lines and its total.

## Decisions

- **Pricing holds the exchange rates.** A new aggregate, `ExchangeRates`, is the one set of rates: how much of `GBP`, `CHF` and
  `JPY` one euro buys, each a number above 0 with at most six decimals, kept as an integer in millionths so that no rate loses a
  digit. Setting them replaces every rate, and a currency left out has none. The base is always `EUR`; any other base, and a rate
  for another currency, are refused with a failed Result (`RatesBaseNotEuro`, `RateForAnotherCurrency`, `InvalidRate`). The
  aggregate is made once and revised after, and is saved at the version it was read at (CONC-OPTIMISTIC), as Regulations' rules are.
- **An administrator sets them; anyone reads them.** `SetRates` (`PUT /admin/rates`) is a command: the guard asks Accounts, through
  the port `IAdministrators` Pricing owns, who the caller is, and anyone else is refused with NotAllowed (403), a request signed in
  by nobody with 401. `GetRates` (`GET /rates`) answers `{ base: "EUR", rates }`, `rates` `{}` until they are set.
- **Each setting is one audit entry.** `RatesSet` is recorded by the aggregate; its policy publishes `AdministratorDecided` with
  the action `rates-set`, the subject `rates` and no note, through the outbox, in the same transaction as the rates. Backoffice writes
  it as it writes every other decision (ADR 70). The relationship Pricing → Backoffice is declared in the domain map.
- **Booking shows an indicative price, at read time, and keeps none.** Booking asks for the rates through the port `IExchangeRates`
  it owns, answered by `PricingExchangeRates` from Pricing's read model. A search (`GET /listings?display=`) and a quote
  (`GET /quotes/{id}?display=`) read the rates when they are asked and add `indicative` to each listing and to the quote:
  `{ currency, nightlyPrice, rate }` and `{ currency, total, rate }`. The conversion is a pure function in the shared kernel
  (`convertIndicatively`): the amount is computed exactly with the rates themselves, rounded half up once to the display currency's
  minor unit; the rate is the display currency's rate divided by the listing's, rounded to six decimals. It is absent when the
  display currency is the listing's own, or when either currency has no rate. A `display` that is not one of the four currencies is
  a 400.
- **Only the read side is new in Booking.** Nothing a booking or a payment does changes: the currency of a stay is the listing's, and
  an indicative price is never stored, never sent to Payments, never a price of the stay.

## Consequences

- The domain map gains one relationship, Pricing → Backoffice (published-language, integration event AdministratorDecided). The two
  existing owned ports carry the new contracts: Accounts → Pricing answers `Administrators` as well as `ListingHosts`, and Pricing →
  Booking answers `ExchangeRates` as well as `StayPrices`.
- Booking's search and quote handlers take one more port. A search with no `display` reads no rates, so it answers exactly as before.
- The shared kernel holds `RATE_SCALE`, `ExchangeRateTable` and the conversion, beside `Money`: the arithmetic of two currencies is
  the same everywhere it is shown.
- Revisit if an indicative price must be kept with a quote (a traveller's receipt in another currency): it would then be a fact of
  Booking's, read from the rates at the moment the quote was given, and not recomputed.
