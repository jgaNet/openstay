/**
 * Port Ouvert's post-login Action (ADR 103, addendum): Auth0 does not put the email in an access token, and Port Ouvert
 * links a subject to an account once, on an email the provider marks verified. So, for a token minted for Port Ouvert's
 * MCP resource and no other, the email and its verification are added as namespaced claims, which the adapter behind
 * `IDelegatedTokens` maps to the port's `email` and `emailVerified`.
 *
 * Deployed by `configure-tenant.mjs`, which passes the two values below as the Action's secrets:
 *   MCP_RESOURCE       the identifier of the API that is Port Ouvert's MCP resource
 *   CLAIMS_NAMESPACE   the prefix of the claims, `https://openstay.app/` unless configured otherwise
 */

/**
 * @param {Event} event
 * @param {PostLoginAPI} api
 */
exports.onExecutePostLogin = async (event, api) => {
  const resource = event.secrets.MCP_RESOURCE;
  const namespace = event.secrets.CLAIMS_NAMESPACE || 'https://openstay.app/';
  if (!resource || event.resource_server?.identifier !== resource) return;
  api.accessToken.setCustomClaim(`${namespace}email`, event.user.email ?? null);
  api.accessToken.setCustomClaim(`${namespace}email_verified`, event.user.email_verified === true);
};
