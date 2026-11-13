# 92. A city caps the nights a listing may be let in a year, and a booking that would pass it is refused

Date: 2026-11-13. Feature 93 (a cap on nights per year). The storm (`conventions/storms/night-cap.yaml`) decided its two hot spots before the run:
Booking checks the cap within the listing's calendar transaction, which already prevents double bookings, and asks Regulations for the city's
cap through a port it owns; and Regulations publishes `AdministratorDecided` on `CityNightCapSet` for the audit log. Its contracts are the
owned port `CityNightCaps` (Regulations → Booking) and the integration event `AdministratorDecided` the audit log already reads; no context is
new.

## Context

Some cities limit how many nights a home may be let to visitors in a year. OpenStay should refuse the booking that would pass the limit, rather
than leave the host to find out from the city. The cap is the city's fact, and the count of nights is the listing's bookings; the rule that
refuses is a booking's, and it must be decided in the same transaction that takes the nights, or two bookings made at once could each pass it.

## Decision

- **Regulations keeps one cap per city.** `CityRules` (ADR 81, ADR 90, ADR 91) holds `nightCap`, the most nights a listing in the city may be let
  in a calendar year, a whole number from 1 to 365, or `null` for none. Setting it again replaces it; `null` lifts it. A value outside that is
  refused (`InvalidNightCap`); the shape of the body is the transport's (API-BODY-SHAPE). It is one column, `city_rules.night_cap`.
- **An administrator sets and reads it.** `SetCityNightCap` (`PUT /admin/cities/{city}/night-cap`, `{ nights }`) and `GetCityNightCap`
  (`GET /admin/cities/{city}/night-cap`, `{ nights }`, `null` for a city with none) are open to administrators only (403 to anyone else, 401 to
  nobody signed in). A city is named as search names it, whatever its case.
- **Booking reads the cap from Regulations' read model.** `ICityRuleQueries.nightCapOf(city)` is the read model; Booking's port `ICityNightCaps`
  is answered by an adapter over it (`CityNightCapsOfRegulations`), as Pricing's and Listings' ports are. Booking decides what counts and what is
  refused, and nothing in Regulations counts nights.
- **Each setting is one audit entry.** The aggregate records `CityNightCapSet`, and the policy publishes `AdministratorDecided` with action
  `city-night-cap-set`, the city in lower case and no note, through the outbox (ADR 70, ADR 74).
- **A cap refuses only what comes after it.** Setting or lifting a cap does not touch the bookings already confirmed; Booking reads the cap when
  a booking is confirmed, a request is accepted or its dates change.

## Consequences

- The context map gains one relationship, Regulations → Booking, an owned port (`CityNightCaps`), declared in `conventions/domain.yaml` with its
  reason. Its contract is the `nightCapOf` read.
- `city_rules` gains a nullable column, `night_cap`; no existing row changes, and every city starts with no cap.
- The check of two bookings made at once is Booking's, within its calendar transaction (the storm's first hot spot).
