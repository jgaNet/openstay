# 196. The journey tools are offered behind a switch until the benchmark decides

> Superseded by [ADR 210](0210-journeys-is-not-built-the-benchmark-measured-no-saving.md): the benchmark measured no saving, and Journeys is not built.

Date: 2026-12-21. **Accepted**, by the maintainer, with ADR 195: « Oui, pars sur tes propositions ».

## Context

ADR 195 adds tools to a catalogue of 268, which already costs a client about 47 000 tokens of descriptions and input schemas before a
word is said. The baseline benchmark measured about 72 000 tokens read for each of the model's calls. Whether the journey helps an
assistant finish a booking more often, with fewer calls and fewer tokens, is a hypothesis, not a result.

Akoste has no feature flag: what an operation exposes is declared as data, one fragment per operation (ADR 101), and an outside system
is turned on by its configuration (`WEATHER_FORECAST_URL`, ADR 188).

## Decision

- **One switch, `JOURNEYS`, read by the composition root.**
  - Off, the default: the Journeys module is not registered, its routes answer 404 and its tools are not listed. Nothing else changes.
  - On: the module, its routes and its tools are there.
  - The switch decides only whether the context is offered; no rule reads it.
- **Every existing tool and route answers as it does today, either way.** Nothing is removed, renamed or reshaped: the journey's tools
  are added beside the others, and every approval stays where it is.
- **The benchmark runs before the context is built, and again after** (`docs/evaluations/agent-journeys/`).
  - Arm A is today's catalogue, measured on 21 December 2026.
  - Arm B is the same catalogue with the journey.
  - Both arms use the same model, fixtures, permissions, simulated person and grader. The switch is the only difference between them.
- **Turning the switch on in production is the maintainer's decision**, on the benchmark's figures: no critical violation, a success
  rate no worse than arm A's, and the savings it measured.

## Consequences

- A rollback is turning the switch off. The journeys already kept stay in their tables, unread, and nothing they referenced is touched.
- Arm B runs where arm A ran. It needs a model the account can call, the test server with its fixtures and its fake payment provider,
  and a budget; the pilot of arm A cost 10.06 $ for 24 runs.
