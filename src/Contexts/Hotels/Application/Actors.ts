import { Id } from '@Architecture/Domain';

import { EstablishmentActor } from '@Contexts/Hotels/Domain/Actor';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';

/** Who acts as `by` on the organisation's establishments: the account, and what Accounts says it is to the organisation now (ADR 27). */
export async function actorIn(
  organisationId: string,
  by: Id,
  actors: IEstablishmentActors,
): Promise<EstablishmentActor> {
  return { id: by, permission: await actors.permissionIn(by.value, organisationId) };
}
