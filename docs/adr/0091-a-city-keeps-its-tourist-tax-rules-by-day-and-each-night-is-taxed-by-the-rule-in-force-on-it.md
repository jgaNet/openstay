# 91. A city keeps its tourist tax rules by day, and each night is taxed by the rule in force on it

Date: 2026-11-13. Feature 92 (tax rates that change on a date). The storm (`conventions/storms/tax-rates-by-date.yaml`) decided its hot spot
before the run: Pricing asks Regulations for the rule in force each night, and Regulations keeps a city's rules by date. The storm's
contracts are the ones ADR 90 already carries (`CityTouristTaxes` on Regulations → Pricing and Regulations → Listings); no context and no
relationship is new.

## Context

A city announces in the autumn the tax it will charge from the first of January, and administrators enter it when it is announced. Until
now a city had one rule, from the day it was set, and a quote applied it to every night (ADR 90). A stay that spans the day a rule changes
needs each night taxed by the rule in force on it, and the rule a listing shows is the one in force today.

## Decision

- **Regulations keeps each city's rules, one per day they start on.** `CityRules` (ADR 81, ADR 90) holds a list of tourist tax rules, each
  with `from`, the first night it taxes, `YYYY-MM-DD`. Setting a rule with the same `from` as one the city has replaces that one; the others
  stay. `from` is today by the clock when it is not given, and a day before today, or one that is not a real day, is refused (the aggregate
  refuses them, `TouristTaxFromInPast` and `InvalidTouristTaxFrom`; the body's shape is the transport's, API-BODY-SHAPE). The rules are one
  row per city and day in `city_tourist_tax_rules`, written in the same transaction as the city's row and its version.
- **An administrator reads the rules.** `GetCityTouristTaxes` (`GET /admin/cities/{city}/tourist-tax`) answers them in the order of `from`,
  `[]` for a city with none; only an administrator reads them (403 to anyone else). The read side answers the rules of a city
  (`touristTaxRulesOf`) and the rule in force on a day (`touristTaxOn`, the one with the latest `from` on or before it).
- **Pricing taxes each night by the rule in force on it.** `ICityTouristTaxes` in Pricing asks `rulesOf(city)`, in its own words. The domain
  service `CityTouristTax` takes the stay's nights, each with its day and price, and the listing's own figure per guest and night (Booking
  gives it through `IStayPrices`, as it gives the nightly price). Each night is taxed by the rule with the latest `from` on or before it, with
  the arithmetic of ADR 90 for that night; a night no rule covers is taxed as the host declared it, nobody exempt. The tax line is the sum of
  the nights' taxes, still one line, `for` `external`. A quote, its booking and a change of its dates keep the tax they are given, as before.
- **Listings shows the rule in force today.** Its port `ICityTouristTaxes` asks `ruleOn(city, day)`, where the day is today by the clock the
  query handler already takes; `cityTouristTax` is `null` while no rule starts on or before today.
- **Each setting is one audit entry**, as before (ADR 90): the aggregate records `CityTouristTaxSet` with the day it starts, and the policy
  publishes `AdministratorDecided` (`city-tourist-tax-set`, the city in lower case, no note).
- **A rule set before this feature** was kept in the city's row with no day it was set on. The schema moves it once to a row that starts on the
  day the schema is migrated, and clears the old columns. The day it was really set is not recoverable from the data kept, so this is the
  earliest day that is known; it is recorded here rather than guessed at.

## Consequences

- The context map is unchanged: the two relationships that carry `CityTouristTaxes` (Regulations → Pricing, Regulations → Listings) carry the
  dated rules, and their declarations say so in `conventions/domain.yaml`.
- `IStayPrices` (Booking's port) takes the listing's tourist tax per guest and night and answers the stay's tax, instead of a null the host's
  figure stood in for. A stay with no rule at all is taxed exactly as before.
- Revisit if a rule must be kept for quotes given while Regulations is down (a cached rule would be a copy that drifts), or if a city's rules
  must be dated to the moment they were set, which would need a column for it.
