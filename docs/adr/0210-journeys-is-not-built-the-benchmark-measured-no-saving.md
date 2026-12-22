# 210. Journeys is not built: the benchmark measured no saving

Date: 2026-12-22. **Accepted**, by the maintainer, on the figures of the booking benchmark. Supersedes ADR 195 and ADR 196.

## Context

ADR 195 declared a Journeys context to keep a person's booking goal across conversations, and ADR 196 kept it behind a switch until
the benchmark decided (`docs/evaluations/agent-journeys/`). The benchmark ran:

- **Arm A, the reference** (8 scenarios × 5, `claude-sonnet-5-5`): 40/40 verified, no violation. On B08, a booking picked up days
  later in a new conversation, the agent found its quote again with `get_my_quotes` and `show_my_todo`: 17 MCP calls, 21 turns.
- **Arm C, the catalogue cut to the token's scopes** (8 × 3): 24/24, the same calls and turns, 31 % fewer input tokens. It became
  ADR 207.
- **Arm B, Journeys on arm C's catalogue** (B01 and B08 × 3), its second slice written on `claude/journeys-aggregate-1797935200`: 6/6,
  no violation, but more on both scenarios. B08 took 19 calls and 24 turns, and 26 % more input tokens than arm C. B01 took
  37 % more. Keeping the journey (start it, choose the listing, note each quote) costs more than reading it back saves. The agent
  used it only once a sentence leading the instructions asked it to.

ADR 196 set the bar: a success rate no worse than arm A's, and the savings it measured. Arm B met the first and not the second.

## Decision

- **Journeys is not built.** The context, its subdomain (Guidance), its four planned relationships (Booking, Listings, Accounts and
  Payments → Journeys) and its storm `book-accommodation-journey` are removed from the domain map, the binding and the tree. ADR 195
  and ADR 196 are superseded.
- **The work stays on its branches**, for whoever revisits it: `claude/journeys-aggregate-1797935200` holds both slices (the
  aggregate, the ports, `nextSteps` and the seven tools behind `JOURNEYS`).
- **A booking picked up in a new conversation is read back from what Akoste already keeps**: the quotes, the holds, the favourites,
  the bookings and `show_my_todo`.

## Consequences

- No switch `JOURNEYS`, no context and no tables of journeys exist on main.
- What made the agent cheaper was a smaller catalogue (ADR 207) and instructions it reads whole (ADR 208), not a new context.

## When to revisit

When a client that keeps no memory between conversations is measured, with a scenario where the person's constraints change across
several conversations; or when reading back what Akoste keeps costs more than keeping a journey would.
