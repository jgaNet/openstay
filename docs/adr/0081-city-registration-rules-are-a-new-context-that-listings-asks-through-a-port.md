# 81. City registration rules are a new context, Regulations, that Listings asks through a port it owns

## Context

Request 79 (`conventions/storms/registration-numbers.yaml`) lets an administrator say which cities require the registration number the
town hall gave a short-term let, and the format that number must match. A listing there is published only with a number that matches.
The storm, decided with the product's owner before the run, placed the rule in a new context, Regulations, since a city's rule is
neither a listing's fact nor an account's: it is the city's, and it changes with the city's law. It declared three links: Listings asks
Regulations whether a city requires a number (`CityRegistrations`), Accounts answers Regulations who an administrator is
(`Administrators`), and Regulations says each rule set to the audit log (`AdministratorDecided`, feature 67, ADR 70).

## Decision

- **Regulations owns the `CityRules` aggregate, one per city.** A city's rule is whether a listing there requires a number and the
  pattern the number must match, `null` when none. `CityRules.create` sets the rule of a city with none; `replace` sets it again, and
  each setting records `CityRegistrationSet`. A rule that requires a number and names no pattern is refused with
  `RegistrationPatternRequired`; a pattern that is not a regular expression, or is empty, is refused with `InvalidRegistrationPattern`.
  A city's name is kept in lower case, as search names it (`CityName`).
- **The pattern is one shared vocabulary, in the shared kernel.** `RegistrationPattern` (SharedKernel) builds the pattern from its text
  through `create()`, which returns a Result, and matches a whole number against `^(?:pattern)$`, case-sensitive. Regulations keeps the
  text; Listings reads it and checks a number with the same class, because a listing's domain may not import Regulations, and two readings
  of the pattern would drift.
- **Setting a rule is an administrator's command, refused at once.** `SetCityRegistration` is asked by a signed-in account and its guard
  asks Accounts, through the port `IAdministrators` Regulations owns, whether the caller is an administrator: anyone else is refused with
  `NotAllowed` and the transport answers `403` at once (ADR 53). The answer is `200 { required, pattern }`; a refused pattern is `422` named
  by its rule. The route's body is checked for its shape only (API-BODY-SHAPE).
- **Reading a rule is open to anyone.** `GetCityRegistration` answers `{ required: false, pattern: null }` for a city with no rule. The
  read side is `ICityRuleQueries.registrationOf`, the port Listings' adapter reads.
- **Listings reads the rule through its port `CityRegistrations`,** owned by Listings and answered by an adapter in Listings' Infrastructure
  over Regulations' read model (`CityRegistrationRule`), as Accounts' `ListingsOfOrganisations` does. The composition root gives it the
  query port. The rule is checked when a listing is published, and only then: a listing published before a rule, or before its city or
  number changed, stays published (the Listings context's decision).
- **Each setting is one audit entry.** `CityRegistrationSet` is published by the domain; its policy publishes `AdministratorDecided` with
  the action `city-registration-set`, the city in lower case as the subject and no note, in the outbox with the rule (ADR 70).
- **The composition root wires Regulations before Listings,** because Listings' adapter takes Regulations' read model. Regulations asks
  Accounts over its own adapter, `AccountsAdministrators`, from Accounts' read model (ADR 41).
- **A rule set with `required: false` keeps the pattern it was given** (or none). It is not forced to `null`: the rule as the administrator
  set it is what a later read shows.

## Consequences

- A city's rule is read at the moment a listing is published; changing it does not move any listing that is already published.
- The pattern is checked once in the domain, and a second reading of it in another context is a copy the check refuses.
- Two administrators setting the same city at once: the second writer's insert or update changes no row, and the command re-decides on the
  first writer's rule, as a rule is decided on fresh state (ADR 66, CONC-OPTIMISTIC).
