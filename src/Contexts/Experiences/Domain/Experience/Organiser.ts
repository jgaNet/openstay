import { Id } from '@Architecture/Domain';

/** What an account is to an organisation, as Accounts answers it: its owner, a manager, a viewer, or nothing (`null`). */
export type Permission = 'owner' | 'manager' | 'viewer';

/**
 * Who acts on an experience: the account, and, when the experience is an organisation's, what the account is to that organisation,
 * read when the command or the query runs (ADR 27); `null` for an experience of no organisation, or for an account that is none of
 * them.
 */
export interface ExperienceActor {
  readonly id: Id;
  readonly permission: Permission | null;
}

/** Who an experience is organised by: the account that drafted it, and the organisation it drafted it for, or none. */
export interface ExperienceOrganiser {
  readonly accountId: string;
  readonly organisationId: string | null;
}

/**
 * Whether the actor changes the experience (the experience-catalog storm): for an experience of an organisation, its owner or one of
 * its managers; for one of no organisation, the account that drafted it.
 */
export function mayChange(organiser: ExperienceOrganiser, actor: ExperienceActor): boolean {
  if (organiser.organisationId === null) return actor.id.value === organiser.accountId;
  return actor.permission === 'owner' || actor.permission === 'manager';
}

/**
 * Whether the actor reads the experience while it is a draft: its organiser side — for an experience of an organisation, its owner, a
 * manager or a viewer; for one of no organisation, the account that drafted it.
 */
export function mayRead(organiser: ExperienceOrganiser, actor: ExperienceActor): boolean {
  if (organiser.organisationId === null) return actor.id.value === organiser.accountId;
  return actor.permission !== null;
}
