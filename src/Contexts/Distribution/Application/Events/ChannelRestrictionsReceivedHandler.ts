import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ChannelRestrictionsReceivedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { ChannelRestrictionsReceivedEvent } from '@Contexts/Distribution/Domain/Connection/ConnectionEvents';

/** The policy on the restrictions of some nights of a room type (ADR 149): said to Hotels as ChannelRestrictionsReceived, through the outbox. */
export class ChannelRestrictionsReceivedHandler extends EventHandler<ChannelRestrictionsReceivedEvent> {
  async execute(event: ChannelRestrictionsReceivedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(ChannelRestrictionsReceivedIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
