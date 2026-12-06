import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ArrivalInstructionsDueIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { ArrivalNoticeOwing } from '@Contexts/Notifications/Domain/ArrivalNotice/ArrivalNoticeOwing';

/**
 * The anti-corruption reaction to Booking's word that a paid stay's arrival instructions fell due, the day before its check-in (ADR 118):
 * its traveller is owed a notice with the instructions, or an invitation to write to the host when there are none. Booking's payload
 * is read here and nowhere else in this context.
 */
export class ArrivalInstructionsDueIntegrationEventHandler extends EventHandler<ArrivalInstructionsDueIntegrationEvent> {
  constructor(private readonly owing: ArrivalNoticeOwing) {
    super();
  }

  async execute(event: ArrivalInstructionsDueIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    const owed = await this.owing.owe({
      kind: 'arrival-instructions',
      accountId: p.travellerId,
      bookingId: p.bookingId,
      arrivesAt: p.arrivesAt,
      timeZone: p.timeZone,
      instructions: p.instructions,
    });
    if (owed.isFailure()) return owed;
    if (owed.data) publishDomainEvents(owed.data, context);
    return Result.ok();
  }
}
