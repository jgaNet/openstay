import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { CompanionInvitedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/TripIntegrationEvents';

import { ITripMembers } from '@Contexts/Trips/Application/Ports/ITripMembers';
import { tripInvitationPage } from '@Contexts/Trips/Application/TripPages';
import { CompanionInvitedEvent } from '@Contexts/Trips/Domain/Trip/TripEvents';

/**
 * Translates the invitation a trip records into Trips' published language (ADR 237): Accounts hears it, makes the account of an
 * address that has none, and announces it for Notifications to send. Durable with the invitation, in the same transaction.
 */
export class CompanionInvitedHandler extends EventHandler<CompanionInvitedEvent> {
  constructor(
    private readonly site: string,
    private readonly members: ITripMembers,
  ) {
    super();
  }

  async execute(event: CompanionInvitedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { id, tripId, tripName, email, by, invitation } = event.payload;
    const names = await this.members.namesOf([by]);
    publishIntegrationEvent(
      CompanionInvitedIntegrationEvent.set({
        id,
        tripId,
        tripName,
        email,
        invitedBy: by,
        invitedByName: names.get(by) ?? '',
        invitationUrl: tripInvitationPage(this.site, invitation),
      }),
      context,
    );
    return Result.ok();
  }
}
