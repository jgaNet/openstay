# 103. OpenStay is an OAuth 2.1 resource server, and the authorization server is external

Date: 2026-11-28. **Superseded** by ADR 137 in its choice of an external authorization server; proposed for the maintainer, who decided the direction the same day: an external provider. The
brief's §10 and §13 (MCP-first), phase 2. Depends on ADR 99 (the MCP transport); ADR 104 (the delegation) and ADR 105
(the remote transport) build on it. The choice of an external provider is superseded by ADR 137, which makes
OpenStay its own authorization server; what this record says of the resource server stands.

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
  recorded in an addendum to this record with the provider's name and the date; nothing below depends on which
  (the addendum of 28 November 2026: Auth0).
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

## Addendum, 28 November 2026: the provider is Auth0

The maintainer chose Auth0 the day the record was proposed. Read against the criteria above, from Auth0's own
documentation of "Auth for MCP" (generally available since 6 May 2026) and its Management API:

- **Resource server.** The MCP endpoint is registered in the tenant as an API whose identifier is the resource's
  URI, the one OpenStay publishes in its protected resource metadata (an absolute URI; Auth0 recommends that form).
  Signing `RS256`; token dialect `rfc9068_profile`, RBAC off: a scope is the person's consent, not a role assigned
  in Auth0, every account may hold every scope and the aggregate decides what the person may do (with RBAC on, a
  person with no assigned permission would be answered a token with no scope); the scopes of ADR 104 declared on the
  API; one default grant for third-party clients on those scopes, so that a client registered by a person may ask
  for them and gets none the person did not consent to. The tenant is made by `deployments/auth0/configure-tenant.mjs`,
  idempotent, which is the configuration as code; the Action below is beside it.
- **Audience (RFC 8707).** Auth0 reads the `resource` an MCP client sends only when the tenant's "Resource Parameter
  Compatibility Profile" is on (Settings → Advanced); off, it reads its own `audience` parameter alone, and a stock
  MCP client is answered an opaque token the adapter cannot verify. The profile is on. When a client sends both,
  `audience` wins; the adapter checks `aud` against the resource's URI whichever parameter the client used.
- **Client registration.** The tenant turns on "Client ID Metadata Document Registration" and "Include Issuer in
  Authorization Responses" (the `iss` parameter the 2026-07-28 revision requires clients to check), and "Dynamic
  Client Registration" as the fallback the specification keeps; "CIMD with Dynamic Registration" is taken when the
  tenant is entitled to it, and until then a client's metadata document is registered by hand in the tenant. A client
  registered either way is third-party in Auth0's terms, native or regular web, public with PKCE (a confidential one
  needs `private_key_jwt`, an Enterprise feature), and third-party means Auth0 always asks the person's consent on
  the scopes: the per-client consent the criteria ask for, by construction.
- **The token the adapter verifies.** Issuer `https://<tenant domain>/`, keys at the tenant's
  `/.well-known/jwks.json`, both configuration (`AUTH0_DOMAIN`; the resource's URI as `MCP_RESOURCE`). The `sub` is
  Auth0's user id (`auth0|…`, `google-oauth2|…`), which is what `AccountLink` stores with the issuer; the client's id
  is `azp` (and `client_id` in the RFC 9068 dialect); the scopes are the `scope` claim. Auth0 does not put the email
  in an access token: a post-login Action adds `https://openstay.app/email` and `https://openstay.app/email_verified`
  as namespaced claims from the user's profile, and the adapter maps them to the port's `email` and `emailVerified`.
  The Action is part of the tenant's configuration kept beside the composition root's, in the repository, as code.
- **Revocation.** A person's consent to a client is a grant Auth0 keeps (`GET /api/v2/grants?user_id=`, `DELETE
  /api/v2/grants/{id}`, scope `delete:grants`, from a machine-to-machine application whose credentials are the
  composition root's). ADR 104's best-effort call is that delete. Auth0 states that revoking a grant revokes the
  tokens issued under it; it does not state whether an access token already issued is refused before it expires. So
  OpenStay's own `AgentAccess` decides, on every call, as ADR 104 says, and the delete at Auth0 is a courtesy.
- **Not used.** Auth0's MCP server SDKs (`auth0-ai-js`'s `ai-mcp`, `ai-fastmcp`): the adapter is a JWKS verification
  with `jose` behind the port of this record, forty lines, and no framework beside Fastify (ADR 105). Token Vault,
  Auth0's store of tokens for third-party APIs, is for the day OpenStay calls another API for the person; not now.
- **What the docs did not say and the adapter's tests will establish on the tenant:** the exact `aud` value when a
  client sends `resource` (the API identifier is expected), whether `jti` is present in the dialect chosen, and the
  consent screen's wording for CIMD clients. Each is a line in the adapter's spec file, run against a test tenant.
  Established on the development tenant the same day, once the script had run: `aud` is the API's identifier, a
  string, not an array; `jti` and `client_id` are present (`typ: at+jwt`); the issuer carries the trailing slash;
  the tenant advertises CIMD, a registration endpoint and the `iss` parameter in its metadata. The consent screen
  remains to be read with a real client.

Sources, read on 28 November 2026: [Auth for MCP, generally available](https://auth0.com/blog/auth0-auth-for-mcp-servers-generally-available/),
[registering an MCP client](https://auth0.com/ai/docs/mcp/guides/registering-your-mcp-client-application),
[the resource parameter compatibility profile](https://auth0.com/ai/docs/mcp/guides/resource-param-compatibility-profile),
[authorization for your MCP server](https://auth0.com/ai/docs/mcp/get-started/authorization-for-your-mcp-server),
[dynamic client registration](https://auth0.com/ai/docs/mcp/guides/registering-your-mcp-client-application/dynamic-client-registration),
[registering applications with CIMD](https://auth0.com/docs/get-started/auth0-overview/create-applications/register-applications-with-cimd),
[user consent and third-party applications](https://auth0.com/docs/get-started/applications/confidential-and-public-applications/user-consent-and-third-party-applications),
[the grants of the Management API](https://auth0.com/docs/api/management/v2/grants/delete-grants-by-id),
[revoking refresh tokens](https://auth0.com/docs/secure/tokens/refresh-tokens/revoke-refresh-tokens).

## Sources

The authorization framework of the specification, revision 2025-11-25 (the SDK's) and revision 2026-07-28, read on
28 November 2026: [the 2026-07-28 release](https://blog.modelcontextprotocol.io/posts/2026-07-28/), [its changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog.md),
[what the Agentic AI Foundation says it clarifies](https://aaif.io/blog/authorization-in-mcp-2026-07-28-clarifying-trust-relationships-for-agentic-systems),
and two vendors' readings ([Descope](https://www.descope.com/blog/post/july-2026-mcp-revision), [WorkOS](https://workos.com/blog/mcp-2026-spec-agent-authentication)).
The wording to hold the code to is the specification's own page, to be re-read when the adapter is written.
