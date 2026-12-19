import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { TellingGivenUpIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ConnectionIntegrationEvents';

import { TellingGivenUpNoticeOwing } from '@Contexts/Notifications/Domain/ChannelNotice/TellingGivenUpNoticeOwing';
import { IOrganisationManagers } from '@Contexts/Notifications/Domain/Notice/Ports/IOrganisationManagers';

/**
 * The anti-corruption reaction to Distribution's word that a booking's telling to the channel manager was given up (ADR 183): the owner
 * and each manager of the establishment's organisation is owed the notice that tells them, once. Distribution's payload is read here and
 * nowhere else in this context.
 */
export class TellingGivenUpIntegrationEventHandler extends EventHandler<TellingGivenUpIntegrationEvent> {
  constructor(
    private readonly owing: TellingGivenUpNoticeOwing,
    private readonly managers: IOrganisationManagers,
  ) {
    super();
  }

  async execute(event: TellingGivenUpIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { connectionId, establishmentId, organisationId, bookingId, subject } = event.payload;
    for (const accountId of await this.managers.idsOf(organisationId)) {
      const owed = await this.owing.owe({
        id: `telling-given-up-${connectionId}-${bookingId}-${subject}-${accountId}`,
        kind: 'telling-given-up',
        accountId,
        establishmentId,
        bookingId,
        subject,
      });
      if (owed.isFailure()) return owed;
      if (owed.data) publishDomainEvents(owed.data, context);
    }
    return Result.ok();
  }
}
