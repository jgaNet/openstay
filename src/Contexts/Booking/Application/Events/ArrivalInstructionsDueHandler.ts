import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ArrivalInstructionsDueIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/BookingIntegrationEvents';

import { ArrivalInstructionsDueEvent } from '@Contexts/Booking/Domain/Booking/BookingEvents';

/**
 * Translates the fact that a paid stay's arrival instructions fell due into Booking's published language: Notifications sends them to
 * the traveller (feature arrival-held-payout). It runs in a transaction of its own, and the integration event is durable with it.
 */
export class ArrivalInstructionsDueHandler extends EventHandler<ArrivalInstructionsDueEvent> {
  async execute(event: ArrivalInstructionsDueEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(ArrivalInstructionsDueIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
