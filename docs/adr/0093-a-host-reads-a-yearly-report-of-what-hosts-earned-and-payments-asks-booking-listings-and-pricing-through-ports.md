# 93. The yearly report on hosts is Payments' query, and it asks Booking, Listings and Pricing through ports it owns

Date: 2026-11-13. Feature 94 (the yearly report on hosts, for the DAC7 rules). The storm (`conventions/storms/hosts-report.yaml`) decided its one
hot spot before the run: Payments knows what was paid and refunded, and it asks Booking for the nights and Listings for the country through
ports it owns. Its contracts are the owned ports `StayNights` (Booking → Payments), `ListingCountries` (Listings → Payments, added to the link
Payments already has with Listings for `ListingActors`) and `Administrators` (Accounts → Payments, already carried).

## Context

Each year a platform in the European Union reports what its hosts earned through it. An administrator needs, host by host, country and currency,
how many bookings count, their nights, what was paid for them through the provider less what was refunded, and the provider's fees. A host is
reportable when the bookings or the euros reach a threshold, and an amount in another currency is counted in euros at the rates an administrator
set (feature 88, ADR 87).

The storm did not list the rates. Turning an amount in yen or francs into euros needs them, and they are Pricing's fact (ADR 87). Payments had no
way to read them, so the feature needs a relationship the context map does not declare yet: an architecture change, decided here before the code.

## Decision

- **Payments owns the report.** `GetHostsReport` (`GET /admin/hosts-report?year=YYYY`) is a query of Payments, answered from its own ledger of
  payments (what the provider took, refunded and charged) and from the three ports below. Only an administrator reads it (403 to anyone else, 401
  to nobody signed in); a year that is not four digits is refused with 400. Reading changes nothing and writes no audit entry.
- **Booking answers the stays.** `IStayNights` (Payments' port) is answered by an adapter over Booking's read model: for the stays whose check-in
  falls in the year, in any status, the booking, its listing, its host, its currency, its check-in and its nights by its current dates. Booking
  owns the dates; Payments keeps no copy of them.
- **Listings answers the country.** `IListingCountries` is answered by an adapter over Listings' read model: the country a listing is in, `FR`
  until its host sets another (request 84).
- **Pricing answers the rates.** `IExchangeRates` (a new owned port, Pricing → Payments, `mechanism: owned-port`) is answered by an adapter over
  Pricing's exchange-rate read model, which is the one Booking already reads (ADR 87). A currency with no rate counts nothing towards the euros.
- **Accounts answers who reads it.** `IAdministrators` (already carried by Accounts → Payments, ADR 41) decides the administrator.
- **Payments decides what counts.** A booking counts for the year when its payment is `paid` through the provider and it was not refunded in full
  (refunds that succeeded, `refunded`, are less than the amount paid). A payment declared paid by the host (`declared`), or never paid, counts nothing.
  The rows are one per host, country and currency, in that order; `paid` is what was paid less what was refunded, `fees` the provider's fees on those
  payments, in the currency's minor unit (ADR 86). A host is `reportable` when, across their rows, they have 30 bookings or more, or 2,000 euros or
  more of `paid`, every row of the host carrying the same answer.

## Consequences

- The context map gains three owned-port relationships into Payments: Booking → Payments (`StayNights`), Pricing → Payments (`ExchangeRates`), and
  Listings → Payments now also carries `ListingCountries`. They are declared in `conventions/domain.yaml` with their reasons.
- Booking's read model gains one query, the stays checking in during a range, and Payments' read model gains one, the paid payments with what was
  refunded and what the provider took. No table changes; no context is new.
- The report reads the whole year's paid payments and the stays of the year in one pass; it is a yearly, administrator-only read, so it is not
  paginated.
