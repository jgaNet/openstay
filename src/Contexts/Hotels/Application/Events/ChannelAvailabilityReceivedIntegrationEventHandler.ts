import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { ChannelAvailabilityReceivedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { IUnitNights } from '@Contexts/Hotels/Application/Ports/IUnitNights';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';

/**
 * The reaction to Distribution's word of the rooms a channel manager says are free (ADR 149): the room type closes or opens that many
 * units on each night, as each unit's calendar says it now (UnitNights), and says it to Booking through its policies. A type that is not
 * the establishment's, or is gone, is left as it is. Delivered twice, the units already closed or opened stay so and nothing is recorded.
 */
export class ChannelAvailabilityReceivedIntegrationEventHandler extends EventHandler<ChannelAvailabilityReceivedIntegrationEvent> {
  constructor(
    private readonly roomTypes: IRoomTypeRepository,
    private readonly nights: IUnitNights,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    event: ChannelAvailabilityReceivedIntegrationEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const roomType = await this.roomTypes.findById(event.payload.roomTypeId);
    if (!roomType || roomType.establishmentId !== event.payload.establishmentId) return Result.ok();

    const at = this.clock();
    const dates = event.payload.nights.map(night => night.date);
    const states = await this.nights.statesOf(roomType.unitIds, dates, at);
    roomType.followChannelAvailability(event.payload.nights, states, at);

    const saved = await this.roomTypes.save(roomType);
    if (saved.isFailure()) return saved;
    publishDomainEvents(roomType, context);
    return Result.ok();
  }
}
