import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { RoomTypeRatesSetIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/RoomTypeIntegrationEvents';

import { RoomTypeRatesSetEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

/** The policy on a room type's nights priced by the channel manager (ADR 149): said to Pricing, which prices each unit's nights, as RoomTypeRatesSet. */
export class RoomTypeRatesSetHandler extends EventHandler<RoomTypeRatesSetEvent> {
  async execute(event: RoomTypeRatesSetEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(RoomTypeRatesSetIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
