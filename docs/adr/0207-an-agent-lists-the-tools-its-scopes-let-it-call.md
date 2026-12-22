# 207. An agent lists the tools its scopes let it call

Date: 2026-12-22. **Accepted**, by the maintainer, who read arm C of the booking benchmark and asked for it: « Vas y ». Amends
ADR 113 (the catalogue is data, the same at every start) for an agent's session.

## Context

The MCP server lists its whole catalogue to every session: 279 tools, about 200 000 characters of names, descriptions and
input schemas. A client reads them again with each call of its model. The booking benchmark measured it
(the reference, `docs/evaluations/agent-journeys/baseline-2026-12-22`): each call of the model reread 77 k tokens, most of
them the catalogue, though a traveller's agent never calls a host's or a moderator's tools.

Arm C (`docs/evaluations/agent-journeys/arm-c-scoped-2026-12-22`) cut the list, in the harness's proxy, to
the tools the traveller's token could call: 188 of 279. On 24 trials nothing was lost (24/24 verified, no violation, the same
MCP calls and turns as the reference), and each call of the model reread 54 k tokens instead of 77 k (−30 %).

## Decision

- **An agent's session lists the tools its token's scopes let it call.** A tool anyone may call is listed. A tool held to
  scopes is listed when the token holds every one of them. `request_approval`, which serves another operation
  (`scopes_of`, ADR 116), is listed when the token may run one of the operations that run on an approval: a token that holds
  `booking:write` may ask the approval of `BookStay`.
- **The composed tools are held the same way**, by the scopes their security schemes name. The guide and the journal are
  always listed.
- **A session that is not an agent's lists the whole catalogue**: anonymous, the first-party session, stdio. The published
  catalogue (`plugins/akoste/tools.json`, ADR 113) is that one and does not change.
- **Nothing is refused that was answered before.** A call to a tool the session does not list is answered as today: refused
  `InsufficientScope` by the scope it lacks, with the challenge a client may open to step up (ADR 113). A client that steps up
  gets a new token and a new session, and lists what that token allows.

## Consequences

- A traveller's assistant reads about a third less on each call, in every conversation; a host's or an administrator's keeps
  the tools of their scopes.
- The catalogue an agent sees depends on what the person lent it. A client that wants a tool it does not see is told nothing
  by the list; the guide and the refusal's step-up remain the way to it.
- The rule reads the same data the call is held to (the fragment's `security`), so the list and the refusal cannot disagree.

## When to revisit

When scopes come to be granted per tool rather than per part, or when a client caches one catalogue across tokens.
