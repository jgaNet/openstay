import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { RoomTypeRestrictionsSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/RoomTypeIntegrationEvents';

import { RoomTypeRestrictionsSetEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

/** The policy on a room type's nights restricted by the channel manager (ADR 149): said to Booking, which keeps them in each unit's calendar, as RoomTypeRestrictionsSet. */
export class RoomTypeRestrictionsSetHandler extends EventHandler<RoomTypeRestrictionsSetEvent> {
  async execute(event: RoomTypeRestrictionsSetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(RoomTypeRestrictionsSetIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
