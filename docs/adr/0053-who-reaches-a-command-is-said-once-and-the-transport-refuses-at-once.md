# 53. Who reaches a command is said once, on its handler, and the transport refuses a missing caller at once

## Context

Request 1 decides two things for every request after it: a request that needs a signed-in caller and has none is refused
with `401`, and a request that changes something answers either later (`202 { operationId }`, the outcome read at
`GET /v1/operations/:id`) or at once (`2xx`, or a `4xx` when it is refused).

Until now each controller said it for itself: every route that publishes a command began with
`if (!req.auth.subjectId) return reply.code(401)…`, except the sign-up's, then published on the bus and answered `202`.
Nothing held a new route to it: a route that forgot the line answered `202` to an anonymous caller and let the operation end
in `ERROR`, which is what the architecture's grammar says and not what request 1 says. In the clean-ddd reference's J5
campaign on OpenStay, one tree stopped on exactly that at request 51, with every model; a probe with the decision below
delivered it with the smallest one (RFC 0003 of the reference, "who reaches a command").

The same campaign showed the limit of the first wording. "`acceptCommand` is the one way every controller asks for a command"
pushed a reply that a request said was answered at once behind a `202`, and with it the shape of its refusal; the next
request, which asked for that refusal by name, failed. The correction kept for the next campaign narrows it: `acceptCommand`
for a command whose outcome is read later, `awaitCommand` for one answered at once, which refuses with a `4xx` as request 1
says.

## Decision

- **A command needs a signed-in caller by default.** A command anyone may ask for says so once, on its handler:
  `static readonly anonymous = true` (`CommandHandler.anonymous`, false unless said). Here: signing up, and the three
  commands the provider's webhook applies.
- **The transport refuses a missing caller at once,** before anything is published, in the one helper every route a client
  asks for a command on calls. It finds the command's one handler in the registered modules (`Application.commandHandlerOf`,
  `Module.commandHandlerOf`) and reads the marker. The answer is `401 { message: 'Authentication required' }`, the one the
  controllers gave until now.
- **Two helpers, on the reply (`src/Bootstrap/Fastify/FastifyApplication.ts`, typed in `fastify.d.ts`):**
  - `return reply.acceptCommand(command)` for a command whose outcome is read later: published, answered
    `202 { operationId }`. Every command route of this application is one today.
  - `return reply.awaitCommand(command, { status, present, timeoutMs })` for a command a request says is answered at once:
    published, then its outcome waited for (`awaitOperation`, `src/Architecture/Application/AwaitOperation.ts`, the
    reference's awaited operation on this tree's `settled`). A success answers `status` (200 by default) with
    `present(result)`; a refusal answers a `4xx` named by the rule that refused it, `{ error: "<NAME>", message }`
    (`NotFound` 404, `NotAllowed` 403, `ConcurrencyConflict` 409, any other rule 422); a stray throw is the server's failure,
    `500`. Past the deadline (15 s by default) the operation is still the answer: `202 { operationId }`.
- **A controller never publishes a command on the bus itself.** The provider's webhook is the one route that does: it answers
  the provider's protocol, not a client's (`200` once applied, `500` so the provider sends it again), its handlers are marked
  `anonymous`, and its signature is checked before anything is published.
- **The handler still asks for its caller's id** (`requireSignedIn`), and its guard and the aggregate still decide what that
  caller may do. This decision says who reaches a command, not what the caller may do with it.
- **Queries are unchanged:** each query route refuses a missing caller itself, as before.

## Consequences

- What every route answered before is what it answers now: the same `401` with the same body, before anything is published;
  the same `202` otherwise; the sign-up and the webhook reach their commands without a caller.
- A new command route is one line, and forgetting the caller is no longer possible: a handler that does not say `anonymous`
  is refused to a caller nobody signed in.
- A command answered at once has one place that turns its outcome into `2xx` or a named `4xx`, so the shape of a refusal at
  once and of an operation's error carry the same name.
- The building blocks gain the marker, the two lookups and `awaitOperation`; the transport gains the two helpers. Specs:
  `src/Bootstrap/Fastify/FastifyApplication.spec.ts`, `src/Architecture/Application/AwaitOperation.spec.ts`,
  `src/Architecture/Application/Module.spec.ts`.

## When to revisit

- When a request asks for a command answered at once, the route uses `awaitCommand`; if its refusal must take another status
  than the rule's kind gives, the mapping is widened here, not in the controller.
- When the reference decides RFC 0003, this tree follows what it decides (the status of an anonymous query, the scenario).
