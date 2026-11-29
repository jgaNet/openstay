# The exposure of an operation on a channel (ADR 101)

One fragment per operation the application exposes on the MCP channel, keyed by the operation's name in the
inventory. A fragment says what the code cannot: the tool's public name and description, whether it only reads,
its risk level, whether it needs an approval (ADR 100), the caller and the scopes it requires, whether it is
idempotent. What the code says — the handler, the input and output schemas of the route, the context — is never
written here: the transport (`src/Bootstrap/Mcp`) reads it from the same modules and schemas HTTP serves, and its
check (`exposure.spec.ts`) refuses a fragment that contradicts it.

An operation without a fragment is not a tool. A fragment names an operation the transport's table does not know,
says `read_only: true` of a command, puts a command at L0 or L1, or an L3/L4 operation without an approval: refused. So
is a scope OpenStay does not publish, a personal read (L1) with a scope that is not a `:read`, or a write (L2 and above)
with no `:write` scope (ADR 104): the scopes a fragment names are what an agent's token is held to at the transport. An
`approval: required` on an operation whose command takes no approval is refused too (ADR 100): the transport then refuses a
call without `approvalId` before anything is published, and the handler uses the approval once.

These fragments live here and not under `api/` because `api/` is the composed HTTP API of clean-ddd's ADR 45, whose
check reads only `<n>-<name>.yaml` fragments of its own format; the two merge the day that format carries a block
per channel.
