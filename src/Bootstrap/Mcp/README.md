# The MCP transport (ADR 99, phase 1)

A second inbound adapter beside Fastify, built by the same composition root from the same modules: one tool per
fragment under [`exposure/`](../../../exposure) (ADR 101) whose operation [`operations.ts`](operations.ts) knows,
resources over the same operations, and a prompt that sequences tools and decides nothing.

```bash
DATABASE_URL=postgresql://… yarn start:mcp     # the server over STDIO, anonymous; logs on standard error
```

A Claude Desktop or Claude Code client runs the command above as the server; the catalogue it reads is the list of
fragments, in their file order, the same at every start.

- **A tool is an operation.** A query runs the handler the Module lists; a command is published on the bus and
  waited for (`awaitOperation()`), and the tool answers the result read as the caller reads it (the quote itself).
  The answer is projected through the route's response schema, so a tool answers the shape REST answers.
- **A refusal is structured**: `{ error, message, status }`, `error` the name of the rule that refused (the same name
  the operation's record carries), `status` the HTTP status the same refusal has over REST. `InvalidInput` (400) for a
  shape the input schema refuses, `AuthenticationRequired` (401) for a signed-in operation called by an anonymous
  session, before anything is published; `UnknownTool` (404); `OperationPending` with the `operationId` when a
  command has not ended within the deadline.
- **The session's caller** comes from outside (`session.auth`): nobody over STDIO in phase 1; over the remote transport
  (ADR 105), the account a token of the authorization server names (ADR 103). The tools do not change.
- **An agent's session** (`session.agent`: the client's id, the token's scopes, the client's name when it gave one) is held
  to the delegation (ADR 104): a call to a tool whose fragment names a scope the token lacks is refused by name,
  `InsufficientScope` (403) with the `scope` wanted, before anything is published; every other call is noted on the
  account's delegation through Accounts' `UseAgentAccess` command, run as the caller — the first call grants it, and one
  the account revoked is refused by name, `AccessRevoked` (401), on every call, without a cache. The audit line names the
  client beside the caller.
- **Logs**: every call is logged with its trace, tool, caller, client, outcome and duration; never its arguments, never a
  token. Standard output is the protocol's, so the STDIO entry logs on standard error (`StderrLogger`).

Specification and SDK: `@modelcontextprotocol/sdk` 1.32.2, whose latest protocol version is `2025-11-25`; the
2026-07-28 revision is not in the SDK yet (checked on 27 November 2026). Tests: [`exposure.spec.ts`](exposure.spec.ts)
holds the fragments to the table, the scopes to the levels and to the list OpenStay publishes; [`mcp.e2e.spec.ts`](mcp.e2e.spec.ts)
holds each tool to its REST answer (parity), its schema, the contract's refusals and the delegation, through the SDK's client
over an in-memory transport.
