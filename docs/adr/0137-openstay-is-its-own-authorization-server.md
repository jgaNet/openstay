# 137. OpenStay is its own authorization server, and an assistant is signed in with the account's password and second factor

Date: 2026-12-09. **Implemented**; proposed for the maintainer, who asked for it the same day. Supersedes ADR 103's choice of an
external provider (its addendum of 28 November 2026, Auth0); what ADR 103 says of the resource server stands. Amends
ADR 104: the consent is given on OpenStay, and a delegation is made when it is given. Depends on ADR 79 (the second
factor) and ADR 105 (the remote transport).

## Context

ADR 103 made OpenStay a resource server and left the authorization server to a provider, Auth0. A person who connects
an assistant signs in at Auth0, and OpenStay links Auth0's subject to an account by a verified email (`AccountLink`).
For the person, that is two identities for one account:

- **Two passwords, or one that leaks out of OpenStay.** Auth0's database connection keeps its own passwords. The tenant
  was set to call OpenStay's `POST /accounts/login` from a Custom Database login script, so that the person keeps one
  password; that call sends no second factor.
- **The second factor is lost on the way.** Since ADR 79, an account with two-factor sign-in on answers `401
  { twoFactorRequired: true }` to a sign-in without a code. Auth0's login script has no way to ask for a code, takes
  the 401 as a wrong password, and the person can no longer connect an assistant at all (reported on 9 December 2026).
  The fixes that stay with Auth0 each cost something: Auth0's own passwords (two passwords again), or Auth0's own
  one-time password beside OpenStay's (two authenticator entries, and a second factor that holds only while an Action
  stays bound). A login script that lets a password alone through is a way around the second factor and is not an
  option.
- **Two places decide.** The consent is Auth0's grant, the delegation OpenStay's `AgentAccess` (ADR 104), and a
  revocation calls Auth0 best effort. The person sees one; the other may disagree.

ADR 103 refused to write an authorization server because writing OAuth 2.1 by hand — authorization code with PKCE,
consent, refresh tokens, client metadata, key rotation, revocation — is months of security work. That still holds, and
it is not what this record decides: the protocol is taken from a certified library, and OpenStay writes what is its
own — who the person is, what they consent to, what an assistant may still do.

`oidc-provider` (panva, MIT, 9.16.1 on 9 December 2026, OpenID certified, its only dependencies Koa, `jose` and
`debug`) serves the authorization code flow with PKCE, RFC 8414 metadata, RFC 8707 resource indicators with JWT access
tokens, dynamic client registration (RFC 7591), refresh token rotation, revocation (RFC 7009), and Client ID Metadata
Documents as an experimental feature (draft-03, enabled by acknowledging the draft's version).

## Decision

- **OpenStay is the authorization server of its own resource.** The issuer is the API's origin
  (`https://api.openstay.exostic.com` in production); the protected resource metadata (ADR 103) names it in
  `authorization_servers`; the authorization server metadata is served at `/.well-known/oauth-authorization-server`
  (and at the OpenID Connect path the library serves). The protocol is `oidc-provider`'s, mounted under `/oauth` at the
  composition root; no context knows it. OpenStay issues access tokens for its MCP resource and no other.
- **The person signs in on OpenStay, with the account's own proofs.** The authorization request ends in an interaction
  served by the API, on the issuer's origin (the cookies of the authorization are the issuer's, which the static site,
  on another origin, cannot hold): an email and a password, then the second factor when the account has it on — the
  `SignIn` command as it is (ADR 79), nothing added and nothing skipped; a refusal answers `SignInRefused` or asks for
  the code exactly as the site does. The pages look like the site's sign-in (its tokens, its card, its fields, held to
  `site/home.css` by a test). The code is asked on a page of its own, alone: the email and the password the first step
  gave are held for the interaction in the process's memory, five minutes at most, never stored nor sent back in a page,
  and given to `SignIn` with the code; a process restarted in between asks for the password again. No session is
  remembered between two authorizations: connecting an assistant is rare, and each one asks for the password and the
  code.
