import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { AdministratorDecidedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/ModerationIntegrationEvents';

import { FeatureOpenedEvent } from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivationEvents';

/**
 * The policy on a feature opened to everyone (the feature-reservations storm): an administrator's decision to open it is said to the
 * audit log as AdministratorDecided, once, about the feature by its name, with no note. A feature that opened at its date, by the
 * sweep, was nobody's decision, and owes no entry. It is published through the outbox, in the same transaction as the activation.
 */
export class FeatureOpenedHandler extends EventHandler<FeatureOpenedEvent> {
  async execute(event: FeatureOpenedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const p = event.payload;
    if (p.adminId === null) return Result.ok();
    publishIntegrationEvent(
      AdministratorDecidedIntegrationEvent.set({
        action: 'feature-opened',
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
