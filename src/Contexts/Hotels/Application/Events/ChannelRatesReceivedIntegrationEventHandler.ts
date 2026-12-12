import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { ChannelRatesReceivedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';

/**
 * The reaction to Distribution's word of the prices a channel manager says (ADR 151): the room type prices its units on those nights, as
 * SetRoomTypePrice prices them, and says it to Pricing through its policy. Prices in another currency than the establishment's are
 * ignored, and so is a type that is not the establishment's.
 */
export class ChannelRatesReceivedIntegrationEventHandler extends EventHandler<ChannelRatesReceivedIntegrationEvent> {
  constructor(
    private readonly roomTypes: IRoomTypeRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(event: ChannelRatesReceivedIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const roomType = await this.roomTypes.findById(event.payload.roomTypeId);
    if (!roomType || roomType.establishmentId !== event.payload.establishmentId) return Result.ok();

    if (!roomType.setChannelRates(event.payload.nights, event.payload.currency, this.clock())) {
      context.logger?.warn(`Rates of room type ${roomType._id.value} not set: none in its currency`, {
        traceId: context.traceId,
      });
      return Result.ok();
    }
    const saved = await this.roomTypes.save(roomType);
    if (saved.isFailure()) return saved;
    publishDomainEvents(roomType, context);
    return Result.ok();
  }
}