- **The consent is OpenStay's, and it is the delegation.** After the sign-in, the page names the client (from its
  metadata document or its registration) and the scopes it asks (ADR 104's), and the person accepts or refuses. An
  acceptance makes or widens the `AgentAccess` of that (account, client) pair before the code is issued; a refusal
  answers `access_denied` to the client. A revocation on OpenStay (ADR 104) also revokes the grant in the
  authorization server's own store, so that no refresh token of that pair is honoured afterwards; nothing is called
  outside OpenStay.
- **Clients hold no secret and register by their metadata document.** Client ID Metadata Documents are on (the
  specification's preferred way since the 2026-07-28 revision); the document is fetched with the library's own guards,
  which hold what ADR 108's fetcher holds: an https address with a path, a connection to a special-use address
  (private, loopback, link-local) dropped once resolved, no redirect followed, a deadline of 2.5 seconds, a size limit. Dynamic client registration stays on as the
  fallback the specification keeps. A client authenticates at the token endpoint with nothing (`none`, a public client)
  or with an assertion signed by a key it publishes at its `jwks_uri` (`private_key_jwt`, RFC 7523), which ChatGPT's
  metadata document declares; a method that needs a secret OpenStay would hold (`client_secret_*`) is refused, at
  registration and in a document. Every client uses PKCE with `S256`; a redirect URI is matched exactly; no client
  secret is issued; the authorization response carries `iss` (RFC 9207), which the
  2026-07-28 revision has clients check, held by a test.
- **The tokens.** The access token is a JWT (RFC 9068) for the MCP resource as audience (RFC 8707), valid one hour,
  its subject the account's id, its scopes the ones the person consented to, and the account's session epoch (ADR 2):
  a token issued before the password was changed or every session ended is refused as the web's tokens are. A refresh
  token is rotated at each use and lapses after thirty days unused; a suspended or closed account gets no new token.
  Tokens are signed by an asymmetric key published at the issuer's JWKS; the private keys are configuration of the
  composition root (a secret of the deployment, never in the tree or the database), and a rotation publishes the new
  key beside the old one until the old one's last token has expired. The access token is a bearer token: the resource
  reads `Authorization: Bearer` only, so the library's DPoP is off, and a client that sends a proof still gets a bearer
  token. Each refusal of the protocol (`invalid_client`, `invalid_grant`, …) is logged with its reason and the client,
  never with a code, a token or an assertion, since the client itself is told only the error's name.
- **The verification stays behind `IDelegatedTokens`.** A second adapter verifies OpenStay's own tokens against its
  own keys and answers the same `DelegatedClaims`, the subject being the account's id; the transport and the contexts
  do not change. Since the subject is the account, no `AccountLink` is made for OpenStay's tokens.
- **The storage.** What the protocol keeps — authorization codes, refresh tokens, grants, registered clients,
  interaction state — is the library's, kept by an adapter in Postgres tables of its own, beside Accounts. None of it
  is an aggregate: they are the protocol's records, with the library's expiries. The facts of the domain stay where
  they are: the account, its sign-in and its second factor, the delegation and its revocation.
- **Abuse.** The interaction's sign-in of an email is refused after repeated failures for a while (five in fifteen
  minutes), with the same answer as a wrong password; a wrong second factor counts as a failure. It is counted by email,
  not by address: behind the platform's proxy every person reaches the server from the same few addresses, and counting
  those would refuse everyone after a stranger's mistakes. The forms carry a CSRF token bound to the interaction. The audit of a call
  names the client (ADR 104) as before.
- **Auth0 is retired in two steps.** During the transition both issuers are accepted (`IDelegatedTokens` asks each
  adapter in turn, by the token's issuer), and the resource metadata names OpenStay. A client connected through Auth0
  keeps working until its tokens lapse, then signs in again on OpenStay. Once the assistants have been validated on
  OpenStay's issuer, the Auth0 adapter, `Auth0ProviderGrants`, `deployments/auth0` and the `AccountLink` of Auth0's
  subjects are removed, and the tenant is deleted.

## Consequences

- The person has one identity: the account, its password and its second factor, on every surface, and one place that
  decides what an assistant may do. The connection failure of 9 December 2026 cannot happen on OpenStay's issuer.
- OpenStay owns the security of an authorization server: its keys and their rotation, the sign-in's protection against
  guessing, the library's updates (followed as a security dependency), and the specification's next revisions. The
  protocol itself is the library's, which is why a certified one is used.
- Client ID Metadata Documents are a draft in the library (draft-03); a later draft may change the feature's options.
  The draft's version is pinned in the configuration, and the suites prove a client registered by its document.
- The authorization endpoints are a protocol surface, as the protected resource metadata already is: their answers
  are OAuth's (a redirect with `error`, an RFC 6749 JSON error), not the contract's operations, and the HTTP grammar
  of the architecture does not apply to them (ADR 103 placed the metadata the same way). What decides — the sign-in,
  the delegation — goes through the contexts' commands.
- No outside provider is in the path of an assistant's call any more: an outage of OpenStay is the only one.
- Until the first step is deployed, the Auth0 tenant keeps the person's connection working only if its login script
  stops calling `POST /accounts/login` with a password alone, or if Auth0's own second factor is required; that is a
  change to the tenant, not to the code.

## Plan

1. **The authorization server beside Auth0.** `oidc-provider` mounted under `/oauth`, its Postgres adapter, the
   interaction pages (sign-in with the second factor, consent), the consent made an `AgentAccess`, the second
   `IDelegatedTokens` adapter, the keys from configuration; the resource metadata still names Auth0. End-to-end suites
   with a scripted public client: discovery, registration by a metadata document and by DCR, authorization with PKCE
   and `iss`, an account with and without the second factor, a refusal, the token's audience, refresh and its
   rotation, revocation from OpenStay, a token after a password change.
2. **The switch.** The resource metadata names OpenStay; the connection is validated in ChatGPT, Claude and Codex
   (connect, consent, call a tool that needs the account, refresh after an hour, revoke from the account page).
3. **The retirement.** Once no Auth0 token can still be valid, the Auth0 adapter and everything under
   `deployments/auth0` are removed, with the `AccountLink`s they made.

## When to revisit

- When the web interface itself signs in through the authorization server (OpenStay as a relying party of its own
  issuer): then ADR 2's tokens retire and the session epoch moves to the authorization server's sessions.
- When `oidc-provider` stops being maintained or certified, or the specification asks for something it does not serve:
  another certified library behind the same mount, or a provider again under ADR 103's criteria.
- When Client ID Metadata Documents leave draft status: the feature's acknowledgement is removed and the suites read
  the final version.
