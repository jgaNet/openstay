import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ChannelAvailabilityReceivedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { ChannelAvailabilityReceivedEvent } from '@Contexts/Distribution/Domain/Connection/ConnectionEvents';

/** The policy on the rooms free of a room type on some nights (ADR 151): said to Hotels as ChannelAvailabilityReceived, through the outbox. */
export class ChannelAvailabilityReceivedHandler extends EventHandler<ChannelAvailabilityReceivedEvent> {
  async execute(event: ChannelAvailabilityReceivedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(ChannelAvailabilityReceivedIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
