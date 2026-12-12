import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { UnitsClosedByChannelIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/RoomTypeIntegrationEvents';

import { UnitsClosedByChannelEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

/** The policy on units closed by the channel manager (ADR 149): said to Booking, which keeps each unit's nights closed apart from its host's blocks, as UnitsClosedByChannel. */
export class UnitsClosedByChannelHandler extends EventHandler<UnitsClosedByChannelEvent> {
  async execute(event: UnitsClosedByChannelEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(UnitsClosedByChannelIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
