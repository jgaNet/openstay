import { IResult, Result } from '@Architecture/Domain';

import { UnknownOrganisationPermission } from '@Contexts/Accounts/Domain/Organisation/OrganisationExceptions';

/**
 * What a member of an organisation may do on its listings: a manager does what the listing's host may, a viewer reads what a
 * manager reads and changes nothing (ADR 28). A plain value, so the other contexts that read it hold the same two words.
 */
export const OrganisationPermission = {
  MANAGER: 'manager',
  VIEWER: 'viewer',
} as const;

export type OrganisationPermission = (typeof OrganisationPermission)[keyof typeof OrganisationPermission];

/** The permission a role names: a refusal for any other word, since the body's shape is the route's and its value the domain's. */
export function parseOrganisationPermission(role: string): IResult<OrganisationPermission> {
  const permission = Object.values(OrganisationPermission).find(each => each === role);
  return permission === undefined ? Result.fail(new UnknownOrganisationPermission({ role })) : Result.ok(permission);
}
