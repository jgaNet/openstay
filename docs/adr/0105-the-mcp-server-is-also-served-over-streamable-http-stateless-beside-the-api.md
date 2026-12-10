# 105. The MCP server is also served over Streamable HTTP, stateless, beside the API

Date: 2026-11-28. **Implemented**; proposed for the maintainer. Extended by ADR 113: a refusal for want of a caller or a scope also carries, in its `_meta`, the challenge a directory's client signs in on. The brief's §13 (transport) and §12 (workflows resumed after a
disconnection). Depends on ADR 99 (the transport), ADR 103 (the tokens) and ADR 104 (the delegation).

## Context

Phase 1 serves the MCP tools over STDIO to one local client, anonymous (ADR 99). A person's assistant lives
elsewhere: on their phone, in a hosted agent, in a desktop application that speaks to remote servers. The
specification's remote transport is Streamable HTTP: one endpoint that takes JSON-RPC over `POST`, may answer with
JSON or with a server-sent event stream, and may be opened with `GET` for server-initiated messages. It defines a
session (an id the server hands out and the client repeats) and, since the 2026-07-28 revision, makes the stateless
form the core: a server that keeps no session serves each request on its own.

OpenStay already has a server: Fastify, one composition root, one application; the SDK's transport class speaks to
Node's raw request and response (`StreamableHTTPServerTransport.handleRequest(req, res, body)`), and the SDK's
helpers for authentication are Express middleware, which the API does not use. The question is where the remote
endpoint lives and what it keeps.

## Decision

- **One endpoint, `/mcp`, on the application's own Fastify server**, outside the API prefix (it is not a REST
  resource) and beside it (same process, same composition root, same modules, same clock, same database). The route
  hijacks the reply and hands Fastify's raw request and response to the SDK's transport, so the SDK owns the wire
  (JSON or event stream, the protocol version header, the session header) and OpenStay owns nothing of it.
- **Stateless.** No session is kept: each request builds a transport and the MCP server over the application with the
  caller the request's token names (ADR 103), serves it, and lets both go. What a journey needs across requests
  is in the domain already — the quote, the hold, the operation a client follows by its id, the approval of ADR 100 —
  so a client that disconnects between two calls resumes by asking again; nothing is lost with a process. The cost
  is what statefulness buys: no server-initiated notification, no resumable event stream; neither is needed for the
  tools of phases 1 to 3. `GET /mcp` answers `405`, as the specification allows a server that opens no stream.
- **Authentication at the HTTP layer, as ADR 103 says.** A request with no `Authorization` header is anonymous:
  public tools (L0) answer, the others refuse with the structured `AuthenticationRequired` that carries the resource
  metadata URL, so that a client learns where to get a token from the first refusal. A request with a token that
  does not verify — bad signature, wrong issuer, wrong audience, expired, unknown subject, revoked delegation — is a
  `401` at the HTTP layer with `WWW-Authenticate: Bearer resource_metadata="…"` (and `error="invalid_token"`),
  before any JSON-RPC is read: a bad token is never served as anonymous. A valid token with a missing scope is the
  tool's `403` of ADR 104.
- **What the endpoint checks before the SDK sees a request:** the `Origin` header against the allowed origins the
  composition root already knows (`WEB_ORIGINS`), to refuse a browser page that is not OpenStay's (DNS rebinding);
  the body's size; the content type. CORS answers the same origins, with the headers the specification names
  (`Mcp-Session-Id`, `MCP-Protocol-Version`) exposed.
- **STDIO stays**, for local development and for a client on the same machine, anonymous, unchanged; the two
  transports share the function that builds the server over the application, and the catalogue is the same one.
- **Observability.** Every call carries a trace id, as HTTP requests do (`x-trace-id` honoured when the client sends
  one, generated otherwise), the audit line of ADR 99 with the client id of ADR 104, and the metrics the brief asks
  per tool: count, latency, error rate, refusals by name. The endpoint is the one place they are measured.
- **Version.** The SDK's protocol version (2025-11-25 in 1.32.2) is what is served; the negotiation is the SDK's. The
  2026-07-28 revision is adopted by upgrading the SDK, and this record gains the date; nothing in OpenStay's code
  names a revision except the transport's README.

## Consequences

- One route file under `src/Bootstrap/Mcp/`, one function shared with the STDIO entry, the authenticator of ADR 103
  and the delegation check of ADR 104 run before the SDK; no context changes.
- Scaling is the API's: any instance serves any request, since nothing is kept per session; the database is the
  state, as for HTTP.
- A limit to state plainly: an assistant cannot be told by OpenStay that something happened (a host accepted a
  request) while it is idle; it asks. When that matters, a stateful mode with resumable streams is a second mode of
  the same endpoint, not a second server.
- The SDK's Express helpers for authentication are not used; the checks above are small and tested on their own,
  against the specification's wording for the `401` and `403` headers.

## When to revisit

- When a tool needs to push (a long operation reported as it goes, an elicitation the server initiates): the stateful
  mode comes in, with a session store the composition root provides.
- When the SDK's 2026-07-28 support lands: the transport is upgraded, the record dated, the `GET` behaviour re-read.
- When the public API is served to agents too (phase 5): the same authenticator and the same delegation serve it;
  only the wire differs.
