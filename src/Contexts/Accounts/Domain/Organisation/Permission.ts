import { IResult, Result } from '@Architecture/Domain';

import { InvalidPermission } from './OrganisationExceptions';

/**
 * What a member of an organisation may do on its listings. A manager does what the host of a listing may do on it; a viewer
 * reads what a manager reads and changes nothing. The owner is no member: it has every permission and is not given one.
 */
export const PERMISSIONS = ['manager', 'viewer'] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** The permission a member is given, from the word the caller sent: `manager` or `viewer`, and no other. */
export function permissionOf(raw: unknown): IResult<Permission> {
  return typeof raw === 'string' && (PERMISSIONS as readonly string[]).includes(raw)
    ? Result.ok(raw as Permission)
    : Result.fail(new InvalidPermission(raw));
}
