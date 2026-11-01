import { IResult, Result } from '@Architecture/Domain';

import { UnknownPermission } from '@Contexts/Accounts/Domain/Organisation/OrganisationExceptions';

/**
 * What a member may do on the organisation's listings: a manager acts on them as their host does, a viewer reads them and
 * changes nothing. It is a fact of the organisation, not a role of the account (docs/adr/0025-collaborators-and-permissions.md).
 */
export type OrganisationPermission = 'manager' | 'viewer';

const PERMISSIONS: readonly OrganisationPermission[] = ['manager', 'viewer'];

/** The permission a request names, when it names one of the two; any other word is refused. */
export function permissionFrom(value: string): IResult<OrganisationPermission> {
  const permission = PERMISSIONS.find(candidate => candidate === value);
  return permission ? Result.ok(permission) : Result.fail(new UnknownPermission({ value }));
}
