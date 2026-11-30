import { ExecutionContext } from '@Architecture/Application';

import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';

/**
 * Whether the caller reads an establishment, or one of its room types: a published one is read by anyone, a draft by the owner, a
 * manager or a viewer of its organisation only, as Accounts says it now (ADR 27).
 */
export async function readable(
  status: string,
  organisationId: string,
  context: ExecutionContext,
  actors: IEstablishmentActors,
): Promise<boolean> {
  if (status === 'published') return true;
  const callerId = context.auth.subjectId;
  return Boolean(callerId) && (await actors.permissionIn(callerId as string, organisationId)) !== null;
}
