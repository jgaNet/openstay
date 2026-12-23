import { EventHandler, ExecutionContext, publishDomainEvents } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { FeatureReservationEndingIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ActivationIntegrationEvents';

import { FeatureReservationEndingNoticeOwing } from '@Contexts/Notifications/Domain/ActivationNotice/FeatureReservationEndingNoticeOwing';
import { IOrganisationManagers } from '@Contexts/Notifications/Domain/Notice/Ports/IOrganisationManagers';

/**
 * The anti-corruption reaction to Activations' word that a reservation ends within thirty days (the feature-reservations storm): each
 * account it names, and the owner and each manager of each organisation it names, is owed the notice that tells them, once.
 * Activations' payload is read here and nowhere else in this context.
 */
export class FeatureReservationEndingIntegrationEventHandler extends EventHandler<FeatureReservationEndingIntegrationEvent> {
  constructor(
    private readonly owing: FeatureReservationEndingNoticeOwing,
    private readonly managers: IOrganisationManagers,
  ) {
    super();
  }

  async execute(event: FeatureReservationEndingIntegrationEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { feature, description, beneficiaries, until } = event.payload;
    const accounts = new Set<string>();
    for (const beneficiary of beneficiaries) {
      if (beneficiary.kind === 'account') accounts.add(beneficiary.id);
      else for (const accountId of await this.managers.idsOf(beneficiary.id)) accounts.add(accountId);
    }
    for (const accountId of accounts) {
      const owed = await this.owing.owe({
        id: `feature-reservation-ending-${feature}-${until}-${accountId}`,
        kind: 'feature-reservation-ending',
        accountId,
        feature,
        description,
        until,
      });
      if (owed.isFailure()) return owed;
      if (owed.data) publishDomainEvents(owed.data, context);
    }
    return Result.ok();
  }
}
