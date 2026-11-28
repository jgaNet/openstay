# 90. A city sets its tourist tax as a rule the quote applies in place of the host's figure

Date: 2026-11-13. Feature 91 (tourist tax set by the city). The storm (`conventions/storms/city-tourist-tax.yaml`) decided its hot spots
before the run: Pricing asks Regulations for the city's rule through a port it owns, and the host's declaration stays, unused while the city
has a rule; Listings asks Regulations through its port; Regulations publishes AdministratorDecided on CityTouristTaxSet (V5).

## Context

Until now a host declared the tourist tax of a listing, per guest and per night (request 5), and a quote had one line for it, `for`
`external`. Some cities set the tax themselves, and not always as a fixed amount per guest: a percentage of the night's price, capped per
guest, and children may be exempt. Where OpenStay knows a city's rule, the quote applies it rather than each host's own figure.

## Decision

- **Regulations holds the rule of each city, in the aggregate it already holds for the city.** `CityRules` (ADR 81) gains a tourist tax
  rule beside the registration rule: `per-guest-night` (an `amount` per guest and night, 0 or more) or `percent` (a whole `percent` of 1 to
  10 of each night's price per guest, capped at `capPerGuestNight`), either with `childrenUnder` (1 to 18, `null` for nobody exempt). The
  city is named as search names it, whatever its case. Setting it replaces the rule; there is no removing one. The values are checked by the
  aggregate (`InvalidTouristTaxRule`), not by the body's schema (API-BODY-SHAPE). `SetCityTouristTax` (`PUT /admin/cities/{city}/tourist-tax`)
  answers at once, as the other administrator decisions do; only an administrator sets it (403 to anyone else).
- **Each setting is one audit entry.** The aggregate records `CityTouristTaxSet`; its policy publishes `AdministratorDecided`
  (`city-tourist-tax-set`, subject the city in lower case, no note) through the outbox (ADR 70).
- **Pricing computes the tax, through a port it owns.** `ICityTouristTaxes` (answered by an adapter over Regulations' read model, as
  `IPassThroughCountries` is) gives a city's rule as it stands when a quote is given. The domain service `CityTouristTax` in Pricing holds
  the arithmetic: for `per-guest-night` the taxable guests times the nights times the amount; for `percent`, each night's price (before any
  discount, without the cleaning fee or the extra guests' fee) divided by all the guests, times the percent, rounded down to the cent and at
  most the cap, times the taxable guests. Taxable guests are the guests less the children under `childrenUnder`. Booking asks for the tax
  through `IStayPrices` (the answer is `null` when the city has no rule, and the host's figure applies as before).
- **Listings shows the rule through its own port.** `ICityTouristTaxes` in Listings is answered by an adapter over the same read model; the
  listing read gains `cityTouristTax`, or `null`.
- **Children are guests.** A quote may say how many of its guests are children (0 when not given, refused when more than the guests); the
  quote, its booking and the booking's read models keep them. Children change the price only where the city exempts them.
- **What follows.** A quote or a booking given already keeps its tax; a change of dates is priced as a quote would be today, with the
  booking's children. The tax collected is still the bookings' tourist tax line.

## Consequences

- The context map gains a contract on two existing relationships, Regulations → Pricing and Regulations → Listings (`CityTouristTaxes`), and
  Regulations → Backoffice carries one action more, `city-tourist-tax-set`. The Regulations → Listings relationship was declared planned for
  the registration contract; the code now carries it, so the declaration is no longer planned.
- The cities' rules are kept in the same table as the registration rules, with columns added to it; a city with a tourist tax rule and no
  registration rule reads the registration rule that needs nothing.
- Revisit if a city's rule must be kept for quotes given while Regulations is down (a cached rule would be a copy that drifts).
