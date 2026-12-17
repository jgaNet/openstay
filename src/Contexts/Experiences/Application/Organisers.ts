import { ExecutionContext } from '@Architecture/Application';
import { Id } from '@Architecture/Domain';

import { IExperienceOrganisers } from '@Contexts/Experiences/Application/Ports/IExperienceOrganisers';
import { ExperienceActor } from '@Contexts/Experiences/Domain/Experience/Organiser';

/**
 * Who acts as `by` on an experience of `organisationId`: the account, and what Accounts says it is to that organisation now (ADR 27);
 * for an experience of no organisation, nothing is asked.
 */
export async function actorIn(
  organisationId: string | null,
  by: Id,
  organisers: IExperienceOrganisers,
): Promise<ExperienceActor> {
  if (organisationId === null) return { id: by, permission: null };
  return { id: by, permission: await organisers.permissionIn(by.value, organisationId) };
}

/** The caller of a query as an actor on an experience of `organisationId`, or null when nobody signed in. */
export async function callerIn(
  organisationId: string | null,
  context: ExecutionContext,
  organisers: IExperienceOrganisers,
): Promise<ExperienceActor | null> {
  const subjectId = context.auth.subjectId;
  return subjectId ? actorIn(organisationId, new Id(subjectId), organisers) : null;
}
