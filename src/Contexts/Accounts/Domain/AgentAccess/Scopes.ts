/**
 * The scopes a person may delegate to an agent (ADR 104): Port Ouvert's, few, one `:read` and one `:write` per part of the
 * journey, and the administrators' pair, `moderation:read` and `moderation:write` (ADR 117), which only an administrator's
 * delegation does anything with. The resource publishes the list in its metadata, the authorization server declares the same one
 * (deployments/auth0/configure-tenant.mjs, with what each means to the person), and an exposure fragment names the ones
 * its tool needs. A token may carry other words in its `scope` claim (`openid`, `profile`): they are not delegations and
 * a delegation keeps none of them.
 */
export const DELEGATION_SCOPES = [
  'accommodation:read',
  'accommodation:write',
  'booking:read',
  'booking:write',
  'payment:read',
  'payment:write',
  'message:read',
  'message:write',
  'profile:read',
  'profile:write',
  'moderation:read',
  'moderation:write',
] as const;

export type DelegationScope = (typeof DELEGATION_SCOPES)[number];

export const isDelegationScope = (scope: string): scope is DelegationScope =>
  (DELEGATION_SCOPES as readonly string[]).includes(scope);

/** The delegation scopes among the words given, each once, in the list's order; anything else is dropped. */
export function delegationScopesOf(words: readonly string[]): DelegationScope[] {
  return DELEGATION_SCOPES.filter(scope => words.includes(scope));
}
