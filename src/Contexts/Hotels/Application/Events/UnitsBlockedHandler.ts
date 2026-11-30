import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { UnitsBlockedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { UnitsBlockedEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

/** The policy on units blocked (the hotels storm): said to Booking as UnitsBlocked, which blocks each unit's calendar. */
export class UnitsBlockedHandler extends EventHandler<UnitsBlockedEvent> {
  async execute(event: UnitsBlockedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { roomTypeId, unitIds, from, to, at } = event.payload;
    publishIntegrationEvent(UnitsBlockedIntegrationEvent.set({ roomTypeId, unitIds, from, to, at }), context);
    return Result.ok();
  }
}
