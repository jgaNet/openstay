import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { RoomTypeDescribedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { RoomTypeDescribedEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

/**
 * The policy on a room type described again (the room-type-description storm): said to Listings as RoomTypeDescribed, with the type's
 * name, description and capacity and the units it had when it was described, so that Listings describes each unit as DescribeListing
 * and TranslateListing would. The fact goes out through the outbox, with the reaction's transaction.
 */
export class RoomTypeDescribedHandler extends EventHandler<RoomTypeDescribedEvent> {
  async execute(event: RoomTypeDescribedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { roomTypeId, establishmentId, unitIds, name, description, capacity } = event.payload;
    publishIntegrationEvent(
      RoomTypeDescribedIntegrationEvent.set({ roomTypeId, establishmentId, unitIds, name, description, capacity }),
      context,
    );
    return Result.ok();
  }
}
