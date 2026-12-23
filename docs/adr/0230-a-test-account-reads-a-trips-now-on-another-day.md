# 230. A test account reads a trip's « now » on another day

Date: 2026-12-23. **Accepted**, by the maintainer, who chose test accounts for the MCP trip audit's PR 25 (« Comptes testeurs »).

## Context

The audit tried a trip's every phase from ChatGPT: the week before, the day before, arrival, a stage change, the last night,
departure, the day after. `get_trip_now` reads Akoste's one clock, and `CLOCK_OFFSET_DAYS` moves it for the whole server: a tester
could not see a trip's phases without waiting for its days or moving everyone's now.

## Decision

- **`asOf` on `GetTripNow`** (`GET /trips/{id}/now?asOf=`, `get_trip_now`, and `what_to_do_now`, which passes it on and picks the
  trip under way on that day): a day (`YYYY-MM-DD`, read at noon UTC) or a time (`YYYY-MM-DDTHH:MM`, UTC, answered as the local
  time). It is a parameter of the one read: Akoste's clock, its commands, sweeps and other reads are not moved (DOMAIN-ONE-CLOCK).
- **For test accounts only** (ADR 212). Trips asks through a port of its own, `ITripTesters`, answered by an adapter over Accounts'
  read model, which keeps the mark. Anyone else asking is refused `AsOfForTestersOnly` (403); a day that is none, `InvalidAsOf`
  (400).
- **The weather is missing, never simulated.** With `asOf` the forecast is not read: `weather` is null and `weatherMissing` is
  `SimulatedDay`. A forecast made up for a day would be taken for one.

## Consequences

- A tester sees every phase of a trip at once, deterministically, the eight of them held by `GetTripNowAsOf.spec`.
- A member who is not a test account sees no difference, and is told by name why another day is refused.
- Storm: [`a-trip-now-on-another-day`](../../conventions/storms/a-trip-now-on-another-day.yaml).
