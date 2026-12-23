import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { FeatureReservationEndingIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ActivationIntegrationEvents';

import { FeatureReservationEndingEvent } from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivationEvents';
import { ReservableFeatures } from '@Contexts/Activations/Domain/FeatureActivation/ReservableFeature';

/**
 * The policy on a reservation that ends within thirty days (the feature-reservations storm): it is said to Notifications as
 * FeatureReservationEnding, with the feature's description as the code declares it, its beneficiaries and its end, so that each is
 * told to extend it if it wishes. It is published through the outbox, in the same transaction as the activation.
 */
export class FeatureReservationEndingHandler extends EventHandler<FeatureReservationEndingEvent> {
  constructor(private readonly features: ReservableFeatures) {
    super();
  }

  async execute(event: FeatureReservationEndingEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    const description = this.features.find(each => each.name === p.feature)?.description ?? p.feature;
    publishIntegrationEvent(
      FeatureReservationEndingIntegrationEvent.set({
        feature: p.feature,
        description,
        beneficiaries: p.beneficiaries.map(each => ({ kind: each.kind, id: each.id })),
        until: p.until,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
