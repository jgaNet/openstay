import { isRecord, Problem } from '../listings/listing-description';

export const MAX_NAME_LENGTH = 100;

/**
 * The roles a collaborator of an organisation may have. A `manager` may do on its listings everything their host may do;
 * a `viewer` may read what a manager reads, and change nothing.
 */
export const MEMBER_ROLES = ['manager', 'viewer'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** A collaborator of an organisation: an account its owner added, with its role. The owner is no member. */
export interface OrganisationMember {
  readonly accountId: string;
  readonly email: string;
  readonly role: MemberRole;
}

/** An organisation a host runs its listings through. Its owner is the host who created it. */
export interface Organisation {
  readonly id: string;
  readonly name: string;
  readonly ownerId: string;
  /** The listings moved into the organisation, the most recently created first. */
  readonly listingIds: readonly string[];
  /** The collaborators the owner added, the first added first. */
  readonly members: readonly OrganisationMember[];
}

/**
 * Reads an organisation's name from a request body. A name that is not a string is a 400; a name that is blank, or longer
 * than `MAX_NAME_LENGTH` characters, is a 422. The name is stored without the spaces around it.
 */
export function describeOrganisationName(body: unknown): string | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { name } = body;
  if (typeof name !== 'string') {
    return { status: 400, error: 'name must be a string' };
  }
  const trimmed = name.trim();
  if (trimmed.length === 0 || [...trimmed].length > MAX_NAME_LENGTH) {
    return { status: 422, error: `the name must have 1 to ${MAX_NAME_LENGTH} characters, and not only spaces` };
  }
  return trimmed;
}

function isMemberRole(value: string): value is MemberRole {
  return (MEMBER_ROLES as readonly string[]).includes(value);
}

/**
 * Reads the member an owner adds from a request body: the `email` of an account and the `role` it has. A body that is not
 * an object, or an email or role that is not a string, is a 400. A blank email, or a role that is not one of
 * `MEMBER_ROLES`, is a 422. The email is stored without the spaces around it.
 */
export function describeMemberRequest(body: unknown): { email: string; role: MemberRole } | Problem {
  if (!isRecord(body)) {
    return { status: 400, error: 'the body must be a JSON object' };
  }
  const { email, role } = body;
  if (typeof email !== 'string') {
    return { status: 400, error: 'email must be a string' };
  }
  if (typeof role !== 'string') {
    return { status: 400, error: 'role must be a string' };
  }
  const trimmed = email.trim();
  if (trimmed.length === 0) {
    return { status: 422, error: 'email must be the email of an account' };
  }
  if (!isMemberRole(role)) {
    return { status: 422, error: `role must be one of: ${MEMBER_ROLES.join(', ')}` };
  }
  return { email: trimmed, role };
}
