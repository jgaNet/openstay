import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { ChannelRestrictionsReceivedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';

/**
 * The reaction to Distribution's word of the restrictions a channel manager says (ADR 151): the room type passes them on to its units,
 * and says it to Booking through its policy, which keeps them in each unit's calendar. A type that is not the establishment's is ignored.
 */
export class ChannelRestrictionsReceivedIntegrationEventHandler extends EventHandler<ChannelRestrictionsReceivedIntegrationEvent> {
  constructor(
    private readonly roomTypes: IRoomTypeRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    event: ChannelRestrictionsReceivedIntegrationEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const roomType = await this.roomTypes.findById(event.payload.roomTypeId);
    if (!roomType || roomType.establishmentId !== event.payload.establishmentId) return Result.ok();
    if (!roomType.setChannelRestrictions(event.payload.nights, this.clock())) return Result.ok();

    const saved = await this.roomTypes.save(roomType);
    if (saved.isFailure()) return saved;
    publishDomainEvents(roomType, context);
    return Result.ok();
  }
}
