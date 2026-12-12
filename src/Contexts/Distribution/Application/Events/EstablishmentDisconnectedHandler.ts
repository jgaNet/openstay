import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { EstablishmentDisconnectedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { EstablishmentDisconnectedEvent } from '@Contexts/Distribution/Domain/Connection/ConnectionEvents';

/** The policy on an establishment disconnected (ADR 149): said to Hotels as EstablishmentDisconnected, through the outbox. */
export class EstablishmentDisconnectedHandler extends EventHandler<EstablishmentDisconnectedEvent> {
  async execute(event: EstablishmentDisconnectedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { connectionId, establishmentId, at } = event.payload;
    publishIntegrationEvent(
      EstablishmentDisconnectedIntegrationEvent.set({ connectionId, establishmentId, at }),
      context,
    );
    return Result.ok();
  }
}
