# The Auth0 tenant, as code

Port Ouvert is an OAuth 2.1 resource server and Auth0 is its authorization server ([ADR 103](../../docs/adr/0103-openstay-is-an-oauth-resource-server-and-the-authorization-server-is-external.md), addendum of 28 November 2026). This directory holds what the tenant must be, so that a test tenant and the production tenant are the same thing, made by one script and re-made by running it again.

- `configure-tenant.mjs` brings a tenant to the configuration the addendum describes; idempotent, deletes nothing.
- `post-login-add-email-claims.js` is the Action it deploys: the email and its verification, as namespaced claims, in a token minted for Port Ouvert's MCP resource and no other.

## Once, in the Dashboard

The script needs credentials it cannot make for itself: an application of type **Machine to Machine**, authorized on the **Auth0 Management API** with the scopes listed in `MANAGEMENT_SCOPES` at the top of the script (settings, resource servers, client grants, actions, triggers, connections, clients). Nothing else is made by hand.

## Run

```bash
AUTH0_DOMAIN=<tenant>.eu.auth0.com \
AUTH0_MGMT_CLIENT_ID=… AUTH0_MGMT_CLIENT_SECRET=… \
MCP_RESOURCE=https://api.openstay.example/mcp \
node deployments/auth0/configure-tenant.mjs --dry-run
```

Without `--dry-run` the calls are made. `AUTH0_MGMT_TOKEN` can stand in for the client credentials. `AUTH0_DOMAIN` is the tenant's own domain, not a custom domain: the Management API answers only on the former.

Options:

- `--promote-connections=Username-Password-Authentication,google-oauth2`: makes the named connections domain-level, which a third-party client (every CIMD or DCR client) needs to sign a person in.
- `--grants-app`: makes the machine-to-machine application Port Ouvert deletes a person's grant with ([ADR 104](../../docs/adr/0104-an-agent-acts-under-a-delegation-the-person-grants-reads-and-revokes.md), the best-effort call), authorized for `read:grants` and `delete:grants` and nothing else; its secret is read once in the Dashboard and given to Port Ouvert's composition root as `AUTH0_MGMT_CLIENT_ID` / `AUTH0_MGMT_CLIENT_SECRET` (the same names the script reads; the server wants the grants application's credentials there, not the configuring application's).

## What it sets, and why

| Step | What | Why |
| --- | --- | --- |
| tenant | `resource_parameter_profile: compatibility` | the `resource` an MCP client sends (RFC 8707) becomes the token's audience; without it a stock client is answered an opaque token |
| tenant | `authorization_response_iss_parameter_supported` | the `iss` parameter the 2026-07-28 revision has clients check |
| tenant | `client_id_metadata_document_supported`, and the dynamic variant where the tenant is entitled | clients register by their metadata document; by hand until the tenant is entitled |
| tenant | `flags.enable_dynamic_client_registration`, `dynamic_client_registration_security_mode: strict` | the fallback the specification keeps for clients that cannot use a metadata document |
| API | identifier = the MCP resource's URI, `RS256`, `token_dialect: rfc9068_profile`, `enforce_policies: false`, consent never skipped, refresh allowed, one hour | an RFC 9068 token the adapter verifies by JWKS; the scopes are the person's consent, not a role assigned in Auth0, so RBAC stays off and every account may hold every scope — the aggregate decides what the person may do |
| grant | a default grant for third-party clients on the ten scopes | a CIMD or DCR client may ask the person for them; the person consents on each |
| Action | `openstay-mcp-email-claims`, bound after the existing post-login bindings | `AccountLink` is made on an email the provider marks verified; Auth0 puts no email in an access token by itself |

The scopes are those of ADR 104 and ADR 110, in `SCOPES`; the exposure fragments name the same words.

## What the script does not do

- It does not create Port Ouvert's web application in Auth0: the web keeps its own tokens (ADR 2, ADR 79).
- It does not register agents: they register themselves. To register one by hand while the tenant is not entitled to dynamic CIMD registration: Applications → Create Application → Native, then paste the client's metadata document URL as its Client ID Metadata Document.
- It does not publish the resource metadata: that is Port Ouvert's route ([ADR 105](../../docs/adr/0105-the-mcp-server-is-also-served-over-streamable-http-stateless-beside-the-api.md)); the script prints the document to compare with.

