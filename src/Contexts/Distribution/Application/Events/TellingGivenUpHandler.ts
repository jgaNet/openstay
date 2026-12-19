import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { TellingGivenUpIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { TellingGivenUpEvent } from '@Contexts/Distribution/Domain/Connection/ConnectionEvents';

/** The policy on a booking's telling given up (ADR 183): said to Notifications as TellingGivenUp, through the outbox. */
export class TellingGivenUpHandler extends EventHandler<TellingGivenUpEvent> {
  async execute(event: TellingGivenUpEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(TellingGivenUpIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
