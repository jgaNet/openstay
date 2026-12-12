import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { ChannelRatesReceivedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { ChannelRatesReceivedEvent } from '@Contexts/Distribution/Domain/Connection/ConnectionEvents';

/** The policy on the prices of some nights of a room type (ADR 151): said to Hotels as ChannelRatesReceived, through the outbox. */
export class ChannelRatesReceivedHandler extends EventHandler<ChannelRatesReceivedEvent> {
  async execute(event: ChannelRatesReceivedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    publishIntegrationEvent(ChannelRatesReceivedIntegrationEvent.set({ ...event.payload }), context);
    return Result.ok();
  }
}
