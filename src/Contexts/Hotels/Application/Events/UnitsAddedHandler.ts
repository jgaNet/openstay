import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { UnitsAddedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { UnitsAddedEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

/**
 * The policy on units added (the hotels storm): said to Listings as UnitsAdded, with the ids the units were born with, so that Listings
 * drafts each listing on its id (DOMAIN-IDENTITY), and the establishment's point when it has one, where Listings places each (the
 * establishment-location storm). The fact goes out through the outbox, with the reaction's transaction.
 */
export class UnitsAddedHandler extends EventHandler<UnitsAddedEvent> {
  async execute(event: UnitsAddedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(UnitsAddedIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
