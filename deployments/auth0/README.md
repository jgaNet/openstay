# The Auth0 tenant, as code

OpenStay is an OAuth 2.1 resource server and Auth0 is its authorization server ([ADR 103](../../docs/adr/0103-openstay-is-an-oauth-resource-server-and-the-authorization-server-is-external.md), addendum of 28 November 2026). This directory holds what the tenant must be, so that a test tenant and the production tenant are the same thing, made by one script and re-made by running it again.

- `configure-tenant.mjs` brings a tenant to the configuration the addendum describes; idempotent, deletes nothing.
- `post-login-add-email-claims.js` is the Action it deploys: the email and its verification, as namespaced claims, in a token minted for OpenStay's MCP resource and no other.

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
- `--grants-app`: makes the machine-to-machine application OpenStay deletes a person's grant with ([ADR 104](../../docs/adr/0104-an-agent-acts-under-a-delegation-the-person-grants-reads-and-revokes.md), the best-effort call), authorized for `read:grants` and `delete:grants` and nothing else; its secret is read once in the Dashboard and given to OpenStay's composition root.

## What it sets, and why

| Step | What | Why |
| --- | --- | --- |
| tenant | `resource_parameter_profile: compatibility` | the `resource` an MCP client sends (RFC 8707) becomes the token's audience; without it a stock client is answered an opaque token |
| tenant | `authorization_response_iss_parameter_supported` | the `iss` parameter the 2026-07-28 revision has clients check |
| tenant | `client_id_metadata_document_supported`, and the dynamic variant where the tenant is entitled | clients register by their metadata document; by hand until the tenant is entitled |
| tenant | `flags.enable_dynamic_client_registration`, `dynamic_client_registration_security_mode: strict` | the fallback the specification keeps for clients that cannot use a metadata document |
| API | identifier = the MCP resource's URI, `RS256`, `token_dialect: rfc9068_profile`, `enforce_policies: false`, consent never skipped, refresh allowed, one hour | an RFC 9068 token the adapter verifies by JWKS; the scopes are the person's consent, not a role assigned in Auth0, so RBAC stays off and every account may hold every scope — the aggregate decides what the person may do |
| grant | a default grant for third-party clients on the nine scopes | a CIMD or DCR client may ask the person for them; the person consents on each |
| Action | `openstay-mcp-email-claims`, bound after the existing post-login bindings | `AccountLink` is made on an email the provider marks verified; Auth0 puts no email in an access token by itself |

The scopes are those of ADR 104, in `SCOPES`; the exposure fragments name the same words.

## What the script does not do

- It does not create OpenStay's web application in Auth0: the web keeps its own tokens (ADR 2, ADR 79).
- It does not register agents: they register themselves. To register one by hand while the tenant is not entitled to dynamic CIMD registration: Applications → Create Application → Native, then paste the client's metadata document URL as its Client ID Metadata Document.
- It does not publish the resource metadata: that is OpenStay's route ([ADR 105](../../docs/adr/0105-the-mcp-server-is-also-served-over-streamable-http-stateless-beside-the-api.md)); the script prints the document to compare with.

## What to check on a test tenant, once

The addendum lists what Auth0's documentation does not state: the exact `aud` of a token asked with `resource`, whether `jti` is present in the dialect, the consent screen's wording for a CIMD client. Sign a test client in with the MCP Inspector, read the token, and write what you see as the adapter's spec file.
