# 171. Assistants' calls are counted anonymously, for the administrators

Date: 2026-12-17. **Accepted**, by the maintainer, with ADR 170: to know where the assistant fails, not by guessing but from what
it does.

## Context

The assistant fails in ways no test shows. It calls a widget's data twin and the person sees prose. It tries an operation without
its approval. It sends an input of the wrong shape, or names a tool that does not exist. A rule keeps refusing what it asks. The
MCP server logs each call with its caller and outcome, but the logs of a pod are not kept, and they name the caller. A guide fixed
on a hunch can fix the wrong thing.

## Decision

- **Each call is counted, never recorded.** The MCP server adds one to the row of its day, the client (the assistant's client id,
  or `direct`), the tool, the outcome (`ok`, `refused`, `invalid-input`, `approval-required`, `unknown-tool`,
  `insufficient-scope`, `authentication-required`, `pending`) and the rule that refused. Nothing says who called, with what, or what
  was answered.
- **The count is the transport's**, in its own schema (ADR 159). It is written on the database's own connection, so a call never
  joins another's transaction. A count that fails is logged and the call goes on.
- **A composed tool counts once** (ADR 170). The tools it uses are its own work, not the assistant's choice.
- **An administrator reads it** with `get_assistant_journal`, a tool of the transport like the guide (ADR 169). It answers the sum
  over the last 1 to 90 days: each tool's calls and refusals by rule, the calls an assistant got wrong, each widget beside its data
  twin, and the calls by client. A caller missing is refused 401; anyone but an administrator, as Accounts decides it (ADR 155), is
  refused `NotAllowed` 403. A server that keeps no journal (the STDIO entry) refuses it `NotFound`.

## Consequences

- What the guide and the instructions say next is decided from counts. Examples: a twin called more than its widget, an approval
  the assistant forgets, a refusal that keeps coming back.
- The journal holds no personal data: there is nothing in it to export, erase or protect beyond the counts themselves.
