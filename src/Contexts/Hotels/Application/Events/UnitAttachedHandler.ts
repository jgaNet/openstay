import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { UnitAttachedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { UnitAttachedEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

/** The policy on a unit attached (ADR 109): said to Listings as UnitAttached, which keeps the listing out of its search. */
export class UnitAttachedHandler extends EventHandler<UnitAttachedEvent> {
  async execute(event: UnitAttachedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { roomTypeId, listingId, at } = event.payload;
    publishIntegrationEvent(UnitAttachedIntegrationEvent.set({ roomTypeId, listingId, at }), context);
    return Result.ok();
  }
}
