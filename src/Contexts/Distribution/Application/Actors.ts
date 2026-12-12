import { Id } from '@Architecture/Domain';

import { IEstablishmentActors } from '@Contexts/Distribution/Application/Ports/IEstablishmentActors';
import { ConnectionActor } from '@Contexts/Distribution/Domain/Actor';

/** Who acts as `by` on the organisation's connections: the account, and what Accounts says it is to the organisation now (ADR 27). */
export async function actorIn(organisationId: string, by: Id, actors: IEstablishmentActors): Promise<ConnectionActor> {
  return { id: by, permission: await actors.permissionIn(by.value, organisationId) };
}
