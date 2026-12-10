# 101. An operation's exposure on a channel is declared as data, and what is derived is never redeclared

Date: 2026-11-27. **Implemented**; proposed for the maintainer; the brief's §8 (generating the MCP tools from the use cases'
contracts), decided before any code. Depends on ADR 99. Candidate to become a decision of clean-ddd itself once two
channels have used it (the brief's phase 5).

## Context

The brief asks whether a tool's definition can be generated from a use case's contract, and that the exposure stay
explicit: no operation is a tool by default. Four things the generation needs already exist as data in this tree:

- the **Module** of each context lists its commands and queries with their handlers;
- the **route schemas** (`*.routes.schema.ts`, 43 files) are JSON Schemas of each operation's body and answers, which
  are, word for word, a tool's input and output schemas;
- the **inventory** (`yarn architecture inventory`, clean-ddd 3.2.0) says, for each operation, who may call it
  (`anyone` or `a signed-in account`), its route, its aggregate and the events it records;
- the **name of the rule** that refuses an operation is its error, so the catalogue of structured errors is the list of
  the context's refusals.

What does not exist, and cannot be derived from the code, is the channel's own knowledge: the public name of a tool,
its functional description, whether it is read-only, its risk level, whether it needs an approval (ADR 100), the
scopes it requires, the channels it is offered on. Declaring it beside the code, in a file a check holds, is the shape
clean-ddd gives to everything a language cannot say (the domain map, the published language, the API as data).

## Decision

- **An exposure is a fragment under `exposure/`, one per operation, keyed by the operation's name in the
  inventory**, in the shape clean-ddd's ADR 45 gives the API as data, with the channel's block:

  ```yaml
  operation: QuoteStay
  context: Booking
  mcp:
    name: calculate_total_price
    description: Quote a stay for a listing and dates; the quote is valid thirty minutes.
    read_only: false
    risk: L2
    approval: none            # none | required (ADR 100)
  security:
    caller: signed-in         # anyone | signed-in
    scopes: [booking:write]   # empty for an operation anyone may call
  execution:
    idempotent: false         # true only where the command takes an idempotencyKey
  ```

  It lives beside `api/` and not under it, because `api/` is the composed HTTP API whose check (clean-ddd 3.2.0,
  ADR 45) reads only `<n>-<name>.yaml` fragments of its own format and refuses any other name; the two merge the day
  that format carries a block per channel.

- **Explicit and voluntary.** An operation without an `mcp` block is not a tool. Nothing is exposed by default, and
  the transport builds its catalogue from the fragments alone.
- **What is derived is not redeclared, and what is declared is held to what is derived.** The check refuses: an `mcp`
  block on an operation the inventory does not list; `read_only: true` on a command; a `risk` of L0 or L1 on a command
  (a command changes the state); empty `scopes` on an operation whose actor is `a signed-in account`; `approval:
  none` on an operation the brief's table puts at L3 or L4; `idempotent: true` on a command with no `idempotencyKey`.
  The input and output schemas are the route's, never copied into the fragment.
- **The transport builds the tools at start, with no logic per tool**: for each fragment, a tool named and described
  by it, whose input schema and output schema are the route's, imported from the route's schema file, run as ADR 99
  says. What the transport keeps per operation is a table entry, as HTTP keeps a route: the module that answers it,
  the schemas, and the mapping of the tool's input to the handler's input, which is the controller's mapping (the
  query string is text; the reader's language is a field). A change to a route's schema changes the tool; a change
  to the fragment changes the catalogue; both are reviewed where they live. The answer is projected through the
  route's response schema, so that a tool answers the shape REST answers (API-ONE-SURFACE).
- **The domain knows nothing of it.** `api/` is read by the transport at start and imported by no context.
- **The catalogue is versioned**: the set of fragments at a commit is the catalogue's version, answered to the client,
  and a tool removed or renamed is a breaking change of the catalogue announced as the published language announces
  one (a new version, the old served for a time), never a rename in place.

## Consequences

- A feature is reachable from MCP by one fragment, reviewed as data; the tool count stays equal to the number of
  decisions someone took to expose an operation, which is the brief's intent.
- The risk level, the approval and the scopes live in one place per operation and are checked against what the code
  says, so a tool that would let an agent book without an approval is a check failure, not a review finding.
- The descriptions the agent reads are prose in a fragment: their quality decides how the tools are used, and they are
  the one thing here that no check can hold. A fresh-agent evaluation of the catalogue is the test (the brief's §15).
- A cost: `api/` becomes a second place to open when an operation changes its body or its answer; the check that
  refuses a fragment naming an unknown operation is what keeps it from drifting.

## When to revisit

- Once two channels read the fragments (REST's routes generated from them as well as MCP's tools): the decision is then
  clean-ddd's, as a successor of its ADR 45, and this record points there.
- When a channel needs a field no other channel has (a tool's annotations, a resource's URI template): it goes in that
  channel's block, never in the shared part.
- If the check cannot hold a constraint the brief adds (a confirmation policy that depends on an amount): the
  constraint moves to the handler, where the aggregate decides, and the fragment says only that an approval may be
  required.
