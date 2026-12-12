import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { EstablishmentDisconnectedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';

/**
 * The reaction to Distribution's word that an establishment was disconnected from its channel manager (ADR 149): every room type of it
 * opens every night the channel manager had closed, and says it to Booking through its policy. A type with none records nothing.
 */
export class EstablishmentDisconnectedIntegrationEventHandler extends EventHandler<EstablishmentDisconnectedIntegrationEvent> {
  constructor(
    private readonly roomTypes: IRoomTypeRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(
    event: EstablishmentDisconnectedIntegrationEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    const at = this.clock();
    for (const roomType of await this.roomTypes.findByEstablishment(event.payload.establishmentId)) {
      roomType.openChannelNights(at);
      const saved = await this.roomTypes.save(roomType);
      if (saved.isFailure()) return saved;
      publishDomainEvents(roomType, context);
    }
    return Result.ok();
  }
}
