import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { FeatureReservedEvent } from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivationEvents';

/**
 * The policy on an administrator who reserved a feature (the feature-reservations storm): the decision is said to the audit log as
 * AdministratorDecided, once, about the feature by its name, with no note. It is published through the outbox, in the same
 * transaction as the activation.
 */
export class FeatureReservedHandler extends EventHandler<FeatureReservedEvent> {
  async execute(event: FeatureReservedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'feature-reserved',
        subjectId: p.feature,
        adminId: p.adminId,
        note: null,
        at: p.at,
      }),
      context,
    );
    return Result.ok();
  }
}
