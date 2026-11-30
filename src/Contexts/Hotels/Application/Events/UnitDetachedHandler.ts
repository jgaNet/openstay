import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { UnitDetachedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { UnitDetachedEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

/** The policy on a unit detached (ADR 109): said to Listings as UnitDetached, which searches the listing on its own again. */
export class UnitDetachedHandler extends EventHandler<UnitDetachedEvent> {
  async execute(event: UnitDetachedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { roomTypeId, listingId, at } = event.payload;
    publishIntegrationEvent(UnitDetachedIntegrationEvent.set({ roomTypeId, listingId, at }), context);
    return Result.ok();
  }
}
