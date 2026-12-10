# 99. The MCP server is a transport, built from the same modules as HTTP

Date: 2026-11-27. **Implemented**; proposed for the maintainer; the first decision of the MCP-first brief (its §3, §13), taken before any code.
The analysis it rests on is the brief's first mission (audit, gaps, feasibility), delivered the same day.

## Context

OpenStay must let a traveller or a host do the whole of their journey from an AI assistant, through the Model Context
Protocol, without the graphical interface. The brief asks that the MCP be a first-class channel, that no architecture
parallel to the existing one be introduced, that the domain know nothing of MCP, HTTP or agents, and that one business
operation run the same from REST, from MCP or from a screen.

The application already answers every operation over HTTP from one shape: a context's wiring is a `Module` that lists
its commands, its queries and its handlers as data (ARCH-MODULES-DATA); a command's route publishes it and answers
`202 { operationId }`, its outcome read in the Tracker; a caller who is not signed in is refused at the transport
before anything is published (`401`); the error of a refused operation is the name of the rule that refused it
(ADR 53). `awaitOperation()` (the building blocks' `AwaitOperation.ts`, clean-ddd's ADR 36) lets a route wait for a
command's outcome in one exchange; the sign-in route uses it. The contract says the wait lives in the transport and
nowhere else (ARCH-COMPAT-ROUTE).

## Decision

- **The MCP server is a second inbound adapter beside Fastify, in `src/Bootstrap/Mcp/`**, built by the same
  composition root (`createApplication.ts`) from the same modules, the same bus, the same unit of work and the same
  clock. It is not a bounded context, declares no context in the binding, and imports no context's Domain: it reaches
  a context the way a route does, through its `Module`.
- **A tool is an operation of the inventory and nothing else.** A query tool runs the query handler the Module lists
  and answers its read model. A command tool publishes the command on the bus with an `ExecutionContext` built as
  Fastify builds one (the caller, a trace, a unit of work) and **waits for the outcome with `awaitOperation()`**: the
  result on success, the name of the rule on a refusal, the `operationId` in both cases so that a client that
  disconnects can read the outcome later (`get_operation`). No tool decides anything a handler does not.
- **The caller is refused at the transport**, as every `202` route refuses one: a tool whose operation needs a signed-in
  account answers the contract's `401` (as a structured error) when the MCP session carries no caller, before anything
  is published; a signed-in caller the rule refuses is the operation's `403` or its named refusal, decided by the
  handler and the aggregate as today.
- **The SDK is an adapter's library.** `@modelcontextprotocol/sdk` joins `libraries` in `conventions/typescript.yaml`
  so that only an adapter may import it; the linter refuses it anywhere else. The transport is written against the
  revision of the specification current when the first tool ships, named in `src/Bootstrap/Mcp/README.md` with its
  date, and the catalogue of tools carries a version of its own.
- **STDIO first, Streamable HTTP second.** The first phase serves a local client over STDIO, anonymous, read-only plus
  the quote (the brief's phase 1). The remote transport, authentication and the private operations come with ADR 100
  and the delegation decision (phase 2), and nothing of phase 1 is built in a way that prevents them: the context is
  built by one function the two transports share.
- **Resources and prompts are views and orchestration, written by hand.** A resource renders a read model the inventory
  already has (a listing, its calendar, the platform's fees); a prompt sequences tools and carries no rule the system
  needs to stay consistent (the brief's §7).

## Consequences

- One business logic, three channels: a feature added as a command and a query is reachable from MCP by declaring its
  exposure (ADR 101), with no handler changed and no logic repeated.
- Every tool call is an operation: traced by its `traceId`, recorded by the Tracker, refused by the same rules under the
  same names; a parity test (the same call over REST and over MCP) is possible because both go through the same
  Module.
- The transport is a place of its own to hold what is the channel's: the structured errors, the catalogue's version,
  the audit of calls, pagination, cancellation; none of it enters a context.
- A cost: two transports to keep serving the same operations. ADR 101 is what keeps the second one from being written
  by hand.

## When to revisit

- When the MCP specification changes the shape of a tool's result or of its errors: the transport follows, the
  contexts do not move.
- When a third channel (a public SDK, a message bus) appears: the function that builds the context from a caller and
  the exposure data (ADR 101) are what it reuses; if it needs anything else, this decision was too narrow.
- When a tool needs an outcome no operation of the inventory gives: that is a missing query or command, added as a
  feature, never a tool that computes on its own.
