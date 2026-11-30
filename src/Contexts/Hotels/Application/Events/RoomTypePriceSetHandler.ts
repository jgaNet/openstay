import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { RoomTypePriceSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { RoomTypePriceSetEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

/** The policy on a room type's price (the hotels storm): said to Pricing as RoomTypePriceSet, which prices each unit named. */
export class RoomTypePriceSetHandler extends EventHandler<RoomTypePriceSetEvent> {
  async execute(event: RoomTypePriceSetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(RoomTypePriceSetIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
