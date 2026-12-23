import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { FeatureBeneficiaryAddedEvent } from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivationEvents';

/**
 * The policy on an administrator who added a beneficiary to a feature's reservation (the feature-reservations storm): the decision is said to the audit log as
 * AdministratorDecided, once, about the feature by its name, with no note. It is published through the outbox, in the same
 * transaction as the activation.
 */
export class FeatureBeneficiaryAddedHandler extends EventHandler<FeatureBeneficiaryAddedEvent> {
  async execute(event: FeatureBeneficiaryAddedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'feature-beneficiary-added',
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
