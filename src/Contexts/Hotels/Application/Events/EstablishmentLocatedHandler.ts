import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { EstablishmentLocatedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { EstablishmentLocatedEvent } from '@Contexts/Hotels/Domain/Establishment/EstablishmentEvents';

/**
 * The policy on an establishment placed on the map (the establishment-location storm): said to Listings as EstablishmentLocated, with
 * the establishment's id, its point and the units of every room type of it as the command read them, so that Listings places each unit
 * as LocateListing would. The fact goes out through the outbox, with the reaction's transaction.
 */
export class EstablishmentLocatedHandler extends EventHandler<EstablishmentLocatedEvent> {
  async execute(event: EstablishmentLocatedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { establishmentId, unitIds, latitude, longitude } = event.payload;
    publishIntegrationEvent(
      EstablishmentLocatedIntegrationEvent.set({ establishmentId, unitIds, latitude, longitude }),
      context,
    );
    return Result.ok();
  }
}