## Auth0's MCP server, for the Dashboard's part

The repository's `.mcp.json` declares Auth0's own MCP server ([`@auth0/auth0-mcp-server`](https://github.com/auth0/auth0-mcp-server), beta), so that a Claude Code session opened in this directory can read and change the tenant in words: list the applications and APIs, read an application's settings, create or update a resource server, an application, an application grant, an action, read the logs of a sign-in that failed. It signs in once per machine, through the browser, and keeps its token in the machine's keychain:

```bash
npx @auth0/auth0-mcp-server init --client claude-code    # choose "Project" and this directory; pick the scopes
```

It does not replace the script. Its tools cover no tenant setting (the resource parameter profile, CIMD, DCR, the `iss` parameter), no connection (the domain-level promotion), no trigger binding; the script does those, and remains the configuration as code. A change made through the MCP server that should last is written into the script afterwards, so that a tenant made from scratch gets it too.

## A directory's client (ChatGPT, Codex)

A plugin directory's client (ADR 113, ADR 114) reads the tenant as any MCP client does, and wants three things more,
read from its documentation on 30 November 2026:

- **OpenID with the resource.** It asks for `openid` and `email` beside Port Ouvert's scopes when the tenant advertises
  them (`scopes_supported` of `/.well-known/openid-configuration`; Auth0 does), and reads the person's `email` and
  `email_verified` at the tenant's `/userinfo` with the access token, to hold a corporate identity to its workspace.
  Auth0 answers `/userinfo` for a token that carries its audience, which it adds when `openid` is asked for; whether it
  still does when the audience comes from the `resource` parameter is the first thing to check below. If it does not,
  Port Ouvert serves the same shape itself from the claims the Action puts in the token, and `mcp.json` names it as
  `oidcUserinfoEndpoint`: that is a slice of its own, decided once the check says so.
- **The client's identity.** It identifies itself by its metadata document, `https://chatgpt.com/oauth/client.json`
  (CIMD): the tenant fetches it, reads the redirect URI and the token endpoint methods the client can use (`none`, or
  `private_key_jwt` with the client's published keys), and nothing is allowlisted by hand. While the tenant is not
  entitled to dynamic CIMD registration, register that URL as an application (Native, the metadata document URL as its
  Client ID Metadata Document), as for any CIMD client; DCR is the fallback the client takes otherwise.
- **The `iss` parameter** in every authorization response, which the tenant setting of step 1 turns on: the client then
  uses one stable redirect URI, published in its document, for every connection.

The scopes the link asks for are the package's (`defaultScopes` in `plugins/openstay/mcp.json`: the five `:read`, ADR 116);
a `:write` is asked when a tool first refuses for want of it, by re-authorizing with the scope added,
and the tenant's consent lists only the new one when it honours the `id_token_hint` the client sends (Auth0 does).
Each `:write` the person grants joins the delegation Port Ouvert keeps (ADR 104).

## What to check on a test tenant, once

The addendum lists what Auth0's documentation does not state: the exact `aud` of a token asked with `resource`, whether `jti` is present in the dialect, the consent screen's wording for a CIMD client. Sign a test client in with the MCP Inspector, read the token, and write what you see as the adapter's spec file.

For a directory's client, with ChatGPT itself (**Plugins → Add custom MCP server**, OAuth, then the plugin's review cases):

- a token asked with `resource` and `openid email`: does `aud` carry the tenant's `/userinfo` beside the resource, and
  does `/userinfo` answer `email` and `email_verified: true`? If not, Port Ouvert's own user-info route is the next slice;
- the consent screen at the link: the five scopes of `defaultScopes`, in the words `SCOPES` gives them;
- the step-up: a tool refused `InsufficientScope` for `booking:write` opens a re-authorization that asks for that scope
  alone, and the delegation Port Ouvert shows (`GET /v1/accounts/me/agents`) then lists it;
- which token endpoint method the tenant accepted from the client's document (`private_key_jwt` or `none`), to record
  here.
