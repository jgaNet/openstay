import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { UnitsOpenedByChannelIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/RoomTypeIntegrationEvents';

import { UnitsOpenedByChannelEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

/** The policy on units opened by the channel manager (ADR 151): said to Booking, which frees the nights the channel manager had closed, as UnitsOpenedByChannel. */
export class UnitsOpenedByChannelHandler extends EventHandler<UnitsOpenedByChannelEvent> {
  async execute(event: UnitsOpenedByChannelEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(UnitsOpenedByChannelIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
