# 103. OpenStay is an OAuth 2.1 resource server, and the authorization server is external

Date: 2026-11-28. **Proposed**, for the maintainer, who decided the direction the same day: an external provider. The
brief's §10 and §13 (MCP-first), phase 2. Depends on ADR 99 (the MCP transport); ADR 104 (the delegation) and ADR 105
(the remote transport) build on it.

## Context

An assistant that acts for a person over the network must prove who it acts for and what it was allowed to do. The
MCP specification makes an MCP server an OAuth 2.1 resource server: it publishes where its authorization server is
(RFC 9728, protected resource metadata), accepts bearer tokens bound to itself as audience (RFC 8707, resource
indicators), and refuses the rest with a `401` that says where to get a token. The 2025-11-25 revision, the one the SDK
in use implements (`@modelcontextprotocol/sdk` 1.32.2), requires it; the 2026-07-28 revision tightens it: Client ID
Metadata Documents are preferred to dynamic client registration, which stays a fallback; clients must validate the
`iss` of an authorization response; scopes already granted are kept on a step-up.

OpenStay signs people in itself: an email, a password, a second factor (ADR 79), an HMAC token verified against the
account's session epoch (ADR 2), `Authorization: Bearer` on every request. Three roles exist (`ADMIN`, `USER`,
`GUEST`) and no scope. Writing an OAuth 2.1 authorization server inside Accounts — authorization code with PKCE,
consent, refresh tokens, client metadata, key rotation, revocation — is months of security work that is not
OpenStay's business, and the protocol around it moves every few months.

## Decision

- **OpenStay is the resource server; the authorization server is a provider OpenStay does not write.** The provider
  is chosen by the maintainer among those that serve OAuth 2.1 with PKCE, RFC 8414 metadata, RFC 8707 resource
  indicators, Client ID Metadata Documents (with dynamic client registration as the fallback the specification
  keeps), per-client consent on OpenStay's scopes, revocation, and JWT access tokens verifiable by JWKS. The choice is
  recorded in an addendum to this record with the provider's name and the date; nothing below depends on which.
- **OpenStay publishes its protected resource metadata** at `/.well-known/oauth-protected-resource` (and the
  MCP-path variant the specification names): the resource identifier of its MCP endpoint, the authorization server,
  the scopes it understands (ADR 104), `bearer_methods_supported: [header]`. A `401` the resource server answers
  carries `WWW-Authenticate: Bearer resource_metadata="…"`, so that a client that holds no token knows where to go.
- **A token is accepted when, and only when:** its signature verifies against the provider's keys; its issuer is the
  provider; its audience is OpenStay's MCP resource (RFC 8707: a token minted for another resource is refused, whoever
  signed it); it has not expired; its subject maps to an OpenStay account (below). Introspection is not used; the
  token is a JWT and the keys are fetched and cached as the provider publishes them.
- **The subject is linked to an account once, in Accounts.** The provider knows people by its own subject; OpenStay by
  its accounts. An `AccountLink { accountId, issuer, subject, linkedAt }` is made the first time a token's subject is
  seen, when the token's `email` claim is marked verified by the provider and equals an account's email; a subject
  with no such account, or an email the provider does not vouch for, is refused (`UnknownSubject`, 401), and the
  person is told to sign up or verify their email on OpenStay first. Once linked, the link holds whatever the email
  becomes on either side; it is Accounts' fact, listed and removable by the person like a session.
- **Two kinds of token, one caller.** The web interface keeps OpenStay's own tokens (ADR 2, ADR 79): nothing there
  moves. The MCP remote transport (ADR 105) and, later, the public API accept the provider's tokens. Both end in the
  same `request.auth { subjectId, role }` the contexts already read: the handler still asks who is calling and the
  aggregate still decides. What a provider's token adds — the client it was issued to and the scopes it carries —
  stays at the transport, where ADR 104 uses it; `ExecutionContext` gains nothing (ARCH-EXECUTION-CONTEXT).
- **The verification lives behind a port of Accounts**, `IDelegatedTokens.verify(token) → { subject, issuer, email,
  emailVerified, clientId, scopes, expiresAt, jti } | null`, answered by an adapter over the provider's JWKS (with
  `jose`, already among the adapters' libraries). The transport knows the port; no context knows the provider.
- **Secrets and keys.** The provider's client credentials, if any, are configuration of the composition root, never
  in the tree; OpenStay holds no signing key for these tokens. A token never appears in a log (the audit of ADR 99
  logs the caller and the client, not the bearer).

## Consequences

- Phase 2 costs an adapter, a port, one aggregate in Accounts (`AccountLink`) with its link-on-first-use rule, the
  metadata route, and the configuration; not an authorization server.
- A person signs in to the provider once per client and consents to scopes there; OpenStay sees the result and keeps
  the delegation's own facts (ADR 104). Revocation happens on both sides, and OpenStay's side wins.
- The provider is a dependency in the booking journey from an assistant: its outage refuses every remote MCP call
  that needs a caller, and public reads go on. The refusal is a `401`, never a `5xx` (CLAUDE.md, "A refusal").
- A token for another audience, or from another issuer, is refused outright: the audience binding is what keeps a
  token stolen from another service from reaching OpenStay.

## When to revisit

- When the web interface itself moves to the provider (OpenStay as a relying party for its own screens): then
  ADR 2's tokens retire, the account link becomes the account's identity, and this record is superseded.
- When the provider cannot issue JWTs bound to the audience, or the specification stops accepting JWKS verification:
  introspection comes in behind the same port.
- When a second resource (the public API) is served: one resource identifier per surface, each in its metadata,
  tokens asked for the one they are used on.

## Sources

The authorization framework of the specification, revision 2025-11-25 (the SDK's) and revision 2026-07-28, read on
28 November 2026: [the 2026-07-28 release](https://blog.modelcontextprotocol.io/posts/2026-07-28/), [its changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog.md),
[what the Agentic AI Foundation says it clarifies](https://aaif.io/blog/authorization-in-mcp-2026-07-28-clarifying-trust-relationships-for-agentic-systems),
and two vendors' readings ([Descope](https://www.descope.com/blog/post/july-2026-mcp-revision), [WorkOS](https://workos.com/blog/mcp-2026-spec-agent-authentication)).
The wording to hold the code to is the specification's own page, to be re-read when the adapter is written.
